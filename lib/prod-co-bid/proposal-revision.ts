import { createHash, randomUUID } from "node:crypto";
/* eslint-disable @typescript-eslint/no-explicit-any -- Prisma generation follows the separate schema lane; delegates are intentionally boundary-typed here. */
import { assertRelationTenantOrThrow } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { computePercentReferenceTotal } from "@/lib/estimate-utils";
import { computeLineTotalCents } from "@/lib/estimate-line-math";
import { readEstimateBoundScope } from "@/lib/prod-co-bid/reviewed-scope";
import { proposalUrl } from "@/lib/prod-co-bid/approval-links";
import { resolveProposalAccessTokenDigest } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import {
  PROPOSAL_PROJECTION_VERSION,
  canonicalProposalJson,
  hashProposalContent,
  hashProposalOption,
  verifyStoredProposalProjection,
  type ProposalOptionSnapshot,
  type ProposalProjection,
  type ProposalSharedSnapshot,
} from "@/lib/prod-co-bid/proposal-projection";
import {
  deriveProposalAccessToken,
  readProposalTokenKeys,
  digestPresentedProposalToken,
} from "@/lib/prod-co-bid/proposal-token";

export class ProposalRevisionError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
    public readonly replayed = false,
    public readonly isCurrent = false,
  ) {
    super(message);
  }
}

type AnyTx = Record<string, any>;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_INSTANT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

function canonicalInstant(value: string): string {
  if (!ISO_INSTANT.test(value))
    throw new ProposalRevisionError(
      "INVALID_REQUEST",
      400,
      "expiresAt must be an ISO instant with a timezone.",
    );
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()))
    throw new ProposalRevisionError(
      "INVALID_REQUEST",
      400,
      "expiresAt must be an ISO instant.",
    );
  return date.toISOString();
}

export function hashProposalRevisionCreateRequest(input: {
  briefId: string;
  termsText: string;
  expiresAt: string;
}): string {
  return createHash("sha256")
    .update(
      canonicalProposalJson({
        briefId: input.briefId,
        termsText: input.termsText.trim(),
        expiresAt: canonicalInstant(input.expiresAt),
      }),
      "utf8",
    )
    .digest("hex");
}

export async function lockOwnedBriefForProposal(
  tx: AnyTx,
  input: { tenantId: string; briefId: string },
): Promise<{
  id: string;
  tenantId: string;
  title?: string;
  clientName?: string | null;
  tenantName: string;
}> {
  const rows = await tx.$queryRaw`
    SELECT b.*, t."name" AS "tenantName"
    FROM "Brief" b
    INNER JOIN "Tenant" t ON t."id" = b."tenantId"
    WHERE b."id" = ${input.briefId} AND b."tenantId" = ${input.tenantId}
    FOR UPDATE OF b
  `;
  const brief = rows[0];
  if (!brief || brief.tenantId !== input.tenantId || brief.id !== input.briefId)
    throw new ProposalRevisionError("BRIEF_NOT_FOUND", 404, "Brief not found.");
  return brief;
}

async function lockCurrentRevisions(
  tx: AnyTx,
  briefId: string,
): Promise<any[]> {
  return tx.$queryRaw`
    SELECT * FROM "ProposalRevision"
    WHERE "briefId" = ${briefId} AND "availability" = 'ACTIVE'
    ORDER BY "id"
    FOR UPDATE
  `;
}

function ensureCreateInput(input: {
  idempotencyKey: string;
  termsText: string;
  expiresAt: string;
}) {
  if (!UUID.test(input.idempotencyKey))
    throw new ProposalRevisionError(
      "INVALID_REQUEST",
      400,
      "idempotencyKey must be a UUID.",
    );
  if (!input.termsText.trim() || input.termsText.trim().length > 8_000)
    throw new ProposalRevisionError(
      "INVALID_REQUEST",
      400,
      "termsText is required.",
    );
  const expiresAt = new Date(canonicalInstant(input.expiresAt));
  const now = Date.now();
  if (expiresAt.getTime() <= now || expiresAt.getTime() > now + 90 * 86_400_000)
    throw new ProposalRevisionError(
      "INVALID_REQUEST",
      400,
      "expiresAt must be within 90 days.",
    );
  return { termsText: input.termsText.trim(), expiresAt };
}

function orderedScope(scope: any) {
  return {
    ...scope,
    assumptions: [...(scope.assumptions ?? [])].sort(
      (a, b) =>
        a.sortOrder - b.sortOrder || String(a.id).localeCompare(String(b.id)),
    ),
    exclusions: [...(scope.exclusions ?? [])].sort(
      (a, b) =>
        a.sortOrder - b.sortOrder || String(a.id).localeCompare(String(b.id)),
    ),
    risks: [...(scope.risks ?? [])].sort(
      (a, b) =>
        String(a.severity).localeCompare(String(b.severity)) ||
        String(a.text).localeCompare(String(b.text)) ||
        String(a.mitigation).localeCompare(String(b.mitigation)) ||
        String(a.id).localeCompare(String(b.id)),
    ),
  };
}

const PROPOSAL_RATE_TYPES = new Set([
  "DAY",
  "HOUR",
  "FLAT",
  "PER_MILE",
  "PERCENT_OF_TOTAL",
  "PERCENT_OF_BTL",
  "PERCENT_OF_PAYROLL",
  "PER_PERSON",
  "PER_OCCURRENCE",
  "WEEKLY",
]);

const PERCENT_PROPOSAL_RATE_TYPES = new Set([
  "PERCENT_OF_TOTAL",
  "PERCENT_OF_BTL",
  "PERCENT_OF_PAYROLL",
]);

type ProposalRateType = ProposalOptionSnapshot["lineItems"][number]["rateType"];

function sourceLineSnapshot(
  line: any,
  estimateLines: any[],
): ProposalOptionSnapshot["lineItems"][number] {
  const rateType = String(line.rateType);
  const quantity = Number(line.quantity);
  const days = Number(line.days);
  const unitRateCents = Number(line.unitRateCents);
  const lineTotalCents = Number(line.lineTotalCents);
  const rateValue = unitRateCents / 100;
  if (
    !PROPOSAL_RATE_TYPES.has(rateType) ||
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    !Number.isInteger(days) ||
    days <= 0 ||
    !Number.isSafeInteger(unitRateCents) ||
    unitRateCents < 0 ||
    !Number.isSafeInteger(lineTotalCents) ||
    lineTotalCents < 0
  ) {
    throw new ProposalRevisionError(
      "INVALID_PROPOSAL_SOURCE",
      422,
      "A source line has an invalid rate or quantity.",
    );
  }
  const proposalRateType = rateType as ProposalRateType;
  const referenceTotal = PERCENT_PROPOSAL_RATE_TYPES.has(proposalRateType)
    ? computePercentReferenceTotal(proposalRateType, estimateLines)
    : undefined;
  if (
    PERCENT_PROPOSAL_RATE_TYPES.has(proposalRateType) &&
    unitRateCents % 100 !== 0
  )
    throw new ProposalRevisionError(
      "INVALID_PROPOSAL_SOURCE",
      422,
      "Proposal percentage rates must be whole percentages.",
    );
  const computedTotal = computeLineTotalCents(
    unitRateCents,
    quantity,
    days,
    proposalRateType,
    referenceTotal,
  );
  if (computedTotal !== lineTotalCents)
    throw new ProposalRevisionError(
      "INVALID_PROPOSAL_SOURCE",
      422,
      "Line total drift prevents sealing.",
    );
  const unitCents = PERCENT_PROPOSAL_RATE_TYPES.has(proposalRateType)
    ? null
    : proposalRateType === "PER_MILE"
      ? unitRateCents / 100
      : unitRateCents;
  if (unitCents !== null && !Number.isSafeInteger(unitCents))
    throw new ProposalRevisionError(
      "INVALID_PROPOSAL_SOURCE",
      422,
      "Line rate cannot be represented in cents.",
    );
  return {
    id: String(line.id),
    sortOrder: Number(line.sortOrder),
    label: String(line.name ?? line.label),
    quantity,
    days,
    rateType: proposalRateType,
    rateValue,
    unitCents,
    lineTotalCents,
  };
}

function makeOption(input: {
  scenario: any;
  tenantId: string;
  briefId: string;
  position: number;
}): {
  snapshot: ProposalOptionSnapshot;
  provenance: Record<string, string>;
  totalCents: number;
} {
  const scenario = input.scenario;
  const estimate = scenario.estimate;
  if (
    !estimate ||
    scenario.briefId !== input.briefId ||
    estimate.tenantId !== input.tenantId ||
    !["A", "B", "C"].includes(scenario.label)
  )
    throw new ProposalRevisionError(
      "INVALID_PROPOSAL_SOURCE",
      422,
      "Scenario provenance is invalid.",
    );
  const rows = (estimate.scopeSnapshots ?? [])
    .filter(
      (scope: any) =>
        scope.briefId === input.briefId &&
        scope.estimateId === estimate.id &&
        scope.supersededById === null,
    )
    .map(orderedScope);
  const read = readEstimateBoundScope(rows);
  if (read.kind !== "ready" || rows.length !== 1)
    throw new ProposalRevisionError(
      "INVALID_PROPOSAL_SOURCE",
      422,
      "An estimate needs exactly one current reviewed scope.",
    );
  const estimateLines = [...(estimate.lineItems ?? [])];
  const lineItems = estimateLines
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder || String(a.id).localeCompare(String(b.id)),
    )
    .map((line: any) => sourceLineSnapshot(line, estimateLines));
  const totalCents = Number(estimate.totalCents);
  const scenarioCents = Number(scenario.totalCents);
  if (
    lineItems.length === 0 ||
    lineItems.reduce((sum, line) => sum + line.lineTotalCents, 0) !==
      totalCents ||
    totalCents !== scenarioCents
  )
    throw new ProposalRevisionError(
      "INVALID_PROPOSAL_SOURCE",
      422,
      "Scenario total drift prevents sealing.",
    );
  const snapshot = {
    position: input.position,
    label: scenario.label,
    recommendationPosture: scenario.label === "B" ? "recommended" : "alternate",
    title: String(
      scenario.title ?? estimate.title ?? `Option ${scenario.label}`,
    ),
    estimateNumber: String(estimate.estimateNumber),
    viewMode: String(estimate.viewMode ?? "DETAILED").toLowerCase(),
    clientNotes: estimate.clientNotes ?? null,
    reviewedScope: read.scope,
    lineItems,
    totalCents,
    currency: "USD" as const,
  } satisfies ProposalOptionSnapshot;
  return {
    snapshot,
    totalCents,
    provenance: {
      scenarioId: scenario.id,
      estimateId: estimate.id,
      scopeSnapshotId: rows[0]!.id,
    },
  };
}

export type ProposalRevisionCreateResult = {
  revisionId: string;
  revisionNumber: number;
  contentHash: string;
  proposalUrl: string;
  expiresAt: string;
  optionCount: number;
  replayed: boolean;
  isCurrent: true;
};

export async function createProposalRevision(input: {
  tenantId: string;
  actorUserId: string;
  briefId: string;
  idempotencyKey: string;
  termsText: string;
  expiresAt: string;
  productOrigin: string;
}): Promise<ProposalRevisionCreateResult> {
  const validated = ensureCreateInput(input);
  const requestHash = hashProposalRevisionCreateRequest({
    briefId: input.briefId,
    termsText: validated.termsText,
    expiresAt: validated.expiresAt.toISOString(),
  });
  const keyring = readProposalTokenKeys();
  return (prisma as any).$transaction(async (tx: AnyTx) => {
    const brief = await lockOwnedBriefForProposal(tx, input);
    const current = await lockCurrentRevisions(tx, input.briefId);
    const replay = await tx.proposalRevision.findFirst({
      where: {
        briefId: input.briefId,
        creationIdempotencyKey: input.idempotencyKey,
      },
    });
    if (replay) {
      if (replay.creationRequestHash !== requestHash)
        throw new ProposalRevisionError(
          "IDEMPOTENCY_CONFLICT",
          409,
          "This idempotency key has different content.",
        );
      if (replay.availability !== "ACTIVE")
        throw new ProposalRevisionError(
          "REVISION_SUPERSEDED",
          409,
          "This revision is no longer current.",
          true,
          false,
        );
      const token = await tx.proposalAccessToken.findFirst({
        where: {
          revisionId: replay.id,
          tenantId: input.tenantId,
          briefId: input.briefId,
          revokedAt: null,
        },
      });
      if (!token)
        throw new ProposalRevisionError(
          "REVISION_UNAVAILABLE",
          409,
          "The current revision has no usable access authority.",
        );
      const secret = keyring.keys.get(token.digestKeyVersion);
      if (!secret)
        throw new ProposalRevisionError(
          "REVISION_UNAVAILABLE",
          409,
          "The current revision key is retired.",
        );
      const access = deriveProposalAccessToken({
        revisionId: replay.id,
        idempotencyKey: input.idempotencyKey,
        keyVersion: token.digestKeyVersion,
        secret,
      });
      return {
        revisionId: replay.id,
        revisionNumber: replay.revisionNumber,
        contentHash: replay.contentHash,
        proposalUrl: proposalUrl(access.rawToken, input.productOrigin),
        expiresAt: replay.expiresAt.toISOString(),
        optionCount: await tx.proposalRevisionOption.count({
          where: { revisionId: replay.id },
        }),
        replayed: true,
        isCurrent: true,
      };
    }
    const active = current[0];
    if (active?.responseStatus === "APPROVED")
      throw new ProposalRevisionError(
        "REVISION_UNAVAILABLE",
        409,
        "An approved revision cannot be replaced.",
      );
    const scenarios = await tx.bidScenario.findMany({
      where: { briefId: input.briefId },
      include: {
        estimate: {
          include: {
            lineItems: {
              include: {
                catalogItem: {
                  select: { baseRateCents: true, isOwnerLabor: true },
                },
              },
            },
            scopeSnapshots: {
              include: {
                assumptions: true,
                exclusions: true,
                risks: true,
                deliverableMatrix: true,
              },
            },
          },
        },
      },
    });
    const labels = ["A", "B", "C"] as const;
    const priced = scenarios.filter(
      (scenario: any) => scenario.estimate && Number(scenario.totalCents) > 0,
    );
    if (
      priced.length === 0 ||
      new Set(priced.map((scenario: any) => scenario.label)).size !==
        priced.length ||
      priced.some((scenario: any) => !labels.includes(scenario.label))
    )
      throw new ProposalRevisionError(
        "INVALID_PROPOSAL_SOURCE",
        422,
        "Current priced scenarios are invalid.",
      );
    const options = labels.flatMap((label, index) => {
      const scenario = priced.find((row: any) => row.label === label);
      return scenario
        ? [
            makeOption({
              scenario,
              tenantId: input.tenantId,
              briefId: input.briefId,
              position: index + 1,
            }),
          ]
        : [];
    });
    await Promise.all(
      options.flatMap((option) => [
        assertRelationTenantOrThrow(
          tx.bidScenario,
          option.provenance.scenarioId,
          "Bid scenario",
        ),
        assertRelationTenantOrThrow(
          tx.estimate,
          option.provenance.estimateId,
          "Estimate",
        ),
        assertRelationTenantOrThrow(
          tx.scopeSnapshot,
          option.provenance.scopeSnapshotId,
          "Scope snapshot",
        ),
      ]),
    );
    const revisionNumber =
      Math.max(
        0,
        ...current.map((revision: any) => Number(revision.revisionNumber) || 0),
      ) + 1;
    const issuedAt = new Date();
    const shared: ProposalSharedSnapshot = {
      senderName: String(brief.tenantName),
      projectTitle: String(brief.title ?? ""),
      clientName: brief.clientName ?? null,
      revisionNumber,
      issuedAt: issuedAt.toISOString(),
      expiresAt: validated.expiresAt.toISOString(),
      termsText: validated.termsText,
    };
    const contentHash = hashProposalContent({
      shared,
      options: options.map(({ snapshot }) => snapshot),
    });
    const revisionId = randomUUID();
    const access = deriveProposalAccessToken({
      revisionId,
      idempotencyKey: input.idempotencyKey,
      keyVersion: keyring.activeVersion,
      secret: keyring.keys.get(keyring.activeVersion)!,
    });
    if (active)
      await tx.proposalRevision.update({
        where: { id: active.id },
        data: { availability: "SUPERSEDED", supersededById: revisionId },
      });
    const revision = await tx.proposalRevision.create({
      data: {
        id: revisionId,
        tenantId: input.tenantId,
        briefId: input.briefId,
        revisionNumber,
        creationIdempotencyKey: input.idempotencyKey,
        creationRequestHash: requestHash,
        projectionVersion: PROPOSAL_PROJECTION_VERSION,
        sharedSnapshotJson: JSON.parse(canonicalProposalJson(shared)),
        contentHash,
        issuedAt,
        expiresAt: validated.expiresAt,
      },
    });
    for (const option of options)
      await tx.proposalRevisionOption.create({
        data: {
          tenantId: input.tenantId,
          briefId: input.briefId,
          revisionId,
          position: option.snapshot.position,
          label: option.snapshot.label,
          ...option.provenance,
          optionSnapshotJson: JSON.parse(
            canonicalProposalJson(option.snapshot),
          ),
          optionHash: hashProposalOption(option.snapshot),
          totalCents: option.totalCents,
          currency: "USD",
        },
      });
    await tx.proposalAccessToken.create({
      data: {
        tenantId: input.tenantId,
        briefId: input.briefId,
        revisionId,
        digestKeyVersion: keyring.activeVersion,
        tokenDigest: access.tokenDigest,
        tokenFingerprint: access.tokenFingerprint,
        expiresAt: new Date(validated.expiresAt.getTime() + 30 * 86_400_000),
      },
    });
    await tx.activity.create({
      data: {
        tenantId: input.tenantId,
        type: "note",
        action: "proposal_revision_created",
        description: `Created proposal revision ${revision.revisionNumber}.`,
        metadata: { revisionId, contentHash },
      },
    });
    return {
      revisionId,
      revisionNumber: revision.revisionNumber,
      contentHash,
      proposalUrl: proposalUrl(access.rawToken, input.productOrigin),
      expiresAt: validated.expiresAt.toISOString(),
      optionCount: options.length,
      replayed: false,
      isCurrent: true,
    };
  });
}

export type PublicProposalRead =
  | {
      kind: "ready";
      revisionId: string;
      optionIds: string[];
      projection: ProposalProjection;
      availability: string;
      responseStatus: string;
      expiresAt: Date;
      tokenFingerprint: string;
    }
  | { kind: "missing" };

type PublicProposalSqlClient = {
  $queryRaw: (
    strings: TemplateStringsArray,
    ...values: unknown[]
  ) => Promise<unknown>;
};

export async function findPublicProposalTokenCandidate(
  client: PublicProposalSqlClient,
  presented: { keyVersion: number; tokenDigest: string },
): Promise<any | null> {
  const rows = await client.$queryRaw`
    SELECT * FROM "ProposalAccessToken"
    WHERE "digestKeyVersion" = ${presented.keyVersion}
      AND "tokenDigest" = ${presented.tokenDigest}
    LIMIT 2
  `;
  return Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
}

export async function loadPublicProposalByToken(input: {
  token: string;
}): Promise<PublicProposalRead> {
  const parsed = digestPresentedProposalToken({
    rawToken: input.token,
    keys: readProposalTokenKeys().keys,
  });
  if (!parsed) return { kind: "missing" };
  const authority = await resolveProposalAccessTokenDigest(parsed);
  if (
    !authority ||
    authority.digestKeyVersion !== parsed.keyVersion ||
    authority.tokenDigest !== parsed.tokenDigest ||
    authority.tokenFingerprint !== parsed.tokenFingerprint ||
    authority.revokedAt ||
    new Date(authority.expiresAt) <= new Date()
  )
    return { kind: "missing" };
  return withTenant(
    { tenantId: authority.tenantId, writable: false },
    async () => {
      const revisionRows = await prisma.$queryRaw`
    SELECT * FROM "ProposalRevision"
    WHERE "id" = ${authority.revisionId}
      AND "tenantId" = ${authority.tenantId}
      AND "briefId" = ${authority.briefId}
    LIMIT 2
  `;
      const revision =
        Array.isArray(revisionRows) && revisionRows.length === 1
          ? revisionRows[0]
          : null;
      if (
        !revision ||
        revision.id !== authority.revisionId ||
        revision.tenantId !== authority.tenantId ||
        revision.briefId !== authority.briefId
      )
        return { kind: "missing" };
      const optionRows = await prisma.$queryRaw`
    SELECT * FROM "ProposalRevisionOption"
    WHERE "revisionId" = ${authority.revisionId}
      AND "tenantId" = ${authority.tenantId}
      AND "briefId" = ${authority.briefId}
    ORDER BY "position" ASC, "id" ASC
  `;
      const options = Array.isArray(optionRows) ? optionRows : [];
      if (
        options.some(
          (option: any) =>
            option.revisionId !== authority.revisionId ||
            option.tenantId !== authority.tenantId ||
            option.briefId !== authority.briefId,
        )
      )
        return { kind: "missing" };
      const verified = verifyStoredProposalProjection({
        projectionVersion: revision.projectionVersion,
        sharedSnapshotJson:
          typeof revision.sharedSnapshotJson === "string"
            ? revision.sharedSnapshotJson
            : canonicalProposalJson(revision.sharedSnapshotJson),
        options: options.map((option: any) => ({
          snapshotJson:
            typeof option.optionSnapshotJson === "string"
              ? option.optionSnapshotJson
              : canonicalProposalJson(option.optionSnapshotJson),
          optionHash: option.optionHash,
        })),
        contentHash: revision.contentHash,
      });
      if (verified.kind !== "ready") return { kind: "missing" };
      return {
        kind: "ready",
        revisionId: revision.id,
        optionIds: options.map((option: any) => option.id),
        projection: verified.projection,
        availability: revision.availability,
        responseStatus: revision.responseStatus,
        expiresAt: revision.expiresAt,
        tokenFingerprint: authority.tokenFingerprint,
      };
    },
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any -- Prisma generation follows the separate schema lane; delegates are intentionally boundary-typed here. */
import { assertRelationTenantOrThrow } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { hashProposalDecisionRequest } from "@/lib/prod-co-bid/proposal-decision-hash";
import { resolveProposalAccessTokenDigest } from "@/lib/public-tokens";
import {
  canonicalProposalJson,
  verifyStoredProposalProjection,
} from "@/lib/prod-co-bid/proposal-projection";
import {
  digestPresentedProposalToken,
  readProposalTokenKeys,
} from "@/lib/prod-co-bid/proposal-token";
import { withTenant } from "@/lib/tenant-context";

export class ProposalDecisionError extends Error {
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

function validateRequest(value: any) {
  const message =
    typeof value.message === "string" ? value.message.trim() : null;
  if (
    !UUID.test(value.idempotencyKey ?? "") ||
    typeof value.revisionId !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.contentHash ?? "")
  )
    throw new ProposalDecisionError(
      "INVALID_REQUEST",
      400,
      "The request is invalid.",
    );
  if (value.action === "APPROVE") {
    if (
      typeof value.optionId !== "string" ||
      !value.optionId ||
      value.message !== null
    )
      throw new ProposalDecisionError(
        "INVALID_REQUEST",
        400,
        "Approval requires one option and no message.",
      );
  } else if (value.action === "REQUEST_CHANGES") {
    if (value.optionId !== null || !message || message.length > 4_000)
      throw new ProposalDecisionError(
        "INVALID_REQUEST",
        400,
        "A request for changes requires a message.",
      );
  } else {
    throw new ProposalDecisionError(
      "INVALID_REQUEST",
      400,
      "The action is invalid.",
    );
  }
  return { ...value, message } as {
    revisionId: string;
    contentHash: string;
    action: "APPROVE" | "REQUEST_CHANGES";
    optionId: string | null;
    message: string | null;
    idempotencyKey: string;
  };
}

export type ProposalDecisionResult = {
  decisionId: string;
  action: "APPROVE" | "REQUEST_CHANGES";
  revisionId: string;
  optionId: string | null;
  createdAt: string;
  replayed: boolean;
  isCurrent: true;
};

export async function recordProposalDecision(input: {
  rawToken?: string;
  token?: string;
  request: Record<string, unknown>;
}): Promise<ProposalDecisionResult> {
  const presented = digestPresentedProposalToken({
    rawToken: input.rawToken ?? input.token ?? "",
    keys: readProposalTokenKeys().keys,
  });
  if (!presented)
    throw new ProposalDecisionError("NOT_FOUND", 404, "Not found.");
  const request = validateRequest(input.request);
  if (
    (input.request as any).tokenFingerprint &&
    (input.request as any).tokenFingerprint !== presented.tokenFingerprint
  )
    throw new ProposalDecisionError("NOT_FOUND", 404, "Not found.");
  const candidate = await resolveProposalAccessTokenDigest(presented);
  if (
    !candidate ||
    candidate.digestKeyVersion !== presented.keyVersion ||
    candidate.tokenDigest !== presented.tokenDigest ||
    candidate.tokenFingerprint !== presented.tokenFingerprint
  )
    throw new ProposalDecisionError("NOT_FOUND", 404, "Not found.");
  return withTenant({ tenantId: candidate.tenantId, writable: true }, () =>
    (prisma as any).$transaction(async (tx: AnyTx) => {
      const briefRows = await tx.$queryRaw`
      SELECT * FROM "Brief"
      WHERE "id" = ${candidate.briefId} AND "tenantId" = ${candidate.tenantId}
      FOR UPDATE
    `;
      const brief =
        Array.isArray(briefRows) && briefRows.length === 1
          ? briefRows[0]
          : null;
      if (
        !brief ||
        brief.id !== candidate.briefId ||
        brief.tenantId !== candidate.tenantId
      )
        throw new ProposalDecisionError("NOT_FOUND", 404, "Not found.");
      const revisions = await tx.$queryRaw`
      SELECT * FROM "ProposalRevision"
      WHERE "briefId" = ${candidate.briefId}
        AND "tenantId" = ${candidate.tenantId}
      ORDER BY "id"
      FOR UPDATE
    `;
      const revision = Array.isArray(revisions)
        ? revisions.find((row: any) => row.id === request.revisionId)
        : null;
      const tokenRows = await tx.$queryRaw`
      SELECT * FROM "ProposalAccessToken"
      WHERE "id" = ${candidate.id}
        AND "revisionId" = ${request.revisionId}
        AND "tenantId" = ${candidate.tenantId}
        AND "briefId" = ${candidate.briefId}
      FOR UPDATE
    `;
      const authority =
        Array.isArray(tokenRows) && tokenRows.length === 1
          ? tokenRows[0]
          : null;
      if (
        !revision ||
        !authority ||
        authority.id !== candidate.id ||
        authority.revisionId !== request.revisionId ||
        authority.tenantId !== candidate.tenantId ||
        authority.briefId !== candidate.briefId ||
        authority.digestKeyVersion !== presented.keyVersion ||
        authority.tokenDigest !== presented.tokenDigest ||
        authority.tokenFingerprint !== presented.tokenFingerprint ||
        authority.revokedAt ||
        new Date(authority.expiresAt) <= new Date() ||
        revision.tenantId !== candidate.tenantId ||
        revision.briefId !== candidate.briefId
      )
        throw new ProposalDecisionError("NOT_FOUND", 404, "Not found.");
      let option: any = null;
      if (request.action === "APPROVE") {
        const options = await tx.$queryRaw`
        SELECT * FROM "ProposalRevisionOption"
        WHERE "id" = ${request.optionId!}
          AND "revisionId" = ${request.revisionId}
          AND "tenantId" = ${candidate.tenantId}
          AND "briefId" = ${candidate.briefId}
        FOR UPDATE
      `;
        option =
          Array.isArray(options) && options.length === 1 ? options[0] : null;
        if (
          !option ||
          option.id !== request.optionId ||
          option.revisionId !== request.revisionId ||
          option.tenantId !== candidate.tenantId ||
          option.briefId !== candidate.briefId
        )
          throw new ProposalDecisionError("NOT_FOUND", 404, "Not found.");
      }
      const decisions = await tx.$queryRaw`
      SELECT * FROM "ClientDecision"
      WHERE "revisionId" = ${request.revisionId}
        AND "tenantId" = ${candidate.tenantId}
        AND "briefId" = ${candidate.briefId}
        AND "idempotencyKey" = ${request.idempotencyKey}
      ORDER BY "id"
      FOR UPDATE
    `;
      const requestHash = hashProposalDecisionRequest({
        ...request,
        tokenFingerprint: presented.tokenFingerprint,
      });
      const existing =
        Array.isArray(decisions) && decisions.length === 1
          ? decisions[0]
          : null;
      if (Array.isArray(decisions) && decisions.length > 1)
        throw new ProposalDecisionError("NOT_FOUND", 404, "Not found.");
      const isCurrent = revision.availability === "ACTIVE";
      const storedOptions = await tx.$queryRaw`
      SELECT * FROM "ProposalRevisionOption"
      WHERE "revisionId" = ${request.revisionId}
        AND "tenantId" = ${candidate.tenantId}
        AND "briefId" = ${candidate.briefId}
      ORDER BY "position" ASC, "id" ASC
    `;
      const options = Array.isArray(storedOptions) ? storedOptions : [];
      const stored =
        revision &&
        options.every(
          (row: any) =>
            row.revisionId === request.revisionId &&
            row.tenantId === candidate.tenantId &&
            row.briefId === candidate.briefId,
        )
          ? revision
          : null;
      const verified =
        stored &&
        verifyStoredProposalProjection({
          projectionVersion: stored.projectionVersion,
          sharedSnapshotJson:
            typeof stored.sharedSnapshotJson === "string"
              ? stored.sharedSnapshotJson
              : canonicalProposalJson(stored.sharedSnapshotJson),
          options: options.map((row: any) => ({
            snapshotJson:
              typeof row.optionSnapshotJson === "string"
                ? row.optionSnapshotJson
                : canonicalProposalJson(row.optionSnapshotJson),
            optionHash: row.optionHash,
          })),
          contentHash: stored.contentHash,
        });
      if (
        !verified ||
        verified.kind !== "ready" ||
        verified.projection.contentHash !== request.contentHash
      )
        throw new ProposalDecisionError("NOT_FOUND", 404, "Not found.");
      if (existing) {
        if (existing.requestHash !== requestHash)
          throw new ProposalDecisionError(
            "IDEMPOTENCY_CONFLICT",
            409,
            "This idempotency key has different content.",
          );
        if (!isCurrent)
          throw new ProposalDecisionError(
            "DECISION_SUPERSEDED",
            409,
            "This revision is no longer current.",
            true,
            false,
          );
        return {
          decisionId: existing.id,
          action: existing.action,
          revisionId: existing.revisionId,
          optionId: existing.optionId,
          createdAt: new Date(existing.createdAt).toISOString(),
          replayed: true,
          isCurrent: true,
        };
      }
      if (
        !isCurrent ||
        revision.responseStatus !== "OPEN" ||
        new Date(revision.expiresAt) <= new Date()
      )
        throw new ProposalDecisionError(
          "REVISION_UNAVAILABLE",
          409,
          "This revision is read-only.",
        );
      if (revision.contentHash !== request.contentHash)
        throw new ProposalDecisionError("NOT_FOUND", 404, "Not found.");
      await Promise.all([
        assertRelationTenantOrThrow(
          tx.proposalRevision,
          request.revisionId,
          "Proposal revision",
        ),
        assertRelationTenantOrThrow(
          tx.proposalAccessToken,
          authority.id,
          "Proposal access token",
        ),
        assertRelationTenantOrThrow(
          tx.proposalRevisionOption,
          option?.id ?? null,
          "Proposal option",
        ),
      ]);
      await tx.proposalRevision.update({
        where: { id: request.revisionId },
        data: {
          responseStatus:
            request.action === "APPROVE" ? "APPROVED" : "CHANGES_REQUESTED",
        },
      });
      const decision = await tx.clientDecision
        .create({
          data: {
            tenantId: candidate.tenantId,
            briefId: candidate.briefId,
            revisionId: request.revisionId,
            optionId: option?.id ?? null,
            accessTokenId: authority.id,
            actorKind: "TOKEN_HOLDER",
            action: request.action,
            message: request.message,
            idempotencyKey: request.idempotencyKey,
            requestHash,
            contentHash: request.contentHash,
            optionHash: option?.optionHash ?? null,
            tokenFingerprint: presented.tokenFingerprint,
          },
        })
        .catch((error: any) => {
          if (error?.code === "P2002")
            throw new ProposalDecisionError(
              "REVISION_UNAVAILABLE",
              409,
              "This decision has already been recorded.",
            );
          throw error;
        });
      await tx.activity.create({
        data: {
          tenantId: candidate.tenantId,
          type: "note",
          action: "proposal_decision_recorded",
          description: `Proposal revision number ${revision.revisionNumber}: ${request.action}.`,
          metadata: {
            revisionId: request.revisionId,
            decisionId: decision.id,
            contentHash: request.contentHash,
          },
        },
      });
      return {
        decisionId: decision.id,
        action: request.action,
        revisionId: request.revisionId,
        optionId: option?.id ?? null,
        createdAt: new Date(decision.createdAt).toISOString(),
        replayed: false,
        isCurrent: true,
      };
    }),
  );
}

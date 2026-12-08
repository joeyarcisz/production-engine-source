import { Prisma, type EstimateLineItem } from "@prisma/client";

import { assertActiveProjectAvailable } from "./billing/capacity";
import { seedOperationalProjectBudgetFromEstimate } from "./estimate-budget";
import { isEstimateDateOnlyExpired } from "./estimate-shoot-window";
import { prisma } from "./prisma";
import { statusToPhase } from "./project-phase";
import { OPEN_OFFER_STATUSES, stripScenarioLabel } from "./scenario-options";
import { requireTenant } from "./tenant-context";
import { getTenantTimeZone } from "./tenant-timezone";
import { enqueueWebhookEvent, formatUsd, projectCreatedEvent } from "./webhooks";

const VIEW_TOKEN_RE = /^[a-f0-9]{64}$/;
/* Live offers, for sibling-option bookkeeping: when one option is approved,
   siblings in these states are declined and a never-sent draft is left alone. */
const OPEN_STATUSES = new Set<string>(OPEN_OFFER_STATUSES);
/* Statuses a client may still answer from. DRAFT is in this set on purpose:
   "Open Portal", "Draft in Email" and the copy-link button all mint a live
   view token without flipping the estimate to SENT, so a producer who mails
   or texts that link themselves hands the client a page with Approve on it
   while the row still reads DRAFT. The donor accepts a decision from any
   estimate that is not already decided; gating the client's answer on
   OPEN_STATUSES turned that Approve into a 400. */
const CLIENT_RESPONDABLE_STATUSES = new Set<string>(["DRAFT", ...OPEN_OFFER_STATUSES]);

export type EstimateResponseErrorCode =
  | "NOT_FOUND"
  | "EXPIRED"
  | "INVALID_STATE"
  | "CONFLICT"
  | "INCOMPLETE_DECISION";

export class EstimateResponseError extends Error {
  readonly code: EstimateResponseErrorCode;
  readonly projectId: string | null;
  readonly winningEstimateId: string | null;

  constructor(
    code: EstimateResponseErrorCode,
    message: string,
    details: { projectId?: string | null; winningEstimateId?: string | null } = {},
  ) {
    super(message);
    this.name = "EstimateResponseError";
    this.code = code;
    this.projectId = details.projectId ?? null;
    this.winningEstimateId = details.winningEstimateId ?? null;
  }
}

export class EstimateResponseConflictError extends EstimateResponseError {
  constructor(
    message: string,
    details: { projectId?: string | null; winningEstimateId?: string | null } = {},
  ) {
    super("CONFLICT", message, details);
    this.name = "EstimateResponseConflictError";
  }
}

export interface EstimateResponseResult {
  status: "ACCEPTED" | "REVISION_REQUESTED" | "COMMENTED";
  estimateId: string;
  winningEstimateId: string;
  scenarioKey: string;
  projectId: string | null;
  projectCreated: boolean;
  idempotent: boolean;
  tenantId: string;
  estimateNumber: string | null;
  title: string;
  totalCents: number;
  contactId: string | null;
  contactName: string | null;
  contactEmail: string | null;
  message: string | null;
}

export interface RespondToEstimateOptionInput {
  token: string;
  action: "approve" | "revise" | "comment";
  message?: string;
  now?: Date;
  ip?: string;
  userAgent?: string;
}

type LockedOption = {
  id: string;
  status: string;
  projectId: string | null;
  viewToken: string | null;
  viewTokenExpiresAt: Date | null;
  validUntil: Date | null;
  shootStartDate: Date | null;
  shootEndDate: Date | null;
  currentVersion: number;
  tenantId: string;
  clientId: string;
  contactId: string | null;
  clientMessage: string | null;
  estimateNumber: string | null;
  title: string;
  totalCents: number;
  contact: { name: string; email: string | null; company: string | null } | null;
  lineItems: EstimateLineItem[];
};

type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** A Brief with every sibling option loaded; null when the estimate stands alone. */
type OptionSetBrief = {
  id: string;
  projectId: string | null;
  bidScenarios: Array<{ label: string; estimate: LockedOption | null }>;
};

/**
 * `viewTokenExpiresAt` is a real instant and compares as one. `validUntil` is
 * a date-only column and compares as a DAY: it was refusing a client's
 * approval from the evening before the deadline the portal printed to them.
 * See lib/estimate-shoot-window.ts.
 */
function isExpired(
  estimate: Pick<LockedOption, "viewTokenExpiresAt" | "validUntil" | "status">,
  now: Date,
  timeZone: string,
) {
  return (
    estimate.status === "EXPIRED" ||
    Boolean(estimate.viewTokenExpiresAt && estimate.viewTokenExpiresAt <= now) ||
    isEstimateDateOnlyExpired(estimate.validUntil, { now, timeZone })
  );
}

function resultFor(
  option: LockedOption,
  input: {
    scenarioKey: string;
    projectId: string | null;
    status: "ACCEPTED" | "REVISION_REQUESTED" | "COMMENTED";
    projectCreated: boolean;
    idempotent: boolean;
    message: string | null;
  },
): EstimateResponseResult {
  return {
    status: input.status,
    estimateId: option.id,
    winningEstimateId: option.id,
    scenarioKey: input.scenarioKey,
    projectId: input.projectId,
    projectCreated: input.projectCreated,
    idempotent: input.idempotent,
    tenantId: option.tenantId,
    estimateNumber: option.estimateNumber,
    title: option.title,
    totalCents: option.totalCents,
    contactId: option.contactId,
    contactName: option.contact?.name ?? null,
    contactEmail: option.contact?.email ?? null,
    message: input.message,
  };
}

async function completedDecisionProjectId(
  tx: TxClient,
  input: {
    briefId: string;
    briefProjectId: string | null;
    option: LockedOption;
  },
) {
  const { briefId, briefProjectId, option } = input;
  if (
    briefProjectId &&
    option.projectId &&
    briefProjectId !== option.projectId
  ) {
    throw new EstimateResponseError(
      "INCOMPLETE_DECISION",
      "The recorded approval points to conflicting production projects.",
      { winningEstimateId: option.id },
    );
  }

  const projectId = option.projectId ?? briefProjectId;
  if (!projectId) {
    throw new EstimateResponseError(
      "INCOMPLETE_DECISION",
      "The recorded approval has no production project.",
      { winningEstimateId: option.id },
    );
  }

  const [project, budget] = await Promise.all([
    tx.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true, briefId: true, clientId: true },
    }),
    tx.projectBudget.findFirst({ where: { projectId }, select: { id: true } }),
  ]);
  if (
    !project ||
    project.briefId !== briefId ||
    project.clientId !== option.clientId ||
    !budget
  ) {
    throw new EstimateResponseError(
      "INCOMPLETE_DECISION",
      "The recorded approval is missing its canonical project or project budget.",
      { projectId, winningEstimateId: option.id },
    );
  }
  return projectId;
}

/**
 * The standalone twin of completedDecisionProjectId: an accepted estimate
 * with no Brief has its project on its own row, and that project must still
 * exist for the same client with a budget.
 */
async function completedStandaloneProjectId(tx: TxClient, option: LockedOption) {
  if (!option.projectId) {
    throw new EstimateResponseError(
      "INCOMPLETE_DECISION",
      "The recorded approval has no production project.",
      { winningEstimateId: option.id },
    );
  }
  const [project, budget] = await Promise.all([
    tx.project.findFirst({
      where: { id: option.projectId, deletedAt: null },
      select: { id: true, clientId: true },
    }),
    tx.projectBudget.findFirst({ where: { projectId: option.projectId }, select: { id: true } }),
  ]);
  if (!project || project.clientId !== option.clientId || !budget) {
    throw new EstimateResponseError(
      "INCOMPLETE_DECISION",
      "The recorded approval is missing its canonical project or project budget.",
      { projectId: option.projectId, winningEstimateId: option.id },
    );
  }
  return option.projectId;
}

/**
 * Canonical approve/revise transaction. The Brief row is the serialization
 * point shared by all sibling option tokens.
 */
export async function respondToEstimateOption(
  input: RespondToEstimateOptionInput,
): Promise<EstimateResponseResult> {
  const { tenantId } = requireTenant();
  const message = input.message?.trim() || "";
  const now = input.now ?? new Date();

  if (!VIEW_TOKEN_RE.test(input.token)) {
    throw new EstimateResponseError("NOT_FOUND", "Estimate not found");
  }
  if ((input.action === "revise" || input.action === "comment") && !message) {
    throw new EstimateResponseError(
      "INVALID_STATE",
      input.action === "revise"
        ? "Please tell us what you'd like to change"
        : "Please enter a comment",
    );
  }

  // Read outside the transaction: the deadline is judged against the
  // workspace's calendar day, and this runs on a public token route whose
  // tenant re-entry stamps no zone.
  const timeZone = await getTenantTimeZone();

  return prisma.$transaction(async (tx) => {
    const tokenEstimate = await tx.estimate.findFirst({
      where: { viewToken: input.token },
      select: {
        id: true,
        bidScenarios: { select: { briefId: true } },
      },
    });
    if (!tokenEstimate) {
      throw new EstimateResponseError("NOT_FOUND", "Estimate not found");
    }

    if (tokenEstimate.bidScenarios.length > 1) {
      throw new EstimateResponseError(
        "INVALID_STATE",
        "This estimate is not attached to one client option set.",
      );
    }

    // Two shapes share one decision. An option-set estimate serializes on
    // its Brief, because sibling options race each other for the one
    // approval. A standalone estimate (built on /app/estimates/new, sent on
    // its own) has no Brief and no siblings; it serializes on its own row.
    // The standalone case used to fall through the "one option set" check
    // above, so every Approve on a standalone link was a dead button.
    const briefId = tokenEstimate.bidScenarios[0]?.briefId ?? null;
    let brief: OptionSetBrief | null = null;
    let selected: LockedOption;
    let scenarioKey: string;

    if (briefId) {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Brief"
        WHERE "id" = ${briefId} AND "tenantId" = ${tenantId}
        FOR UPDATE
      `;
      if (locked[0]?.id !== briefId) {
        throw new EstimateResponseError("NOT_FOUND", "Estimate not found");
      }

      const row = await tx.brief.findFirst({
        where: { id: briefId },
        select: {
          id: true,
          projectId: true,
          bidScenarios: {
            orderBy: { label: "asc" },
            select: {
              label: true,
              estimate: {
                include: {
                  contact: { select: { name: true, email: true, company: true } },
                  lineItems: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
                },
              },
            },
          },
        },
      });
      if (!row) {
        throw new EstimateResponseError("NOT_FOUND", "Estimate not found");
      }
      brief = row as unknown as OptionSetBrief;

      const selectedMatches = brief!.bidScenarios.filter(
        (scenario) => scenario.estimate?.id === tokenEstimate.id,
      );
      if (selectedMatches.length !== 1) {
        throw new EstimateResponseError(
          "INVALID_STATE",
          "This estimate is attached to an ambiguous client option set.",
        );
      }
      const match = selectedMatches[0]!;
      if (!match.estimate) {
        throw new EstimateResponseError("NOT_FOUND", "Estimate not found");
      }
      selected = match.estimate;
      scenarioKey = match.label;
    } else {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Estimate"
        WHERE "id" = ${tokenEstimate.id} AND "tenantId" = ${tenantId}
        FOR UPDATE
      `;
      if (locked[0]?.id !== tokenEstimate.id) {
        throw new EstimateResponseError("NOT_FOUND", "Estimate not found");
      }
      const row = await tx.estimate.findFirst({
        where: { id: tokenEstimate.id },
        include: {
          contact: { select: { name: true, email: true, company: true } },
          lineItems: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
        },
      });
      if (!row) {
        throw new EstimateResponseError("NOT_FOUND", "Estimate not found");
      }
      selected = row as LockedOption;
      scenarioKey = "";
    }

    if (selected.viewToken !== input.token) {
      throw new EstimateResponseError("NOT_FOUND", "Estimate not found");
    }
    if (isExpired(selected, now, timeZone)) {
      throw new EstimateResponseError("EXPIRED", "Estimate not found");
    }

    // Who, if anyone, already won. With a Brief that is any accepted sibling;
    // standalone, it can only be this estimate.
    const accepted = brief
      ? brief.bidScenarios.filter((scenario) => scenario.estimate?.status === "ACCEPTED")
      : selected.status === "ACCEPTED"
        ? [{ label: scenarioKey, estimate: selected }]
        : [];
    if (accepted.length > 1) {
      throw new EstimateResponseError(
        "INCOMPLETE_DECISION",
        "This option set already has conflicting accepted estimates.",
      );
    }
    const winner = accepted[0]?.estimate ?? null;

    if (input.action === "approve" && winner?.id === selected.id) {
      const projectId = brief
        ? await completedDecisionProjectId(tx, {
            briefId: brief.id,
            briefProjectId: brief.projectId,
            option: selected,
          })
        : await completedStandaloneProjectId(tx, selected);
      return resultFor(selected, {
        scenarioKey,
        projectId,
        status: "ACCEPTED",
        projectCreated: false,
        idempotent: true,
        message: selected.clientMessage ?? (message || null),
      });
    }

    if (winner && brief) {
      const winnerProjectId = await completedDecisionProjectId(tx, {
        briefId: brief.id,
        briefProjectId: brief.projectId,
        option: winner,
      });
      throw new EstimateResponseConflictError(
        "Another option from this brief has already been approved.",
        {
          projectId: winnerProjectId,
          winningEstimateId: winner.id,
        },
      );
    }
    if (!CLIENT_RESPONDABLE_STATUSES.has(selected.status)) {
      throw new EstimateResponseError(
        "INVALID_STATE",
        "This estimate is no longer open for a response.",
      );
    }

    if (input.action === "comment") {
      const version = selected.currentVersion + 1;
      await tx.estimate.update({
        where: { id: selected.id },
        data: {
          clientMessage: message,
          clientRespondedAt: now,
          responseAcknowledged: false,
          currentVersion: version,
        },
      });
      await tx.estimateSnapshot.create({
        data: {
          tenantId,
          estimateId: selected.id,
          version,
          reason: "CLIENT_COMMENTED",
          payload: {
            action: "comment",
            scenarioKey,
            message,
            respondedAt: now.toISOString(),
            ip: input.ip ?? null,
            userAgent: input.userAgent ?? null,
          } as Prisma.InputJsonValue,
        },
      });
      await tx.activity.create({
        data: {
          tenantId,
          type: "note",
          action: "client_estimate_commented",
          description: `Client commented on estimate ${selected.estimateNumber ?? selected.id}`,
          metadata: {
            estimateId: selected.id,
            scenarioKey,
            message,
          } as Prisma.InputJsonValue,
          contactId: selected.contactId ?? undefined,
        },
      });
      return resultFor(selected, {
        scenarioKey,
        projectId: null,
        status: "COMMENTED",
        projectCreated: false,
        idempotent: false,
        message,
      });
    }

    if (input.action === "revise") {
      const version = selected.currentVersion + 1;
      await tx.estimate.update({
        where: { id: selected.id },
        data: {
          status: "REVISION_REQUESTED",
          clientMessage: message,
          clientRespondedAt: now,
          responseAcknowledged: false,
          currentVersion: version,
        },
      });
      await tx.estimateSnapshot.create({
        data: {
          tenantId,
          estimateId: selected.id,
          version,
          reason: "CLIENT_REVISION_REQUESTED",
          payload: {
            action: "revise",
            scenarioKey,
            message,
            respondedAt: now.toISOString(),
            ip: input.ip ?? null,
            userAgent: input.userAgent ?? null,
          } as Prisma.InputJsonValue,
        },
      });
      await tx.activity.create({
        data: {
          tenantId,
          type: "note",
          action: "client_revision_requested",
          description: `Client requested revisions on estimate ${selected.estimateNumber ?? selected.id}`,
          metadata: {
            estimateId: selected.id,
            scenarioKey,
            message,
          } as Prisma.InputJsonValue,
          contactId: selected.contactId ?? undefined,
        },
      });
      return resultFor(selected, {
        scenarioKey,
        projectId: null,
        status: "REVISION_REQUESTED",
        projectCreated: false,
        idempotent: false,
        message,
      });
    }

    if (brief && brief.projectId && selected.projectId && brief.projectId !== selected.projectId) {
      throw new EstimateResponseError(
        "INCOMPLETE_DECISION",
        "The brief and selected estimate point to different projects.",
      );
    }

    let projectId = brief?.projectId ?? selected.projectId;
    let projectCreated = false;
    if (projectId) {
      const project = await tx.project.findFirst({
        where: { id: projectId, deletedAt: null },
        select: { id: true, briefId: true, clientId: true },
      });
      if (!project) {
        projectId = null;
      } else if (
        (brief && project.briefId && project.briefId !== brief.id) ||
        project.clientId !== selected.clientId
      ) {
        throw new EstimateResponseError(
          "INCOMPLETE_DECISION",
          "The selected project belongs to a different brief or client.",
        );
      }
    }
    if (!projectId) {
      await assertActiveProjectAvailable(tenantId, tx);
      const project = await tx.project.create({
        data: {
          tenantId,
          name: stripScenarioLabel(selected.title),
          clientId: selected.clientId,
          // The header reads the denormalized clientName; the producer-side
          // convert route and the donor both write it here, and the project a
          // client approved was reading "Client: Not set yet" without it.
          clientName: selected.contact?.company || selected.contact?.name || null,
          contactId: selected.contactId,
          briefId: brief?.id ?? null,
          startDate: selected.shootStartDate,
          endDate: selected.shootEndDate,
          status: "pre_production",
          phase: statusToPhase("pre_production"),
          approvedScenarioKey: brief ? scenarioKey : null,
        },
      });
      projectId = project.id;
      projectCreated = true;
    } else if (brief) {
      await tx.project.update({
        where: { id: projectId },
        data: {
          briefId: brief.id,
          approvedScenarioKey: scenarioKey,
        },
      });
    }

    if (brief) {
      await tx.brief.update({
        where: { id: brief.id },
        data: { projectId, status: "promoted" },
      });
    }
    await tx.estimate.update({
      where: { id: selected.id },
      data: {
        status: "ACCEPTED",
        projectId,
        clientMessage: message || null,
        clientRespondedAt: now,
        responseAcknowledged: false,
      },
    });

    const siblingIds = (brief?.bidScenarios ?? []).flatMap((scenario) => {
      const estimate = scenario.estimate;
      return estimate && estimate.id !== selected.id && OPEN_STATUSES.has(estimate.status)
        ? [estimate.id]
        : [];
    });
    if (siblingIds.length > 0) {
      await tx.estimate.updateMany({
        where: { id: { in: siblingIds }, status: { in: [...OPEN_OFFER_STATUSES] } },
        data: { status: "DECLINED" },
      });
    }

    await seedOperationalProjectBudgetFromEstimate(tx, {
      tenantId,
      projectId,
      estimate: selected,
      lineItems: selected.lineItems,
    });

    const version = selected.currentVersion + 1;
    await tx.estimateSnapshot.create({
      data: {
        tenantId,
        estimateId: selected.id,
        version,
        reason: "CLIENT_APPROVED",
        payload: {
          action: "approve",
          scenarioKey,
          projectId,
          message: message || null,
          respondedAt: now.toISOString(),
          ip: input.ip ?? null,
          userAgent: input.userAgent ?? null,
        } as Prisma.InputJsonValue,
      },
    });
    await tx.estimate.update({
      where: { id: selected.id },
      data: { currentVersion: version },
    });
    await tx.activity.create({
      data: {
        tenantId,
        type: "note",
        action: "client_estimate_approved",
        description: `Client approved estimate ${selected.estimateNumber ?? selected.id}`,
        metadata: {
          estimateId: selected.id,
          scenarioKey,
          projectId,
          message: message || null,
        } as Prisma.InputJsonValue,
        contactId: selected.contactId ?? undefined,
        projectId,
      },
    });

    const estimateLabel = selected.estimateNumber ?? selected.title;
    const clientLabel = selected.contact?.company || selected.contact?.name || null;
    await enqueueWebhookEvent(
      "estimate_accepted",
      {
        summary: `${clientLabel ?? "A client"} accepted estimate ${estimateLabel}: ${formatUsd(selected.totalCents)}`,
        data: {
          estimateId: selected.id,
          estimateNumber: selected.estimateNumber,
          title: selected.title,
          totalCents: selected.totalCents,
          clientName: clientLabel,
          projectId,
          projectCreated,
          message: message || null,
        },
      },
      tx,
      now,
    );
    if (projectCreated) {
      await enqueueWebhookEvent(
        "project_created",
        projectCreatedEvent({ projectId, name: stripScenarioLabel(selected.title), clientName: clientLabel, source: "estimate_accepted" }),
        tx,
        now,
      );
    }

    return resultFor(selected, {
      scenarioKey,
      projectId,
      status: "ACCEPTED",
      projectCreated,
      idempotent: false,
      message: message || null,
    });
  });
}

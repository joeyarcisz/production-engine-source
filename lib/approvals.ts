/**
 * Approval → Project → Budget (WS2, kill shot #2).
 *
 * "One emailed link renders A/B/C; the client approves; approval
 * auto-converts to a Project and seeds the production budget from the
 * estimate's line items in one transaction."
 *
 * The public route resolves the tenant from the token
 * (lib/public-tokens.ts), enters withTenant, and calls
 * approveEstimateScenario, which consumes the token ATOMICALLY
 * (updateMany on status=PENDING; a concurrent double-approve loses the
 * update race and gets ApprovalConflictError, never a second project).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { requireTenant } from "./tenant-context";
import { generatePublicToken } from "./tokens";
import { enqueueWebhookEvent, projectCreatedEvent } from "./webhooks";
import type { NormalizedLineItem } from "./line-item";

export class ApprovalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApprovalError";
  }
}

/** The token was already consumed (approved/revoked/expired). */
export class ApprovalConflictError extends ApprovalError {
  constructor(message = "This approval link has already been used.") {
    super(message);
    this.name = "ApprovalConflictError";
  }
}

/**
 * Mints a PENDING approval token for an estimate and marks a DRAFT estimate
 * SENT. The returned token becomes the public /estimate/options/[token] URL.
 */
export async function issueApprovalToken(
  estimateId: string,
  opts: { expiresAt?: Date } = {}
): Promise<{ token: string; approvalTokenId: string }> {
  const { tenantId } = requireTenant();

  return await prisma.$transaction(async (tx) => {
    const estimate = await tx.estimate.findFirst({ where: { id: estimateId } });
    if (!estimate) {
      throw new ApprovalError(`Estimate ${estimateId} not found in this tenant`);
    }
    const row = await tx.approvalToken.create({
      data: {
        tenantId,
        estimateId,
        token: generatePublicToken(),
        expiresAt: opts.expiresAt,
      },
    });
    if (estimate.status === "DRAFT") {
      await tx.estimate.updateMany({
        where: { id: estimateId },
        data: { status: "SENT" },
      });
    }
    return { token: row.token, approvalTokenId: row.id };
  });
}

export interface ApproveInput {
  token: string;
  scenarioKey: string;
  clientNote?: string;
  ip?: string;
  userAgent?: string;
}

/**
 * The kill-shot transaction. Inside the current tenant scope:
 * consume token → estimate APPROVED → create Project → seed Budget +
 * BudgetLines cents-exact from the scenario's normalized lines → append an
 * APPROVED snapshot. All-or-nothing.
 */
export async function approveEstimateScenario(input: ApproveInput) {
  const { tenantId } = requireTenant();

  return await prisma.$transaction(async (tx) => {
    const approvalToken = await tx.approvalToken.findFirst({
      where: { token: input.token },
    });
    if (!approvalToken) {
      throw new ApprovalError("Approval token not found in this tenant");
    }
    if (approvalToken.expiresAt && approvalToken.expiresAt < new Date()) {
      throw new ApprovalConflictError("This approval link has expired.");
    }

    const estimate = await tx.estimate.findFirst({
      where: { id: approvalToken.estimateId },
      include: { scenarios: true },
    });
    if (!estimate) {
      throw new ApprovalError("Estimate for this approval no longer exists");
    }
    const scenario = estimate.scenarios.find((s) => s.key === input.scenarioKey);
    if (!scenario) {
      throw new ApprovalError(
        `Unknown scenario "${input.scenarioKey}". This estimate offers: ` +
          estimate.scenarios.map((s) => s.key).join(", ")
      );
    }

    // Atomic consume: whoever flips PENDING → APPROVED wins; everyone else
    // conflicts. No second project can ever be seeded from one token.
    const consumed = await tx.approvalToken.updateMany({
      where: { id: approvalToken.id, status: "PENDING" },
      data: {
        status: "APPROVED",
        approvedAt: new Date(),
        approvedScenarioKey: input.scenarioKey,
        clientNote: input.clientNote,
        approvedIp: input.ip,
        approvedUserAgent: input.userAgent,
      },
    });
    if (consumed.count === 0) {
      throw new ApprovalConflictError();
    }

    await tx.estimate.updateMany({
      where: { id: estimate.id },
      data: { status: "APPROVED" },
    });

    const project = await tx.project.create({
      data: {
        tenantId,
        name: estimate.title,
        estimateId: estimate.id,
        briefId: estimate.briefId,
        // Projects inherit the estimate's client (NOT NULL after Migration B).
        clientId: estimate.clientId,
        approvedScenarioKey: input.scenarioKey,
        // Said outright rather than left to the column default, which was the
        // spine value ACTIVE: a status the Projects list has no option for.
        status: "pre_production",
      },
    });
    await enqueueWebhookEvent(
      "project_created",
      projectCreatedEvent({ projectId: project.id, name: project.name, clientName: project.clientName, source: "approval" }),
      tx,
    );

    const stored = scenario.lineItems as unknown as { normalized?: NormalizedLineItem[] };
    const normalized = stored?.normalized ?? [];

    const budget = await tx.budget.create({
      data: {
        tenantId,
        projectId: project.id,
        estimateId: estimate.id,
        subtotalCents: scenario.subtotalCents,
        totalCents: scenario.totalCents,
      },
    });

    const lines = [];
    for (let i = 0; i < normalized.length; i++) {
      const line = normalized[i];
      lines.push(
        await tx.budgetLine.create({
          data: {
            tenantId,
            budgetId: budget.id,
            sortIndex: i,
            name: line.name,
            category: line.category,
            department: line.department,
            rateType: line.rateType,
            quantity: line.quantity,
            days: line.days,
            unitRateCents: line.unitRateCents,
            percentBps: line.percentBps,
            estimateCents: line.lineTotalCents,
            notes: line.notes,
          },
        })
      );
    }

    const version = estimate.currentVersion + 1;
    await tx.estimateSnapshot.create({
      data: {
        tenantId,
        estimateId: estimate.id,
        version,
        reason: "APPROVED",
        payload: {
          scenarioKey: input.scenarioKey,
          projectId: project.id,
          budgetId: budget.id,
          clientNote: input.clientNote ?? null,
        } as Prisma.InputJsonValue,
      },
    });
    await tx.estimate.updateMany({
      where: { id: estimate.id },
      data: { currentVersion: version },
    });

    return { project, budget, lines };
  });
}

import type { DeliverableStatus } from "@prisma/client";
import { logActivity } from "@/lib/activity";
import { allocateBillingSchedule, BillingScheduleError } from "@/lib/billing-schedule";
import { budgetBaselineIsLocked } from "@/lib/estimate-budget";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { createScheduledMilestoneInvoice } from "@/lib/scheduled-milestone-invoice";
import { requireTenant } from "@/lib/tenant-context";

/**
 * Milestones released by approval.
 *
 * A producer ties a milestone of the locked billing schedule to one or more
 * deliverables. When every one of them is approved, the milestone's invoice is
 * created as a DRAFT through the same function as the producer's own button.
 * Nothing is sent and nothing reaches QuickBooks: sending stays a person's act.
 *
 * The state of a milestone is always derived from real rows (links, deliverable
 * statuses, the invoice), never stored. So when the automatic draft cannot be
 * made, the Invoicing page still says "ready" and offers the button, and the
 * approval itself is never undone by a billing problem.
 *
 * Everything here runs inside the caller's tenant scope.
 */

/** A delivered cut was approved first, so it still counts. */
const RELEASING: readonly DeliverableStatus[] = ["APPROVED", "DELIVERED"];

export function deliverableReleases(status: DeliverableStatus): boolean {
  return RELEASING.includes(status);
}

export type MilestoneReleaseState = "unlinked" | "waiting" | "ready" | "invoiced";

/** Pure, so the rule is testable without a database. */
export function milestoneReleaseState(input: {
  linkedStatuses: DeliverableStatus[];
  hasLiveInvoice: boolean;
}): MilestoneReleaseState {
  if (input.hasLiveInvoice) return "invoiced";
  if (input.linkedStatuses.length === 0) return "unlinked";
  return input.linkedStatuses.every(deliverableReleases) ? "ready" : "waiting";
}

export const MILESTONE_RELEASE_LABELS: Record<MilestoneReleaseState, string> = {
  unlinked: "Not tied to a deliverable",
  waiting: "Waiting on approval",
  ready: "Ready to invoice",
  invoiced: "Invoiced",
};

export class MilestoneLinkError extends Error {
  constructor(
    public code: "no_locked_schedule" | "unknown_milestone" | "unknown_deliverable" | "already_invoiced",
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function lockedSchedule(projectId: string) {
  const budget = await prisma.projectBudget.findFirst({ where: { projectId } });
  if (!budget || !budgetBaselineIsLocked(budget) || !budget.contractedBaseCents || !budget.billingTermsJson) {
    return null;
  }
  try {
    return allocateBillingSchedule(budget.billingTermsJson, budget.contractedBaseCents);
  } catch (error) {
    if (error instanceof BillingScheduleError) return null;
    throw error;
  }
}

/** What the Invoicing page shows: every scheduled milestone, what it waits on, and its invoice. */
export async function milestoneReleaseBoard(projectId: string) {
  const schedule = await lockedSchedule(projectId);
  const deliverables = await prisma.deliverable.findMany({
    where: { projectId },
    orderBy: { createdAt: "asc" },
    select: { id: true, title: true, status: true },
  });
  if (!schedule) return { scheduleLocked: false as const, milestones: [], deliverables };

  const [links, invoices] = await Promise.all([
    prisma.billingMilestoneDeliverable.findMany({
      where: { projectId },
      select: { milestoneKey: true, deliverableId: true },
    }),
    prisma.clientInvoice.findMany({
      where: { projectId, billingMilestoneKey: { not: null }, voidedAt: null },
      select: { id: true, number: true, status: true, billingMilestoneKey: true },
    }),
  ]);
  const byId = new Map(deliverables.map((d) => [d.id, d]));
  const milestones = schedule.map((milestone) => {
    const linked = links
      .filter((link) => link.milestoneKey === milestone.key)
      .map((link) => byId.get(link.deliverableId))
      .filter((d): d is (typeof deliverables)[number] => Boolean(d));
    const invoice = invoices.find((row) => row.billingMilestoneKey === milestone.key) ?? null;
    return {
      key: milestone.key,
      label: milestone.label,
      amountCents: milestone.amountCents,
      deliverables: linked,
      approvedCount: linked.filter((d) => deliverableReleases(d.status)).length,
      invoice: invoice ? { id: invoice.id, number: invoice.number, status: invoice.status } : null,
      state: milestoneReleaseState({
        linkedStatuses: linked.map((d) => d.status),
        hasLiveInvoice: Boolean(invoice),
      }),
    };
  });
  return { scheduleLocked: true as const, milestones, deliverables };
}

/**
 * Replace the deliverables a milestone waits on. Refused once the milestone is
 * invoiced, so the record of what released it cannot be rewritten afterwards.
 * Linking never creates an invoice, even when everything is already approved:
 * only an approval, or the producer's button, does that.
 */
export async function setMilestoneDeliverables(input: {
  projectId: string;
  milestoneKey: string;
  deliverableIds: string[];
  userId: string | null;
}) {
  const { tenantId } = requireTenant();
  const schedule = await lockedSchedule(input.projectId);
  if (!schedule) {
    throw new MilestoneLinkError(
      "no_locked_schedule",
      "Lock the accepted budget and its billing schedule before tying milestones to deliverables.",
      409,
    );
  }
  if (!schedule.some((m) => m.key === input.milestoneKey)) {
    throw new MilestoneLinkError("unknown_milestone", "That milestone is not in this project's billing schedule.", 404);
  }
  const ids = [...new Set(input.deliverableIds)];
  const found = await prisma.deliverable.findMany({
    where: { projectId: input.projectId, id: { in: ids } },
    select: { id: true },
  });
  if (found.length !== ids.length) {
    throw new MilestoneLinkError("unknown_deliverable", "One of those deliverables is not on this project.", 404);
  }
  await prisma.$transaction(async (tx) => {
    const invoiced = await tx.clientInvoice.findFirst({
      where: { projectId: input.projectId, billingMilestoneKey: input.milestoneKey, voidedAt: null },
      select: { number: true },
    });
    if (invoiced) {
      throw new MilestoneLinkError(
        "already_invoiced",
        `This milestone is already on invoice ${invoiced.number}, so what released it can no longer change.`,
        409,
      );
    }
    await tx.billingMilestoneDeliverable.deleteMany({
      where: { projectId: input.projectId, milestoneKey: input.milestoneKey },
    });
    if (ids.length > 0) {
      await tx.billingMilestoneDeliverable.createMany({
        data: ids.map((deliverableId) => ({
          tenantId,
          projectId: input.projectId,
          milestoneKey: input.milestoneKey,
          deliverableId,
          createdByUserId: input.userId,
        })),
      });
    }
  });
}

export type MilestoneReleaseOutcome =
  | { milestoneKey: string; drafted: true; invoiceId: string; invoiceNumber: string }
  | { milestoneKey: string; drafted: false; reason: string };

/**
 * Call after a deliverable is approved. Drafts the invoice for every milestone
 * that this approval completes. Never throws: an approval is the client's
 * decision about the cut, and a billing problem must not turn it into an error
 * on their screen. A milestone that could not be drafted stays "ready" on the
 * Invoicing page, where the producer's button reports the reason.
 */
export async function releaseMilestonesForDeliverable(
  deliverableId: string,
  approvedByName: string,
): Promise<MilestoneReleaseOutcome[]> {
  const outcomes: MilestoneReleaseOutcome[] = [];
  try {
    const own = await prisma.billingMilestoneDeliverable.findMany({
      where: { deliverableId },
      select: { projectId: true, milestoneKey: true },
    });
    for (const { projectId, milestoneKey } of own) {
      const siblings = await prisma.billingMilestoneDeliverable.findMany({
        where: { projectId, milestoneKey },
        select: { deliverable: { select: { status: true } } },
      });
      if (!siblings.every((row) => deliverableReleases(row.deliverable.status))) {
        outcomes.push({ milestoneKey, drafted: false, reason: "waiting" });
        continue;
      }
      try {
        const result = await createScheduledMilestoneInvoice({
          projectId,
          milestoneKey,
          ledgerNote: `Scheduled invoice draft created on approval by ${approvedByName}`,
        });
        if (result.ok) {
          outcomes.push({
            milestoneKey,
            drafted: true,
            invoiceId: result.invoice.id,
            invoiceNumber: result.invoice.number,
          });
          await logActivity({
            type: "stage_change",
            description: `Draft invoice ${result.invoice.number} created: ${result.invoice.memo ?? milestoneKey} was released by ${approvedByName}'s approval`,
            projectId,
            metadata: {
              action: "milestone_released_by_approval",
              invoiceId: result.invoice.id,
              milestoneKey,
              deliverableId,
            },
          }).catch((error) => logError({ route: "billing-milestone-release" }, error));
        } else {
          outcomes.push({ milestoneKey, drafted: false, reason: result.code });
        }
      } catch (error) {
        logError({ route: "billing-milestone-release", projectId, milestoneKey }, error);
        outcomes.push({ milestoneKey, drafted: false, reason: "error" });
      }
    }
  } catch (error) {
    logError({ route: "billing-milestone-release", deliverableId }, error);
  }
  return outcomes;
}

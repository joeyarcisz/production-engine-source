import { Prisma } from "@prisma/client";
import {
  addTenantLocalDays,
  allocateBillingSchedule,
  BillingScheduleError,
  BILLING_SCHEDULE_VERSION,
  findAllocatedMilestone,
} from "@/lib/billing-schedule";
import {
  generateClientInvoiceNumberInTx,
  invoiceLineCreateData,
  recomputeInvoiceTotals,
} from "@/lib/client-invoice";
import { budgetBaselineIsLocked } from "@/lib/estimate-budget";
import { buildScheduleMilestoneLineItems } from "@/lib/invoice-actions";
import { prisma } from "@/lib/prisma";
import { reconcileRevenueLedgerEntry } from "@/lib/revenue-ledger";
import { requireTenant } from "@/lib/tenant-context";

/**
 * The one way a scheduled milestone becomes a draft invoice.
 *
 * Two callers reach it: the producer's button on the Invoicing page
 * (invoices/from-action) and a client approval that releases a milestone
 * (lib/billing-milestone-release). Both must produce the same invoice, from the
 * same locked schedule, under the same guards, so neither owns a copy.
 *
 * Runs inside the caller's tenant scope. Always a draft: nothing here sends,
 * and nothing here reaches QuickBooks.
 */

export type ScheduledInvoiceRefusal =
  | "project_not_found"
  | "no_contact"
  | "no_locked_schedule"
  | "schedule_drifted"
  | "milestone_already_invoiced"
  | "schedule_error";

export type ScheduledInvoiceResult<T> =
  | { ok: true; invoice: T }
  | { ok: false; code: ScheduledInvoiceRefusal; status: number; error: string; scheduleCode?: string };

async function create(projectId: string, milestoneKey: string, ledgerNote: string) {
  const { tenantId } = requireTenant();
  const [project, budget, config] = await Promise.all([
    prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true, contactId: true },
    }),
    prisma.projectBudget.findFirst({
      where: { projectId },
      include: { lineItems: { orderBy: { sortOrder: "asc" } } },
    }),
    prisma.tenantConfig.findFirst({
      select: { documentNumberPrefix: true, currency: true, salesTaxBps: true, ianaTimezone: true },
    }),
  ]);
  if (!project) {
    return { ok: false as const, code: "project_not_found" as const, status: 404, error: "Project not found" };
  }
  if (!project.contactId) {
    return {
      ok: false as const,
      code: "no_contact" as const,
      status: 400,
      error: "Assign a project contact before invoicing",
    };
  }
  if (
    !budget ||
    !budgetBaselineIsLocked(budget) ||
    !budget.contractedBaseCents ||
    !budget.billingTermsJson
  ) {
    return {
      ok: false as const,
      code: "no_locked_schedule" as const,
      status: 409,
      error: "An accepted locked budget with a billing schedule is required",
    };
  }

  const allocatedMilestones = allocateBillingSchedule(budget.billingTermsJson, budget.contractedBaseCents);
  const milestone = findAllocatedMilestone(budget.billingTermsJson, budget.contractedBaseCents, milestoneKey);
  const existingScheduledInvoices = await prisma.clientInvoice.findMany({
    where: { projectId, billingMilestoneKey: { not: null }, voidedAt: null },
    select: { billingMilestoneKey: true, subtotalCents: true },
  });
  const allocatedByKey = new Map(allocatedMilestones.map((row) => [row.key, row.amountCents]));
  if (
    existingScheduledInvoices.some(
      (invoice) =>
        !invoice.billingMilestoneKey ||
        allocatedByKey.get(invoice.billingMilestoneKey) !== invoice.subtotalCents,
    )
  ) {
    return {
      ok: false as const,
      code: "schedule_drifted" as const,
      status: 409,
      error:
        "The accepted value changed after a milestone was invoiced; reconcile the remaining billing schedule before creating another invoice",
    };
  }
  const lines = buildScheduleMilestoneLineItems(milestone, budget.lineItems);
  const totals = recomputeInvoiceTotals(lines, config?.salesTaxBps ?? 0);
  if (totals.subtotalCents !== milestone.amountCents) {
    throw new BillingScheduleError(
      "allocation_mismatch",
      "Milestone invoice lines did not reconcile to the scheduled subtotal.",
    );
  }
  const issuedAt = new Date();
  const dueAt = addTenantLocalDays(issuedAt, milestone.dueOffsetDays, config?.ianaTimezone || "UTC");
  const contactId = project.contactId;
  const invoice = await prisma.$transaction(async (tx) => {
    const existing = await tx.clientInvoice.findFirst({
      where: { projectId, billingMilestoneKey: milestone.key, voidedAt: null },
      select: { id: true },
    });
    if (existing) {
      throw new BillingScheduleError(
        "milestone_already_invoiced",
        `Billing milestone "${milestone.key}" already has a non-void invoice.`,
      );
    }
    const number = await generateClientInvoiceNumberInTx(tx, tenantId, config?.documentNumberPrefix || "INV");
    const created = await tx.clientInvoice.create({
      data: {
        tenantId,
        number,
        projectId,
        contactId,
        currency: config?.currency ?? "USD",
        subtotalCents: totals.subtotalCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
        issuedAt,
        dueAt,
        billingMilestoneKey: milestone.key,
        billingScheduleVersion: BILLING_SCHEDULE_VERSION,
        memo: milestone.label,
        lineItems: { create: invoiceLineCreateData(tenantId, totals.items) },
      },
      include: { lineItems: { orderBy: { sortOrder: "asc" } } },
    });
    await reconcileRevenueLedgerEntry(
      {
        projectId,
        sourceType: "client_invoice",
        sourceId: created.id,
        lifecycleStage: "expected",
        label: `Client invoice ${created.number}`,
        amountCents: created.totalCents,
        currency: created.currency,
        expectedAt: created.dueAt,
      },
      ledgerNote,
      tx,
    );
    return created;
  });
  return { ok: true as const, invoice };
}

export type ScheduledMilestoneInvoice = Extract<Awaited<ReturnType<typeof create>>, { ok: true }>["invoice"];

export async function createScheduledMilestoneInvoice(input: {
  projectId: string;
  milestoneKey: string;
  /** The ledger's one-line reason, for example "Scheduled invoice draft created". */
  ledgerNote: string;
}): Promise<ScheduledInvoiceResult<ScheduledMilestoneInvoice>> {
  try {
    return await create(input.projectId, input.milestoneKey, input.ledgerNote);
  } catch (error) {
    if (error instanceof BillingScheduleError) {
      const already = error.code === "milestone_already_invoiced";
      return {
        ok: false,
        code: already ? "milestone_already_invoiced" : "schedule_error",
        status: already ? 409 : 400,
        error: error.message,
        scheduleCode: error.code,
      };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return {
        ok: false,
        code: "milestone_already_invoiced",
        status: 409,
        error: "This billing milestone already has a non-void invoice",
      };
    }
    throw error;
  }
}

import type { CatalogCategory, EstimateLineItem } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  budgetLineFromEstimateLine,
  budgetLineMoneyFromEstimateLine,
} from "@/lib/budget-import-line";

// Estimate line items carry a CatalogCategory (GEAR, TRAVEL, ...). The budget's
// cost rollup (lib/budget-utils.ts budgetSummary) only sums line items stored
// under an AICP code A-I; anything else is SILENTLY EXCLUDED from FORECAST /
// MARGIN (see the note at lib/production-types.ts AICP_CATEGORIES). So we must
// translate the estimate category to its AICP bucket when seeding, or the money
// lands in line items that never roll up. ATL categories (ABOVE_THE_LINE,
// TALENT) map to C so the ATL/BTL split stays correct; production categories map
// to their obvious bucket; everything ambiguous falls through to I (the
// Insurance / Fees / Other catch-all) so it still counts toward the total.
const CATALOG_CATEGORY_TO_AICP: Partial<Record<CatalogCategory, string>> = {
  ABOVE_THE_LINE: "C",
  TALENT: "C",
  PRE_PRO: "A",
  CREW: "B",
  TRAVEL: "D",
  VEHICLE: "D",
  MATERIALS: "E",
  ART_DEPARTMENT: "E",
  LOCATION: "F",
  STUDIO: "F",
  GEAR: "G",
  EDITORIAL: "H",
  VFX: "H",
  AUDIO_POST: "H",
  COLOR: "H",
  GRAPHICS: "H",
  MUSIC: "H",
  POST: "H",
  DATA_SERVICES: "H",
  DELIVERABLES: "H",
  CATERING: "I",
  SAFETY: "I",
  RIGHTS: "I",
  PRODUCTION_FEE: "I",
  INSURANCE: "I",
  PAYROLL: "I",
};

export function catalogCategoryToAicp(category: CatalogCategory): string {
  return CATALOG_CATEGORY_TO_AICP[category] ?? "I";
}

// The repo's prisma client is extended (tenant auto-scoping), so its
// transaction client is NOT the base Prisma.TransactionClient. Derive the exact
// type from the client itself, matching lib/scope-estimate-generation.ts.
type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

// Shared estimate -> ProjectBudget seeding. This is the single source of truth
// for "an approved estimate becomes the project's contracted budget". It is used
// by brief promotion AND by estimate acceptance (convert + public portal) so the
// money lands on the budget no matter which door the deal came through.
//
// UNITS: Estimate.total and EstimateLineItem.unitRate are WHOLE DOLLARS
// (computeLineTotal = unitRate * qty * days). ProjectBudget.contractedBaseCents
// is CENTS, so convert with * 100. PER_MILE estimate rates are stored in cents
// ($0.72/mi = 72); BudgetLineItem.rate is a Float (dollars), so divide by 100 to
// get the exact per-mile dollar rate ($0.72), no rounding. This mirrors the
// brief-promote and budget/import seeding. Do not change the * 100 or the
// PER_MILE / 100 without re-checking the budget tiles.

type SeedEstimate = {
  id: string;
  totalCents: number;
  estimateNumber: string | null;
};

export type SeedBudgetResult = {
  created: boolean;
  contractedSet: boolean;
  lineItemsSeeded: number;
  baselineLocked?: boolean;
  acceptedEstimateId?: string | null;
  supersededAcceptedEstimate?: boolean;
};

export function budgetBaselineIsLocked(input: {
  acceptedEstimateId?: string | null;
  baselineLockedAt?: Date | null;
}): boolean {
  return Boolean(input.acceptedEstimateId && input.baselineLockedAt);
}

/** The line's display name, notes folded in. Shared by both builders. */
function displayName(li: EstimateLineItem): string {
  return li.notes ? `${li.name}: ${li.notes}` : li.name;
}

function buildLineItemData(tenantId: string, lineItems: EstimateLineItem[]) {
  return lineItems.map((li, i) => ({
    tenantId,
    sortIndex: li.sortOrder ?? i,
    name: displayName(li),
    // AICP bucket so the cost rolls into the right budget group.
    category: catalogCategoryToAicp(li.category),
    department: li.department ?? "",
    rateType: li.rateType,
    quantity: li.quantity,
    days: li.days,
    // PER_MILE divides by 100 (row convention is cents-per-mile × 100), and
    // PERCENT_* rows carry basis points in unitRateCents, so they move to
    // percentBps rather than being copied into a money column. See
    // lib/budget-import-line.ts; matches what lib/approvals.ts writes.
    ...budgetLineMoneyFromEstimateLine(li),
  }));
}

function buildProjectBudgetLineItemData(
  tenantId: string,
  lineItems: EstimateLineItem[],
) {
  return lineItems.map((li, i) => {
    // BudgetLineItem has no percentBps column and totals as rate × qty × days,
    // so a percent line is resolved to its already-computed dollar amount.
    const money = budgetLineFromEstimateLine({
      ...li,
      name: displayName(li),
    });
    return {
      tenantId,
      category: catalogCategoryToAicp(li.category),
      description: money.description,
      unitRateCents: money.unitRateCents,
      rateType: money.rateType,
      quantity: money.quantity,
      days: money.days,
      overtimeRateCents: 0,
      overtimeHours: 0,
      markupBps: 0,
      taxable: li.taxable,
      sortOrder: li.sortOrder ?? i,
    };
  });
}

async function seedFinancialProjectBudget(
  tx: TxClient,
  args: {
    tenantId: string;
    projectId: string;
    estimate: SeedEstimate;
    totalCents: number;
    lineItems: EstimateLineItem[];
  },
) {
  const { tenantId, projectId, estimate, totalCents, lineItems } = args;
  const contractedBaseCents = totalCents > 0 ? totalCents : null;
  const seedNote = `Seeded from estimate ${estimate.estimateNumber ?? estimate.id}`;
  const lineItemData = buildProjectBudgetLineItemData(tenantId, lineItems);

  const existing = await tx.projectBudget.findFirst({
    where: { projectId },
    select: { id: true, contractedBaseCents: true },
  });

  if (!existing) {
    await tx.projectBudget.create({
      data: {
        tenantId,
        projectId,
        contractedBaseCents,
        notes: seedNote,
        lineItems: lineItemData.length ? { create: lineItemData } : undefined,
      },
    });
    return {
      created: true,
      contractedSet: contractedBaseCents != null,
      lineItemsSeeded: lineItemData.length,
    };
  }

  let contractedSet = false;
  if (existing.contractedBaseCents == null && contractedBaseCents != null) {
    await tx.projectBudget.update({
      where: { id: existing.id },
      data: { contractedBaseCents, notes: seedNote },
    });
    contractedSet = true;
  }

  let lineItemsSeeded = 0;
  if (lineItemData.length > 0) {
    const lineCount = await tx.budgetLineItem.count({
      where: { budgetId: existing.id },
    });
    if (lineCount === 0) {
      await tx.budgetLineItem.createMany({
        data: lineItemData.map((line) => ({ ...line, budgetId: existing.id })),
      });
      lineItemsSeeded = lineItemData.length;
    }
  }

  return { created: false, contractedSet, lineItemsSeeded };
}

/**
 * Canonical client-decision seeder. Writes only the operational
 * ProjectBudget/BudgetLineItem spine and is idempotent for approval retries.
 *
 * The older seedProjectBudgetFromEstimate helper below intentionally retains
 * its dual-write behavior for unrelated compatibility callers.
 */
export async function seedOperationalProjectBudgetFromEstimate(
  tx: TxClient,
  args: {
    tenantId: string;
    projectId: string;
    estimate: SeedEstimate;
    lineItems: EstimateLineItem[];
  },
): Promise<SeedBudgetResult> {
  const totalCents = args.estimate.totalCents > 0 ? args.estimate.totalCents : 0;
  const contractedBaseCents = totalCents > 0 ? totalCents : null;
  const seedNote = `Seeded from accepted estimate ${args.estimate.estimateNumber ?? args.estimate.id}`;
  const lineItemData = buildProjectBudgetLineItemData(args.tenantId, args.lineItems);
  const existing = await tx.projectBudget.findFirst({
    where: { projectId: args.projectId },
    select: {
      id: true,
      acceptedEstimateId: true,
      baselineLockedAt: true,
      _count: { select: { lineItems: true } },
    },
  });

  if (!existing) {
    await tx.projectBudget.create({
      data: {
        tenantId: args.tenantId,
        projectId: args.projectId,
        contractedBaseCents,
        notes: seedNote,
        acceptedEstimateId: args.estimate.id,
        baselineLockedAt: new Date(),
        lineItems: lineItemData.length ? { create: lineItemData } : undefined,
      },
    });
    return {
      created: true,
      contractedSet: contractedBaseCents != null,
      lineItemsSeeded: lineItemData.length,
      baselineLocked: true,
      acceptedEstimateId: args.estimate.id,
      supersededAcceptedEstimate: false,
    };
  }

  if (
    existing.acceptedEstimateId === args.estimate.id &&
    existing.baselineLockedAt
  ) {
    return {
      created: false,
      contractedSet: contractedBaseCents != null,
      lineItemsSeeded: existing._count.lineItems,
      baselineLocked: true,
      acceptedEstimateId: args.estimate.id,
      supersededAcceptedEstimate: false,
    };
  }

  // Approval is the contract boundary: a budget pre-seeded during producer
  // promotion must now reflect the option the client actually selected.
  // Replace only operational line rows; legacy Budget/BudgetLine are untouched.
  await tx.projectBudget.update({
    where: { id: existing.id },
    data: {
      contractedBaseCents,
      acceptedEstimateId: args.estimate.id,
      baselineLockedAt: new Date(),
    },
  });
  await tx.budgetLineItem.deleteMany({ where: { budgetId: existing.id } });
  if (lineItemData.length > 0) {
    await tx.budgetLineItem.createMany({
      data: lineItemData.map((line) => ({ ...line, budgetId: existing.id })),
    });
  }
  return {
    created: false,
    contractedSet: contractedBaseCents != null,
    lineItemsSeeded: lineItemData.length,
    baselineLocked: true,
    acceptedEstimateId: args.estimate.id,
    supersededAcceptedEstimate:
      existing.acceptedEstimateId != null &&
      existing.acceptedEstimateId !== args.estimate.id,
  };
}

/**
 * Ensure the project's ProjectBudget reflects the estimate's contracted value
 * and line items. Idempotent and non-destructive:
 *   - No budget yet    -> create one with contractedBaseCents + line items.
 *   - Budget exists, contracted null -> fill contractedBaseCents (never clobber
 *     a price someone already set by hand).
 *   - Budget exists, zero line items -> seed line items (never duplicate onto a
 *     budget that already has them).
 *
 * Pass a transaction client so the caller controls atomicity.
 */
export async function seedProjectBudgetFromEstimate(
  tx: TxClient,
  args: {
    tenantId: string;
    projectId: string;
    estimate: SeedEstimate;
    lineItems: EstimateLineItem[];
  },
): Promise<SeedBudgetResult> {
  const { tenantId, projectId, estimate, lineItems } = args;
  // PE seam (C2): estimate totals are ALREADY integer cents here (donor
  // carried Float dollars and multiplied by 100).
  const totalCents = estimate.totalCents > 0 ? estimate.totalCents : 0;
  const lineItemData = buildLineItemData(tenantId, lineItems);
  const financialBudget = await seedFinancialProjectBudget(tx, {
    tenantId,
    projectId,
    estimate,
    totalCents,
    lineItems,
  });

  const existing = await tx.budget.findFirst({
    where: { projectId },
    select: { id: true },
  });

  if (!existing) {
    await tx.budget.create({
      data: {
        tenantId,
        projectId,
        estimateId: estimate.id,
        subtotalCents: totalCents,
        totalCents,
        lines: lineItemData.length ? { create: lineItemData } : undefined,
      },
    });
    return {
      created: true,
      contractedSet: financialBudget.contractedSet || totalCents > 0,
      lineItemsSeeded: Math.max(
        financialBudget.lineItemsSeeded,
        lineItemData.length,
      ),
    };
  }

  let lineItemsSeeded = 0;
  if (lineItemData.length > 0) {
    const lineCount = await tx.budgetLine.count({
      where: { budgetId: existing.id },
    });
    if (lineCount === 0) {
      await tx.budgetLine.createMany({
        data: lineItemData.map((li) => ({ ...li, budgetId: existing.id })),
      });
      lineItemsSeeded = lineItemData.length;
    }
  }

  return {
    created: false,
    contractedSet: financialBudget.contractedSet,
    lineItemsSeeded: Math.max(
      financialBudget.lineItemsSeeded,
      lineItemsSeeded,
    ),
  };
}

/**
 * When an estimate is accepted, it may belong to a brief that was ALREADY
 * promoted to a project (estimates generated after promotion are the common
 * case). Resolve that existing project so acceptance attaches to it instead of
 * forking a second, money-only project. Returns null for standalone estimates
 * or when the brief's project was soft-deleted (caller then creates fresh).
 *
 * Link path: Estimate <- BidScenario.briefId -> Brief.projectId, with
 * ScopeSnapshot as the fallback for non-scenario estimates.
 */
export async function resolveBriefProjectIdForEstimate(
  tx: TxClient,
  estimateId: string,
): Promise<string | null> {
  const viaScenario = await tx.bidScenario.findFirst({
    where: { estimateId },
    select: {
      brief: {
        select: {
          projectId: true,
          project: { select: { deletedAt: true } },
        },
      },
    },
  });
  const scenarioBrief = viaScenario?.brief;
  if (scenarioBrief?.projectId && scenarioBrief.project?.deletedAt == null) {
    return scenarioBrief.projectId;
  }

  const viaSnapshot = await tx.scopeSnapshot.findFirst({
    where: { estimateId },
    select: {
      brief: {
        select: {
          projectId: true,
          project: { select: { deletedAt: true } },
        },
      },
    },
  });
  const snapshotBrief = viaSnapshot?.brief;
  if (snapshotBrief?.projectId && snapshotBrief.project?.deletedAt == null) {
    return snapshotBrief.projectId;
  }

  return null;
}

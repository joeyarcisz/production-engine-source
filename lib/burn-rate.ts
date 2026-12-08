import { prisma } from "./prisma";
import { offLedgerSpend, outstandingCommitted } from "./off-ledger-spend";
import { getActiveProjectOrThrow } from "./project-utils";
import { AICP_CATEGORIES, UNCATEGORIZED_DEPARTMENT_CODE } from "./production-types";
import { lineGrandTotalCents } from "./budget-utils";

/**
 * Day-by-day burn dashboard compute (Phase 8).
 *
 * The on-set LP wakes up wanting one thing: "where am I on day 3 of 5,
 * tracking under, on, or over?" This module composes that answer from
 * the data the system already has, no schema changes required:
 *
 *   - ScheduleDay (count of total shoot days)
 *   - DailyProductionReport (per-day status: draft / in_progress / wrapped)
 *   - HotCostEntry (per-day overruns approved on the day)
 *   - CommitmentLedgerEntry (paid + committed totals at lifecycleStage)
 *   - BudgetLineItem (per-category estimate)
 *
 * The pace signal is the headline: are we running under, on, or over the
 * line based on what we've spent so far + what we've committed + a
 * straight-line projection of remaining days at the same daily burn rate.
 */

export type Pace = "under" | "on" | "over";

export interface DepartmentBurn {
  code: string;
  name: string;
  estimate: number;
  actual: number;
  committed: number;
  forecast: number;
  pace: Pace;
  /** (actual + committed) ÷ estimate, used to color the chip. */
  burnRatio: number;
}

export interface DailyTrendBar {
  date: string;
  status: "wrapped" | "in_progress" | "draft" | "future";
  setupsPlanned: number | null;
  setupsCompleted: number | null;
  hotCostTotal: number;
}

export interface RecentHotCost {
  id: string;
  date: string;
  label: string;
  amount: number;
  category: string;
}

export interface BurnReport {
  projectId: string;
  computedAt: string;

  daysTotal: number;
  daysCompleted: number;
  daysInProgress: number;
  daysRemaining: number;

  spendToDate: number;
  committedToDate: number;
  budgetGrandTotal: number;

  /** spendToDate ÷ daysCompleted (with daysInProgress counted as 0.5). */
  avgDailyBurn: number;
  /** spendToDate + (avgDailyBurn × daysRemaining) + committedToDate. */
  projectedEndOfShoot: number;
  variance: number;
  variancePercent: number;
  pace: Pace;
  /** The day number (fractional) where this burn rate would hit budget. Null when not over pace. */
  daysUntilBudgetExhausted: number | null;

  byDepartment: DepartmentBurn[];
  recentDays: DailyTrendBar[];
  recentHotCosts: RecentHotCost[];

  /** True when the project has too few wrapped days for a meaningful pace projection. */
  insufficientData: boolean;
}

const PACE_OVER_RATIO = 0.10;        // > 10% over estimate = red
const PACE_UNDER_RATIO = -0.05;      // > 5% under estimate = green
const SUFFICIENT_DATA_DAYS = 1;      // need at least 1 wrapped day for projection

const CATEGORY_CODES = new Set<string>(AICP_CATEGORIES.map((c) => c.code));

/**
 * The budget category a ledger or actual row burns against. Paid crew bills
 * and crew marked paid are filed as "crew" rather than a category, and are
 * Shooting Crew (B). Anything else without a category is the catch-all row.
 */
export function burnCategory(department: string | null | undefined): string {
  if (department && CATEGORY_CODES.has(department)) return department;
  if (department?.trim().toLowerCase() === "crew") return "B";
  return UNCATEGORIZED_DEPARTMENT_CODE;
}

export async function computeBurnReport(projectId: string): Promise<BurnReport> {
  const [project, scheduleDays, dprs, ledgerCommittedEntries, ledgerPaidEntries, budget] = await Promise.all([
    getActiveProjectOrThrow(projectId, {
      select: { id: true },
    }),
    prisma.scheduleDay.findMany({
      where: { projectId },
      select: { id: true, date: true },
      orderBy: { date: "asc" },
    }),
    prisma.dailyProductionReport.findMany({
      where: { projectId },
      include: {
        hotCosts: { select: { id: true, label: true, amountCents: true, category: true, department: true, createdAt: true } },
      },
      orderBy: { shootDate: "asc" },
    }),
    prisma.commitmentLedgerEntry.findMany({
      where: { projectId, lifecycleStage: "committed", voidedAt: null },
      select: { department: true, amountCents: true, sourceType: true, sourceId: true },
    }),
    prisma.commitmentLedgerEntry.findMany({
      where: { projectId, lifecycleStage: "paid", voidedAt: null },
      select: { department: true, amountCents: true, sourceType: true, sourceId: true },
    }),
    prisma.projectBudget.findFirst({
      where: { projectId },
      include: { lineItems: { select: { category: true, unitRateCents: true, quantity: true, days: true, overtimeRateCents: true, overtimeHours: true, markupBps: true } } },
    }),
  ]);

  void project;

  // Receipts, coded card charges and purchase hot costs are spend too
  // (lib/off-ledger-spend.ts), each once.
  const offLedger = await offLedgerSpend(projectId);
  const committedEntries = outstandingCommitted(ledgerCommittedEntries, offLedger);
  const paidEntries: { department: string | null; amountCents: number; sourceType?: string; sourceId?: string }[] = [
    ...ledgerPaidEntries,
    ...offLedger.actual,
  ];

  // A vendor invoice's ledger rows carry no department; its budget line does.
  const undepartedInvoiceIds = [...ledgerCommittedEntries, ...ledgerPaidEntries]
    .filter((e) => e.sourceType === "vendor_invoice" && !e.department)
    .map((e) => e.sourceId);
  const invoiceCategory = new Map(
    (undepartedInvoiceIds.length
      ? await prisma.vendorInvoice.findMany({
          where: { id: { in: [...new Set(undepartedInvoiceIds)] } },
          select: { id: true, budgetLineItem: { select: { category: true } } },
        })
      : []
    ).map((invoice) => [invoice.id, invoice.budgetLineItem?.category ?? null]),
  );
  const departmentOf = (e: { department: string | null; sourceType?: string; sourceId?: string }) =>
    burnCategory(e.department || (e.sourceType === "vendor_invoice" && e.sourceId ? invoiceCategory.get(e.sourceId) : null));

  // Day counts. ScheduleDay is the planned shoot length; DPR status tells us where we are in it.
  const daysTotal = scheduleDays.length || dprs.length || 0;
  const daysCompleted = dprs.filter((d) => d.status === "wrapped").length;
  const daysInProgress = dprs.filter((d) => d.status === "in_progress").length;
  const daysRemaining = Math.max(daysTotal - daysCompleted - daysInProgress, 0);

  // Spend totals: the ledger plus the off-ledger spend above.
  const spendToDate = paidEntries.reduce((sum, e) => sum + e.amountCents / 100, 0);
  const committedToDate = committedEntries.reduce((sum, e) => sum + e.amountCents / 100, 0);

  // Budget per-category and total.
  const budgetByCategory: Record<string, number> = {};
  let budgetGrandTotal = 0;
  for (const li of budget?.lineItems ?? []) {
    // Canonical per-line total (shared with the Budget tab and EFC) so the burn
    // dashboard reconciles exactly with the grand total BudgetTab reports.
    const withMarkup = lineGrandTotalCents(li) / 100;
    budgetByCategory[li.category] = (budgetByCategory[li.category] ?? 0) + withMarkup;
    budgetGrandTotal += withMarkup;
  }
  // Add the budget header percentages (insurance, contingency, production fee) so
  // the burn dashboard reconciles with what the BudgetTab reports as grand total.
  if (budget) {
    const subtotal = budgetGrandTotal;
    budgetGrandTotal += subtotal * (budget.insuranceBps / 10_000);
    budgetGrandTotal += subtotal * (budget.contingencyBps / 10_000);
    budgetGrandTotal += subtotal * (budget.productionFeeBps / 10_000);
  }

  // Average daily burn: count in-progress days as half-credit so a producer
  // mid-day-3 doesn't get a wildly optimistic projection by treating "today"
  // as zero spend.
  const effectiveDaysElapsed = daysCompleted + daysInProgress * 0.5;
  const avgDailyBurn = effectiveDaysElapsed > 0 ? spendToDate / effectiveDaysElapsed : 0;

  // Forward-projection: spend + (burn rate × days remaining) + committed not yet paid.
  // Committed is added separately because those obligations will land regardless of how
  // many shoot days remain (post payroll, vendor invoices, etc.).
  const projectedEndOfShoot = spendToDate + avgDailyBurn * daysRemaining + committedToDate;
  const variance = projectedEndOfShoot - budgetGrandTotal;
  const variancePercent = budgetGrandTotal > 0 ? variance / budgetGrandTotal : 0;
  const insufficientData = effectiveDaysElapsed < SUFFICIENT_DATA_DAYS;

  let pace: Pace = "on";
  if (insufficientData) {
    pace = "on";
  } else if (variancePercent > PACE_OVER_RATIO) {
    pace = "over";
  } else if (variancePercent < PACE_UNDER_RATIO) {
    pace = "under";
  }

  // When over pace, project at what day number this burn rate will hit the budget cap.
  // Useful for the "at this pace you hit the line by day X" callout.
  let daysUntilBudgetExhausted: number | null = null;
  if (pace === "over" && avgDailyBurn > 0) {
    const remainingHeadroom = budgetGrandTotal - spendToDate - committedToDate;
    if (remainingHeadroom > 0) {
      const daysOfHeadroom = remainingHeadroom / avgDailyBurn;
      daysUntilBudgetExhausted = effectiveDaysElapsed + daysOfHeadroom;
    } else {
      daysUntilBudgetExhausted = effectiveDaysElapsed;
    }
  }

  // Per-department burn. AICP categories from the budget; entries that don't
  // map to a category bucket get rolled into the catch-all row at the bottom.
  const ledgerActualByCategory: Record<string, number> = {};
  for (const e of paidEntries) {
    const key = departmentOf(e);
    ledgerActualByCategory[key] = (ledgerActualByCategory[key] ?? 0) + e.amountCents / 100;
  }
  const ledgerCommittedByCategory: Record<string, number> = {};
  for (const e of committedEntries) {
    const key = departmentOf(e);
    ledgerCommittedByCategory[key] = (ledgerCommittedByCategory[key] ?? 0) + e.amountCents / 100;
  }

  const byDepartment: DepartmentBurn[] = AICP_CATEGORIES.map((cat) => {
    const estimate = budgetByCategory[cat.code] ?? 0;
    const actual = ledgerActualByCategory[cat.code] ?? 0;
    const committed = ledgerCommittedByCategory[cat.code] ?? 0;
    const forecast = Math.max(estimate, actual + committed);
    const burnRatio = estimate > 0 ? (actual + committed) / estimate : 0;
    let deptPace: Pace = "on";
    if (estimate > 0) {
      if (burnRatio - 1 > PACE_OVER_RATIO) deptPace = "over";
      else if (burnRatio - 1 < PACE_UNDER_RATIO && effectiveDaysElapsed >= daysTotal * 0.5) deptPace = "under";
    }
    return {
      code: cat.code,
      name: cat.name,
      estimate,
      actual,
      committed,
      forecast,
      pace: deptPace,
      burnRatio,
    };
  }).filter((d) => d.estimate > 0 || d.actual > 0 || d.committed > 0);

  // Spend with no budget category (a card charge coded to the job but to no
  // line, a hot cost filed under its own category, a ledger row with none) is
  // still in the totals above, so it gets a row of its own and the rows add
  // up to them.
  const otherActual = ledgerActualByCategory[UNCATEGORIZED_DEPARTMENT_CODE] ?? 0;
  const otherCommitted = ledgerCommittedByCategory[UNCATEGORIZED_DEPARTMENT_CODE] ?? 0;
  if (otherActual > 0 || otherCommitted > 0) {
    byDepartment.push({
      code: UNCATEGORIZED_DEPARTMENT_CODE,
      name: "Not on a budget line",
      estimate: 0,
      actual: otherActual,
      committed: otherCommitted,
      forecast: otherActual + otherCommitted,
      pace: "on",
      burnRatio: 0,
    });
  }

  // Daily trend: last 7 days of DPRs with hot cost totals overlaid.
  const recentDays: DailyTrendBar[] = dprs.slice(-7).map((dpr) => ({
    date: dpr.shootDate.toISOString().slice(0, 10),
    status: dpr.status as "wrapped" | "in_progress" | "draft",
    setupsPlanned: dpr.setupsPlanned,
    setupsCompleted: dpr.setupsCompleted,
    hotCostTotal: dpr.hotCosts.reduce((sum, hc) => sum + hc.amountCents / 100, 0),
  }));

  // Recent hot costs for the alert strip: most recent 5 across all DPRs.
  const allHotCosts = dprs.flatMap((dpr) =>
    dpr.hotCosts.map((hc) => ({
      id: hc.id,
      date: dpr.shootDate.toISOString().slice(0, 10),
      label: hc.label,
      amount: hc.amountCents / 100,
      category: hc.category,
    })),
  );
  allHotCosts.sort((a, b) => (a.date < b.date ? 1 : -1));
  const recentHotCosts = allHotCosts.slice(0, 5);

  return {
    projectId,
    computedAt: new Date().toISOString(),
    daysTotal,
    daysCompleted,
    daysInProgress,
    daysRemaining,
    spendToDate,
    committedToDate,
    budgetGrandTotal,
    avgDailyBurn,
    projectedEndOfShoot,
    variance,
    variancePercent,
    pace,
    daysUntilBudgetExhausted,
    byDepartment,
    recentDays,
    recentHotCosts,
    insufficientData,
  };
}

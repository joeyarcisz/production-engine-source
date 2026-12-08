import type { BudgetLineItemEntry, ProjectBudgetDetail } from "@/lib/production-types";
import { AICP_CATEGORIES } from "@/lib/production-types";
import { burdenAmount, type BurdenProfileShape } from "@/lib/burden";
import { hasConfiguredTargetMargin } from "@/lib/finance-trust";

// AICP categories that count as labor (Shooting Crew + Cast/Talent). Mirrors
// BURDENABLE_CATEGORIES in lib/burden.ts; kept local so labor-summary callers
// don't need a second import.
const LABOR_CATEGORY_CODES = ["B", "C"] as const;

// ── Line Item Computations ──

// The numeric fields the per-line math reads. Widened from BudgetLineItemEntry
// so any row carrying these (incl. a raw Prisma BudgetLineItem) is a valid
// input. This is the single source of truth for "what a budget line costs":
// computeEFC (lib/efc.ts) calls lineGrandTotal too, so the Budget tab and the
// forecast/portfolio never diverge on the same line.
export type LineMathFields = Pick<
  BudgetLineItemEntry,
  "rate" | "quantity" | "days" | "otRate" | "otHours" | "markupPercent"
>;

export function lineSubtotal(item: LineMathFields): number {
  return Math.round(item.rate * item.quantity * item.days);
}

function lineOtTotal(item: LineMathFields): number {
  return Math.round(item.otRate * item.otHours * item.quantity);
}

export function lineEstimated(item: LineMathFields): number {
  return lineSubtotal(item) + lineOtTotal(item);
}

export function lineMarkupTotal(item: LineMathFields): number {
  return Math.round(lineEstimated(item) * (item.markupPercent / 100));
}

export function lineGrandTotal(item: LineMathFields): number {
  return lineEstimated(item) + lineMarkupTotal(item);
}

/** Canonical calculation for persisted Module 4 budget rows. */
export function lineGrandTotalCents(item: {
  unitRateCents: number;
  quantity: number | { toString(): string };
  days: number | { toString(): string };
  overtimeRateCents: number;
  overtimeHours: number | { toString(): string };
  markupBps: number;
}): number {
  const quantity = Number(item.quantity);
  const days = Number(item.days);
  const overtimeHours = Number(item.overtimeHours);
  const subtotal = Math.round(item.unitRateCents * quantity * days);
  const overtime = Math.round(item.overtimeRateCents * overtimeHours * quantity);
  const beforeMarkup = subtotal + overtime;
  return beforeMarkup + Math.round((beforeMarkup * item.markupBps) / 10_000);
}

export function lineVariance(item: BudgetLineItemEntry): number | null {
  if (item.actual === null) return null;
  return lineGrandTotal(item) - item.actual;
}

// ── Category Computations ──

export interface CategoryTotals {
  code: string;
  name: string;
  lineType: string;
  estimated: number;
  grandTotal: number;
  actual: number;
  hasActuals: boolean;
}

export function categoryTotals(items: BudgetLineItemEntry[], categoryCode: string): CategoryTotals {
  const cat = AICP_CATEGORIES.find((c) => c.code === categoryCode);
  const catItems = items.filter((i) => i.category === categoryCode);

  let estimated = 0;
  let grandTotal = 0;
  let actual = 0;
  let hasActuals = false;

  for (const item of catItems) {
    estimated += lineEstimated(item);
    grandTotal += lineGrandTotal(item);
    if (item.actual !== null) {
      actual += item.actual;
      hasActuals = true;
    }
  }

  return {
    code: categoryCode,
    name: cat?.name ?? categoryCode,
    lineType: cat?.lineType ?? "BTL",
    estimated,
    grandTotal,
    actual,
    hasActuals,
  };
}

// ── Budget Summary ──

export interface BudgetSummary {
  atlSubtotal: number;
  btlSubtotal: number;
  subtotal: number;
  insuranceAmount: number;
  contingencyAmount: number;
  productionFeeAmount: number;
  grandTotal: number;
  totalActual: number;
  hasAnyActuals: boolean;
  totalVariance: number | null;
  categories: CategoryTotals[];
  margin: MarginCalc;
  /** Phase 7: burden amount applied on top of category subtotals. 0 when burden is disabled. */
  burdenAmount: number;
  /** grandTotal + burdenAmount. Equal to grandTotal when burden disabled. */
  loadedGrandTotal: number;
}

export interface MarginCalc {
  hasClientPrice: boolean;
  /** Original contract amount, in dollars. */
  contractedBase: number;
  /** Sum of approved change order client-price deltas, in dollars. */
  approvedChanges: number;
  /** Sum of submitted-but-not-yet-approved change order deltas, in dollars. */
  pendingChanges: number;
  /** Current approved client price in dollars (contractedBase + approvedChanges). */
  clientPrice: number;
  agencyFee: number;
  internalBudget: number;
  /** Cost estimate WITHOUT burden (always available, useful for showing "before burden"). */
  costEstimate: number;
  costActual: number;

  /** Phase 7: cost estimate INCLUDING burden. Equal to costEstimate when burden is disabled. */
  costEstimateLoaded: number;
  /** Phase 7: burden amount included in costEstimateLoaded. */
  burdenAmount: number;

  /** Margin against internal budget using costEstimate (pre-burden). */
  marginEstimate: number;
  marginActual: number | null;
  marginPercentEstimate: number;
  marginPercentActual: number | null;

  /** Phase 7: margin against internal budget using costEstimateLoaded. The "real" margin once burden is enabled. */
  marginEstimateLoaded: number;
  marginPercentEstimateLoaded: number;

  marginTargetPercent: number | null;
  /** Whether unloaded margin meets target. */
  meetsTarget: boolean | null;
  /** Phase 7: whether LOADED margin meets target. This is the EP-grade signal once burden is on. */
  meetsTargetLoaded: boolean | null;

  /** True when no burden was applied (profile disabled or absent). UI labels accordingly. */
  isUnloaded: boolean;
}

export function budgetSummary(
  budget: ProjectBudgetDetail,
  burdenProfile?: BurdenProfileShape | null,
): BudgetSummary {
  const categories = AICP_CATEGORIES.map((cat) =>
    categoryTotals(budget.lineItems, cat.code)
  );

  let atlSubtotal = 0;
  let btlSubtotal = 0;
  let totalActual = 0;
  let hasAnyActuals = false;
  // Phase 7: sum burden across categories that carry payroll burden.
  let totalBurdenAmount = 0;

  for (const cat of categories) {
    if (cat.lineType === "ATL") {
      atlSubtotal += cat.grandTotal;
    } else {
      btlSubtotal += cat.grandTotal;
    }
    if (cat.hasActuals) {
      totalActual += cat.actual;
      hasAnyActuals = true;
    }
    totalBurdenAmount += burdenAmount(cat.grandTotal, burdenProfile, cat.code);
  }

  const subtotal = atlSubtotal + btlSubtotal;
  const insuranceAmount = Math.round(subtotal * (budget.insurancePercent / 100));
  const contingencyAmount = Math.round(subtotal * (budget.contingencyPercent / 100));
  const productionFeeAmount = Math.round(subtotal * (budget.productionFeePercent / 100));
  const grandTotal = subtotal + insuranceAmount + contingencyAmount + productionFeeAmount;
  const loadedGrandTotal = grandTotal + totalBurdenAmount;

  const margin = marginCalc(
    budget,
    {
      costEstimate: grandTotal,
      costActual: hasAnyActuals ? totalActual : null,
    },
    { burdenAmount: totalBurdenAmount, burdenEnabled: !!burdenProfile?.enabled },
  );

  return {
    atlSubtotal,
    btlSubtotal,
    subtotal,
    insuranceAmount,
    contingencyAmount,
    productionFeeAmount,
    grandTotal,
    totalActual,
    hasAnyActuals,
    totalVariance: hasAnyActuals ? grandTotal - totalActual : null,
    categories,
    margin,
    burdenAmount: totalBurdenAmount,
    loadedGrandTotal,
  };
}

// ── Labor Summary ──
//
// Shared "labor-only" view of the budget, so the Crew tab can render the same
// headroom number BudgetTab shows for categories B + C. Read-only computation
// off the same line-item array, plus burden when enabled (matches budgetSummary).
//
// All amounts here are dollars (BudgetLineItem.rate and .actual are dollar
// integers, not cents, per the schema).

export interface LaborSummary {
  /** Loaded grand total of AICP categories B + C (includes burden when enabled). */
  laborBudget: number;
  /** Sum of producer-entered `actual` values across labor line items. */
  workingActual: number;
  /** True when at least one labor line has an `actual` entered. */
  hasWorkingActual: boolean;
  /** laborBudget minus workingActual. Negative when over budget. */
  headroom: number;
  /** Headroom band for tone: ok > 10%, tight 0-10%, over < 0. */
  headroomState: "ok" | "tight" | "over";
  /** Per-labor-category breakdown for optional drill-down. */
  categories: CategoryTotals[];
}

export function laborSummary(
  budget: Pick<ProjectBudgetDetail, "lineItems">,
  burdenProfile?: BurdenProfileShape | null,
): LaborSummary {
  const categories = LABOR_CATEGORY_CODES.map((code) =>
    categoryTotals(budget.lineItems, code),
  );

  let laborBudget = 0;
  let workingActual = 0;
  let hasWorkingActual = false;

  for (const cat of categories) {
    laborBudget += cat.grandTotal + burdenAmount(cat.grandTotal, burdenProfile, cat.code);
    if (cat.hasActuals) {
      workingActual += cat.actual;
      hasWorkingActual = true;
    }
  }

  const headroom = laborBudget - workingActual;
  let headroomState: LaborSummary["headroomState"] = "ok";
  if (headroom < 0) headroomState = "over";
  else if (laborBudget > 0 && headroom / laborBudget < 0.1) headroomState = "tight";

  return {
    laborBudget,
    workingActual,
    hasWorkingActual,
    headroom,
    headroomState,
    categories,
  };
}

// ── Margin ──

/**
 * Compute the deal economics for a project budget. All amounts are dollars
 * (not cents). The schema stores cents, this function converts at boundaries.
 *
 * Client price math intentionally separates the contracted base from approved
 * change order deltas so history is auditable and pending change orders can be
 * surfaced separately (per Codex review 2026-04-27). The current client price
 * is contractedBase + sum(approved CO deltas).
 *
 * Margin returned here is UNLOADED, it does not include payroll burden,
 * fringes, or workers comp. Until Phase 7 (burden coefficients) lands, the
 * UI must label this as such (`isUnloaded: true` is set on the result).
 */
export function marginCalc(
  budget: Pick<
    ProjectBudgetDetail,
    | "contractedBaseCents"
    | "agencyFeePercent"
    | "agencyFeeCents"
    | "internalBudgetCents"
    | "marginTargetPercent"
  > & { changeOrders?: { status: string; clientPriceDeltaCents: number | null }[] },
  costs: { costEstimate: number; costActual: number | null },
  burden: { burdenAmount: number; burdenEnabled: boolean } = { burdenAmount: 0, burdenEnabled: false },
): MarginCalc {
  const contractedBase = (budget.contractedBaseCents ?? 0) / 100;
  const hasClientPrice =
    budget.contractedBaseCents != null && budget.contractedBaseCents > 0;

  // Sum approved + pending CO deltas. "approved" rolls into current price;
  // "submitted" surfaces separately as pending impact for the EP.
  let approvedDeltaCents = 0;
  let pendingDeltaCents = 0;
  for (const co of budget.changeOrders ?? []) {
    const delta = co.clientPriceDeltaCents ?? 0;
    if (co.status === "approved") approvedDeltaCents += delta;
    else if (co.status === "submitted") pendingDeltaCents += delta;
  }
  const approvedChanges = approvedDeltaCents / 100;
  const pendingChanges = pendingDeltaCents / 100;

  const clientPrice = contractedBase + approvedChanges;

  // Agency fee: explicit cents wins, otherwise compute from percent on
  // current price (post-approved-CO).
  let agencyFee = 0;
  if (budget.agencyFeeCents != null) {
    agencyFee = budget.agencyFeeCents / 100;
  } else if (budget.agencyFeePercent != null && hasClientPrice) {
    agencyFee = Math.round(clientPrice * (budget.agencyFeePercent / 100));
  }

  // Internal budget: explicit override wins (mirrors Season precedent).
  const internalBudget =
    budget.internalBudgetCents != null
      ? budget.internalBudgetCents / 100
      : Math.max(clientPrice - agencyFee, 0);

  const marginEstimate = internalBudget - costs.costEstimate;
  const marginActual =
    costs.costActual != null ? internalBudget - costs.costActual : null;

  const marginPercentEstimate =
    internalBudget > 0 ? (marginEstimate / internalBudget) * 100 : 0;
  const marginPercentActual =
    costs.costActual != null && internalBudget > 0
      ? ((internalBudget - costs.costActual) / internalBudget) * 100
      : null;

  const meetsTarget =
    hasConfiguredTargetMargin(budget.marginTargetPercent) && hasClientPrice
      ? marginPercentEstimate >= budget.marginTargetPercent
      : null;

  // Phase 7: loaded variants. When burden is disabled we keep these equal to
  // the unloaded values so the UI can render the "loaded" tile uniformly
  // without branching on whether burden is on.
  const costEstimateLoaded = costs.costEstimate + burden.burdenAmount;
  const marginEstimateLoaded = internalBudget - costEstimateLoaded;
  const marginPercentEstimateLoaded =
    internalBudget > 0 ? (marginEstimateLoaded / internalBudget) * 100 : 0;
  const meetsTargetLoaded =
    hasConfiguredTargetMargin(budget.marginTargetPercent) && hasClientPrice
      ? marginPercentEstimateLoaded >= budget.marginTargetPercent
      : null;

  return {
    hasClientPrice,
    contractedBase,
    approvedChanges,
    pendingChanges,
    clientPrice,
    agencyFee,
    internalBudget,
    costEstimate: costs.costEstimate,
    costActual: costs.costActual ?? 0,
    costEstimateLoaded,
    burdenAmount: burden.burdenAmount,
    marginEstimate,
    marginActual,
    marginPercentEstimate,
    marginPercentActual,
    marginEstimateLoaded,
    marginPercentEstimateLoaded,
    marginTargetPercent: budget.marginTargetPercent,
    meetsTarget,
    meetsTargetLoaded,
    isUnloaded: !burden.burdenEnabled,
  };
}

export function formatMarginPercent(percent: number | null): string {
  if (percent == null) return "";
  return `${percent.toFixed(1)}%`;
}

// ── Field Help ──

/**
 * What each money field on the Budget tab does to a number somebody sees.
 *
 * The copy lives beside the formulas above on purpose: every line here is
 * derived from a function in this file, so a change to the math and a change
 * to the explanation are one edit apart. `budgetSummary` supplies the
 * insurance, contingency, and production-fee bases; `marginCalc` supplies the
 * contracted-base and agency-fee chain; `lineMarkupTotal` and
 * `lineGrandTotal` supply the per-line markup columns.
 */
export const BUDGET_FIELD_KEYS = [
  "insurancePercent",
  "contingencyPercent",
  "productionFeePercent",
  "contractedBase",
  "agencyFeePercent",
  "marginTargetPercent",
  "aicpCategory",
  "lineMarkupPercent",
  "lineMarkupDollars",
] as const;

export type BudgetFieldKey = (typeof BUDGET_FIELD_KEYS)[number];

export const BUDGET_FIELD_LABELS: Record<BudgetFieldKey, string> = {
  insurancePercent: "Insurance percent",
  contingencyPercent: "Contingency percent",
  productionFeePercent: "Production fee percent",
  contractedBase: "Contracted base in dollars",
  agencyFeePercent: "Agency fee percent",
  marginTargetPercent: "Margin target percent",
  aicpCategory: "AICP category",
  lineMarkupPercent: "Line markup percent",
  lineMarkupDollars: "Line markup dollars",
};

export const BUDGET_FIELD_HELP: Record<BudgetFieldKey, string> = {
  insurancePercent:
    "Charged on the subtotal, meaning Above-the-Line plus Below-the-Line, and added straight to the Grand Total a client sees. It is not charged on contingency or production fee.",
  contingencyPercent:
    "Your cushion for overages, charged on the same subtotal as insurance and production fee and added to the Grand Total a client sees. Nothing else holds money back, so a zero here means every overrun comes out of margin.",
  productionFeePercent:
    "Your fee, charged on the subtotal and added to the Grand Total a client sees. It is charged on Above-the-Line plus Below-the-Line only, not on insurance or contingency, so the three percentages never stack on each other.",
  contractedBase:
    "The price on the signed contract, not what the job costs you. Margin, internal budget, and every profitability figure on this project start here: this amount, plus approved change orders, minus agency fee, minus cost. Left at zero, margin stays blank.",
  agencyFeePercent:
    "The slice of the client price the agency keeps. It comes off the current client price to produce the Internal Budget every department is then measured against, so an overstated fee makes the job look tighter than it is.",
  marginTargetPercent:
    "The margin you expect to clear on this job. It changes no total: it decides whether the margin figure reads green or amber, and a target of zero turns that signal off entirely.",
  aicpCategory:
    "AICP is the American Association of Independent Commercial Producers bid form, and these lettered categories are the sections a client budget prints. Category C, Cast and Talent, rolls up as Above-the-Line; A, B, D through I roll up as Below-the-Line. Filing a line under the wrong letter moves money between those two subtotals on the document the client reads.",
  lineMarkupPercent:
    "Added on top of this line's Estimated column, which is rate times quantity times days plus overtime. It flows into the line Grand Total, the category subtotal, and the Grand Total a client sees.",
  lineMarkupDollars:
    "The dollar result of Mkup %, and editable in its own right. Type a dollar amount and it back-solves the percent against the line's Estimated column and saves that percent. With no rate, quantity, or days entered there is nothing to divide by, so it saves zero.",
};

// ── Formatting ──

export function formatCurrency(amount: number): string {
  // Defense in depth: never render "$NaN". If an upstream calc produced NaN or
  // Infinity (e.g. from a poisoned line item), show a safe placeholder.
  if (!Number.isFinite(amount)) return "$0";
  return `$${Math.abs(amount).toLocaleString()}`;
}

export function formatVariance(amount: number | null): { text: string; color: string } {
  if (amount === null) return { text: "", color: "text-muted" };
  if (amount > 0) return { text: `+${formatCurrency(amount)}`, color: "text-green-400" };
  if (amount < 0) return { text: `-${formatCurrency(-amount)}`, color: "text-red-400" };
  return { text: "$0", color: "text-muted" };
}

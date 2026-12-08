import { burdenAmount, NULL_BURDEN, type BurdenProfileShape } from "./burden";
import { deriveBudgetTier, recommendedCadence, type BudgetTier } from "./budget-tier";
import { lineGrandTotalCents } from "./budget-utils";
import { hasConfiguredTargetMargin } from "./finance-trust";
import { prisma } from "./prisma";
import { offLedgerSpend, outstandingCommitted } from "./off-ledger-spend";

export interface EFCLineItem {
  lineItemId: string;
  department: string;
  label: string;
  estimate: number;
  committed: number;
  actual: number;
  forecast: number;
  variance: number;
}

export interface EFCDepartmentTotals {
  estimate: number;
  committed: number;
  actual: number;
  forecast: number;
  variance: number;
}

export interface HotCostAlert {
  kind: string;
  severity: "info" | "warning" | "critical";
  message: string;
}

export interface EFCMargin {
  hasClientPrice: boolean;
  contractedBase: number;
  approvedChanges: number;
  pendingChanges: number;
  clientPrice: number;
  agencyFee: number;
  internalBudget: number;
  marginForecast: number;
  marginPercentForecast: number;
  burdenAmount: number;
  forecastLoaded: number;
  marginForecastLoaded: number;
  marginPercentForecastLoaded: number;
  marginTargetPercent: number | null;
  meetsTarget: boolean | null;
  meetsTargetLoaded: boolean | null;
  isUnloaded: boolean;
}

export interface EFCResult {
  projectId: string;
  computedAt: string;
  estimate: number;
  committed: number;
  actual: number;
  forecast: number;
  variance: number;
  varianceByDepartment: Record<string, EFCDepartmentTotals>;
  lineItems: EFCLineItem[];
  tier: BudgetTier;
  cadence: string;
  hotCostAlerts: HotCostAlert[];
  margin: EFCMargin;
}

export const MINOR_OVERAGE_THRESHOLD_DOLLARS = 5_000;
export const MINOR_OVERAGE_THRESHOLD_RATIO = 0.05;
const MATERIAL_VARIANCE_DOLLARS = 10_000;
const FORECAST_OVER_ESTIMATE_RATIO = 0.05;
const DEPARTMENT_VARIANCE_RATIO = 0.1;

/**
 * Canonical donor EFC calculation over the twin's cents-native money ledger.
 * The returned wire shape remains dollars because the cloned finance UI reads
 * the donor contract; conversion happens exactly once here.
 */
export async function computeEFC(projectId: string): Promise<EFCResult> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null },
    select: {
      id: true,
      tenantId: true,
      budgetLowCents: true,
      budgetHighCents: true,
    },
  });
  if (!project) throw new Error(`Project ${projectId} not found`);

  const [budget, changeOrders, burdenRow, ledgerCommittedEntries, ledgerPaidEntries] =
    await Promise.all([
      prisma.projectBudget.findFirst({
        where: { projectId },
        include: { lineItems: true },
      }),
      prisma.changeOrder.findMany({
        where: { projectId },
        select: { status: true, clientPriceDeltaCents: true },
      }),
      prisma.burdenProfile.findFirst({
        where: { tenantId: project.tenantId },
        select: {
          enabled: true,
          payrollFringeBps: true,
          workersCompBps: true,
          healthWelfareBps: true,
        },
      }),
      prisma.commitmentLedgerEntry.findMany({
        where: { projectId, lifecycleStage: "committed", voidedAt: null },
        select: { department: true, amountCents: true, sourceType: true, sourceId: true },
      }),
      prisma.commitmentLedgerEntry.findMany({
        where: { projectId, lifecycleStage: "paid", voidedAt: null },
        select: { department: true, amountCents: true },
      }),
    ]);
  // Receipts, coded card charges and purchase hot costs are spend too
  // (lib/off-ledger-spend.ts), each once.
  const offLedger = await offLedgerSpend(projectId);
  const committedEntries = outstandingCommitted(ledgerCommittedEntries, offLedger);
  const paidEntries = [...ledgerPaidEntries, ...offLedger.actual];

  const burdenProfile: BurdenProfileShape = burdenRow
    ? {
        enabled: burdenRow.enabled,
        payrollFringePercent: burdenRow.payrollFringeBps / 100,
        workersCompPercent: burdenRow.workersCompBps / 100,
        healthWelfarePercent: burdenRow.healthWelfareBps / 100,
      }
    : NULL_BURDEN;

  const lineItems: EFCLineItem[] = (budget?.lineItems ?? []).map((line) => {
    const estimate = lineGrandTotalCents(line) / 100;
    return {
      lineItemId: line.id,
      department: line.category,
      label: line.description,
      estimate,
      committed: 0,
      actual: 0,
      forecast: estimate,
      variance: 0,
    };
  });

  const byDepartment: Record<string, EFCDepartmentTotals> = {};
  for (const line of lineItems) {
    byDepartment[line.department] ??= emptyDepartment();
    byDepartment[line.department].estimate += line.estimate;
  }
  for (const entry of committedEntries) {
    const department = entry.department ?? "unknown";
    byDepartment[department] ??= emptyDepartment();
    byDepartment[department].committed += entry.amountCents / 100;
  }
  for (const entry of paidEntries) {
    const department = entry.department ?? "unknown";
    byDepartment[department] ??= emptyDepartment();
    byDepartment[department].actual += entry.amountCents / 100;
  }
  for (const totals of Object.values(byDepartment)) {
    totals.forecast = Math.max(
      totals.estimate,
      totals.actual + totals.committed,
    );
    totals.variance = totals.forecast - totals.estimate;
  }

  const estimate = lineItems.reduce((sum, line) => sum + line.estimate, 0);
  const committed = committedEntries.reduce(
    (sum, entry) => sum + entry.amountCents / 100,
    0,
  );
  const actual = paidEntries.reduce(
    (sum, entry) => sum + entry.amountCents / 100,
    0,
  );
  const forecast = Math.max(estimate, actual + committed);
  const variance = forecast - estimate;
  const tier = deriveBudgetTier({
    budgetLow:
      project.budgetLowCents == null ? null : project.budgetLowCents / 100,
    budgetHigh:
      project.budgetHighCents == null ? null : project.budgetHighCents / 100,
  });

  let totalBurden = 0;
  for (const [department, totals] of Object.entries(byDepartment)) {
    totalBurden += burdenAmount(totals.forecast, burdenProfile, department);
  }

  return {
    projectId,
    computedAt: new Date().toISOString(),
    estimate,
    committed,
    actual,
    forecast,
    variance,
    varianceByDepartment: byDepartment,
    lineItems,
    tier,
    cadence: recommendedCadence(tier),
    hotCostAlerts: buildHotCostAlerts({
      variance,
      estimate,
      byDepartment,
    }),
    margin: computeEFCMargin({
      contractedBaseCents: budget?.contractedBaseCents ?? null,
      agencyFeeBps: budget?.agencyFeeBps ?? null,
      agencyFeeCents: budget?.agencyFeeCents ?? null,
      internalBudgetCents: budget?.internalBudgetCents ?? null,
      marginTargetBps: budget?.marginTargetBps ?? null,
      changeOrders,
      forecast,
      burdenAmount: totalBurden,
      burdenEnabled: burdenProfile.enabled,
    }),
  };
}

function emptyDepartment(): EFCDepartmentTotals {
  return { estimate: 0, committed: 0, actual: 0, forecast: 0, variance: 0 };
}

function computeEFCMargin(input: {
  contractedBaseCents: number | null;
  agencyFeeBps: number | null;
  agencyFeeCents: number | null;
  internalBudgetCents: number | null;
  marginTargetBps: number | null;
  changeOrders: { status: string; clientPriceDeltaCents: number | null }[];
  forecast: number;
  burdenAmount: number;
  burdenEnabled: boolean;
}): EFCMargin {
  const hasClientPrice =
    input.contractedBaseCents != null && input.contractedBaseCents > 0;
  const contractedBase = (input.contractedBaseCents ?? 0) / 100;
  let approvedChanges = 0;
  let pendingChanges = 0;
  for (const order of input.changeOrders) {
    const delta = (order.clientPriceDeltaCents ?? 0) / 100;
    if (order.status === "approved") approvedChanges += delta;
    if (order.status === "submitted") pendingChanges += delta;
  }
  const clientPrice = contractedBase + approvedChanges;
  const agencyFeePercent =
    input.agencyFeeBps == null ? null : input.agencyFeeBps / 100;
  const agencyFee =
    input.agencyFeeCents != null
      ? input.agencyFeeCents / 100
      : agencyFeePercent != null && hasClientPrice
        ? Math.round(clientPrice * (agencyFeePercent / 100))
        : 0;
  const internalBudget =
    input.internalBudgetCents != null
      ? input.internalBudgetCents / 100
      : Math.max(clientPrice - agencyFee, 0);
  const marginForecast = internalBudget - input.forecast;
  const marginPercentForecast =
    internalBudget > 0 ? (marginForecast / internalBudget) * 100 : 0;
  const marginTargetPercent =
    input.marginTargetBps == null ? null : input.marginTargetBps / 100;
  const meetsTarget =
    hasConfiguredTargetMargin(marginTargetPercent) && hasClientPrice
      ? marginPercentForecast >= marginTargetPercent
      : null;
  const forecastLoaded = input.forecast + input.burdenAmount;
  const marginForecastLoaded = internalBudget - forecastLoaded;
  const marginPercentForecastLoaded =
    internalBudget > 0 ? (marginForecastLoaded / internalBudget) * 100 : 0;
  const meetsTargetLoaded =
    hasConfiguredTargetMargin(marginTargetPercent) && hasClientPrice
      ? marginPercentForecastLoaded >= marginTargetPercent
      : null;

  return {
    hasClientPrice,
    contractedBase,
    approvedChanges,
    pendingChanges,
    clientPrice,
    agencyFee,
    internalBudget,
    marginForecast,
    marginPercentForecast,
    burdenAmount: input.burdenAmount,
    forecastLoaded,
    marginForecastLoaded,
    marginPercentForecastLoaded,
    marginTargetPercent,
    meetsTarget,
    meetsTargetLoaded,
    isUnloaded: !input.burdenEnabled,
  };
}

function buildHotCostAlerts(input: {
  variance: number;
  estimate: number;
  byDepartment: Record<string, EFCDepartmentTotals>;
}): HotCostAlert[] {
  const alerts: HotCostAlert[] = [];
  if (
    input.estimate > 0 &&
    input.variance / input.estimate > FORECAST_OVER_ESTIMATE_RATIO
  ) {
    alerts.push({
      kind: "forecast_exceeds_estimate",
      severity: "warning",
      message: `Forecast exceeds estimate by ${Math.round((input.variance / input.estimate) * 100)} percent`,
    });
  }
  if (input.variance > MATERIAL_VARIANCE_DOLLARS) {
    alerts.push({
      kind: "material_variance",
      severity: "critical",
      message: `Material variance of $${input.variance.toLocaleString()} above estimate`,
    });
  }
  for (const [department, totals] of Object.entries(input.byDepartment)) {
    if (
      totals.estimate > 0 &&
      totals.variance / totals.estimate > DEPARTMENT_VARIANCE_RATIO
    ) {
      alerts.push({
        kind: "department_variance",
        severity: "warning",
        message: `${department}: forecast exceeds estimate by ${Math.round((totals.variance / totals.estimate) * 100)} percent`,
      });
    }
  }
  if (alerts.length === 0) {
    alerts.push({
      kind: "nominal",
      severity: "info",
      message: "No variance alerts",
    });
  }
  return alerts;
}

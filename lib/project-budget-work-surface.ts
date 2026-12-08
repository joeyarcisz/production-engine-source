import { budgetSummary } from "@/lib/budget-utils";
import type { ProjectBudgetDetail } from "@/lib/production-types";

export interface BudgetWorkSurface {
  structuredTotal: number | null;
  lineItemCount: number;
}

export function buildBudgetWorkSurface(
  budget: ProjectBudgetDetail | null | undefined,
): BudgetWorkSurface {
  if (!budget) {
    return {
      structuredTotal: null,
      lineItemCount: 0,
    };
  }

  const summary = budgetSummary(budget, budget.burdenProfile);
  const structuredTotal =
    budget.lineItems.length > 0 || summary.loadedGrandTotal > 0
      ? summary.loadedGrandTotal
      : null;

  return {
    structuredTotal,
    lineItemCount: budget.lineItems.length,
  };
}

/**
 * The rows each /pricing plan card states. Pure, so the card and its test read
 * the same values the product enforces: limits from PLAN_CATALOG, features
 * from the minimum tiers in plan-feature-tiers.ts.
 */
import { formatStorage, type PlanDefinition } from "./catalog";
import { formatSeatLimit } from "./founding-terms";
import { tierIncludes } from "./plan-feature-tiers";

export interface PlanCardRow {
  label: string;
  value: string;
}

function yesNo(included: boolean): string {
  return included ? "Yes" : "No";
}

export function planCardRows(plan: PlanDefinition): PlanCardRow[] {
  return [
    { label: "Team seats", value: formatSeatLimit(plan.includedSeats) },
    { label: "Live jobs", value: plan.activeProjectLimit == null ? "Unlimited" : String(plan.activeProjectLimit) },
    { label: "File storage", value: formatStorage(plan.storageBytes) },
    { label: "AI credits a month", value: String(plan.includedCredits) },
    // The bank feed shares QuickBooks' minimum tier; a test holds them together.
    { label: "QuickBooks and bank feed", value: yesNo(tierIncludes(plan.key, "quickbooks")) },
    { label: "Claude connector and API", value: yesNo(tierIncludes(plan.key, "connector")) },
    { label: "Clients and crew", value: "Unlimited" },
  ];
}

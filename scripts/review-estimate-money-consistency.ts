/**
 * Deterministic review for client-facing estimate money values.
 *
 * Run:
 *   npx tsx scripts/review-estimate-money-consistency.ts
 */
import {
  assertEstimateMoneyConsistency,
  normalizeEstimateMoney,
  validateEstimateMoneyConsistency,
  type EstimateMoneyInput,
} from "../lib/estimate-money";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function issueCodes(estimate: EstimateMoneyInput): string[] {
  return validateEstimateMoneyConsistency(estimate).issues.map(
    (issue) => issue.code,
  );
}

const validEstimate: EstimateMoneyInput = {
  lineItems: [
    {
      name: "DP / Camera Operator",
      category: "CREW",
      department: "Camera",
      rateType: "DAY",
      unitRate: 1500,
      quantity: 1,
      days: 1,
      lineTotal: 1500,
      notes: "Computed camera labor is $1,500.",
    },
    {
      name: "Production Fee",
      category: "PRODUCTION_FEE",
      department: "Production",
      rateType: "PERCENT_OF_BTL",
      unitRate: 20,
      quantity: 1,
      days: 1,
      lineTotal: 300,
      notes: null,
    },
  ],
  warnings: ["Computed estimate total is $1,800 before client revisions."],
  assumptions: ["Camera labor is held at the computed $1,500 line item."],
};

const badProseEstimate: EstimateMoneyInput = {
  ...validEstimate,
  warnings: [
    "The reduced-scope path is about $1,200, but the displayed estimate still totals $1,800.",
  ],
};

const traceableReconciliationBudgetEstimate: EstimateMoneyInput = {
  lineItems: [
    {
      name: "Production Package",
      category: "CREW",
      department: "Production",
      rateType: "FLAT",
      unitRate: 25000,
      quantity: 1,
      days: 1,
      lineTotal: 25000,
      notes: null,
    },
  ],
  warnings: [
    "The stated $25,000 budget is not enough for the full production scope.",
  ],
  assumptions: [],
};

const untraceableReconciliationBudgetEstimate: EstimateMoneyInput = {
  lineItems: [
    {
      name: "DP / Camera Operator",
      category: "CREW",
      department: "Camera",
      rateType: "DAY",
      unitRate: 1500,
      quantity: 1,
      days: 1,
      lineTotal: 1500,
      notes: null,
    },
  ],
  warnings: [
    "Right lands at $1,500 against your stated $6,000 budget.",
  ],
  assumptions: [],
};

const untraceablePathNoteEstimate: EstimateMoneyInput = {
  lineItems: [
    {
      name: "DP / Camera Operator",
      category: "CREW",
      department: "Camera",
      rateType: "DAY",
      unitRate: 1500,
      quantity: 1,
      days: 1,
      lineTotal: 1500,
      notes: "Typical market labor is $9,999 for this role.",
    },
  ],
  warnings: [],
  assumptions: [],
};

const badLineTotalEstimate: EstimateMoneyInput = {
  ...validEstimate,
  lineItems: [
    {
      name: "DP / Camera Operator",
      category: "CREW",
      department: "Camera",
      rateType: "DAY",
      unitRate: 1500,
      quantity: 1,
      days: 1,
      lineTotal: 1250,
      notes: null,
    },
  ],
  warnings: [],
  assumptions: [],
};

const badRangeEstimate: EstimateMoneyInput = {
  ...validEstimate,
  warnings: [
    "Half-day HMU artist (~$400-$600) should be added if interview talent appears on camera.",
    "Confirm minimum liability limits (typically $1M-$2M GL) before shoot dates are held.",
  ],
};

const validCodes = issueCodes(validEstimate);
assert(
  validCodes.length === 0,
  `Expected valid estimate to have no issues; got ${validCodes.join(", ")}`,
);

const badProseCodes = issueCodes(badProseEstimate);
assert(
  badProseCodes.includes("untraceable_prose_money"),
  "Expected untraceable prose dollar amount to fail.",
);

const badLineCodes = issueCodes(badLineTotalEstimate);
assert(
  badLineCodes.includes("line_total_mismatch"),
  "Expected mismatched line total to fail.",
);

const traceableBudgetCodes = issueCodes(traceableReconciliationBudgetEstimate);
assert(
  !traceableBudgetCodes.includes("untraceable_prose_money"),
  "Expected a traceable reconciliation-surface budget amount to pass.",
);

const untraceableBudgetCodes = issueCodes(
  untraceableReconciliationBudgetEstimate,
);
assert(
  untraceableBudgetCodes.length === 0,
  "Expected an untraceable budget amount in reconciliation prose to pass.",
);

const untraceablePathNoteCodes = issueCodes(untraceablePathNoteEstimate);
assert(
  untraceablePathNoteCodes.includes("untraceable_prose_money"),
  "Expected an untraceable line-note dollar amount to fail.",
);

const normalized = normalizeEstimateMoney(badProseEstimate);
assertEstimateMoneyConsistency(normalized);
const normalizedWarning = normalized.warnings?.[0];
assert(
  normalizedWarning ===
    "The reduced-scope path is about the amount shown, but the displayed estimate still totals $1,800.",
  `Unexpected normalized warning: ${normalizedWarning}`,
);

const normalizedRange = normalizeEstimateMoney(badRangeEstimate);
assertEstimateMoneyConsistency(normalizedRange);
assert(
  normalizedRange.warnings?.[0] ===
    "Half-day HMU artist (~the range shown) should be added if interview talent appears on camera.",
  `Unexpected normalized range warning: ${normalizedRange.warnings?.[0]}`,
);
assert(
  normalizedRange.warnings?.[1] ===
    "Confirm minimum liability limits (typically the required coverage level) before shoot dates are held.",
  `Unexpected normalized coverage warning: ${normalizedRange.warnings?.[1]}`,
);

const normalizedTraceableBudget = normalizeEstimateMoney(
  traceableReconciliationBudgetEstimate,
);
assertEstimateMoneyConsistency(normalizedTraceableBudget);
assert(
  normalizedTraceableBudget.warnings?.[0] ===
    "The stated $25,000 budget is not enough for the full production scope.",
  `Unexpected normalized traceable budget warning: ${normalizedTraceableBudget.warnings?.[0]}`,
);

const normalizedUntraceableBudget = normalizeEstimateMoney(
  untraceableReconciliationBudgetEstimate,
);
assertEstimateMoneyConsistency(normalizedUntraceableBudget);
assert(
  normalizedUntraceableBudget.warnings?.[0] ===
    "Right lands at $1,500 against your stated $6,000 budget.",
  `Unexpected normalized untraceable budget warning: ${normalizedUntraceableBudget.warnings?.[0]}`,
);

const normalizedPathNote = normalizeEstimateMoney(untraceablePathNoteEstimate);
assert(
  normalizedPathNote.lineItems[0].notes ===
    "Typical market labor is the amount shown for this role.",
  `Unexpected normalized line note: ${normalizedPathNote.lineItems[0].notes}`,
);

console.log("# Estimate Money Consistency Review");
console.log("");
console.log("- Valid computed prose: pass");
console.log("- Untraceable prose dollar detection: pass");
console.log("- Reconciliation-surface budget dollars preserved: pass");
console.log("- Path-surface untraceable dollar detection: pass");
console.log("- Line-total mismatch detection: pass");
console.log("- Client-facing prose normalization: pass");
console.log("- Client-facing prose range normalization: pass");

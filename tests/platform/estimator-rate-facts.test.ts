import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ESTIMATOR_SYSTEM_PROMPT } from "../../lib/estimator-prompt";

/**
 * Drift guard for the real-world rate facts baked into the estimator prompt.
 *
 * These are tax, union, per-diem, and incentive figures that go straight into a
 * client-facing quote. They go stale on a published schedule, so each one is
 * pinned here with its source and effective date. When a rate changes, update
 * BOTH the prompt text and the expectation below, and update the effective date
 * in the comment so the next updater knows what they are looking at.
 */
const RATE_FACTS: { fact: string; expected: string; source: string }[] = [
  {
    fact: "GSA M&IE (Dallas)",
    // GSA per-diem M&IE tier for Dallas, FY2026.
    expected: "| GSA M&IE (Dallas) | $80/day (FY2026) |",
    source: "GSA FY2026 per diem",
  },
  {
    fact: "IRS mileage rate",
    // IRS business standard mileage rate, raised to 76 cents effective 2026-07-01
    // (72.5 cents for Jan-Jun 2026).
    expected:
      "| IRS mileage rate | $0.76/mile (effective Jul 1, 2026; $0.725 Jan-Jun 2026) |",
    source: "IRS business standard mileage rate, effective 2026-07-01",
  },
  {
    fact: "PER_MILE unitRate instruction",
    // Must stay numerically consistent with the IRS mileage rate above.
    expected: "IRS mileage $0.76/mile = unitRate: 76",
    source: "IRS business standard mileage rate, effective 2026-07-01",
  },
  {
    fact: "Georgia film incentive",
    // Commercials get the 20% base credit only; they are excluded from the
    // additional 10% Georgia Entertainment Promotion uplift (georgia.org).
    expected: "| Georgia | Tax Credit | 20% |",
    source: "georgia.org, commercials excluded from the 10% GEP uplift",
  },
  {
    fact: "SAG-AFTRA off-camera principal (talent table)",
    // 2025-2028 Commercials Contract, Year 2 rates effective 2026-04-01.
    expected:
      "| VO talent (SAG session minimum) | $643.00 | Off-camera principal (Year 2 rate, eff. Apr 1, 2026) |",
    source: "SAG-AFTRA 2025-2028 Commercials Contract Year 2, eff. 2026-04-01",
  },
  {
    fact: "SAG-AFTRA off-camera principal (SAG rate table)",
    // Same fact as above, stated a second time in the SAG rate table.
    expected: "| Off-Camera Principal (VO on shoot) | $643.00 |",
    source: "SAG-AFTRA 2025-2028 Commercials Contract Year 2, eff. 2026-04-01",
  },
  {
    fact: "SAG-AFTRA on-camera principal session",
    expected: "| On-Camera Principal session (8-hr) | $855.20 |",
    source: "SAG-AFTRA 2025-2028 Commercials Contract Year 2, eff. 2026-04-01",
  },
  {
    fact: "SAG-AFTRA on-camera group (3-5)",
    expected: "| On-Camera Group (3-5) | $626.10 |",
    source: "SAG-AFTRA 2025-2028 Commercials Contract Year 2, eff. 2026-04-01",
  },
  {
    fact: "SAG-AFTRA holding fee",
    expected: "| Holding fee | $855.20 per 13-week cycle |",
    source: "SAG-AFTRA 2025-2028 Commercials Contract Year 2, eff. 2026-04-01",
  },
];

/** Values that were live once and must never come back. */
const STALE_VALUES = [
  "$69/day",
  "$0.73/mile",
  "unitRate: 73",
  "$588.90",
  "$783.10",
  "$602.00",
  "$146.84",
  "$195.78",
  "$1,076.78",
  "| Georgia | Tax Credit | 30% |",
];

for (const { fact, expected, source } of RATE_FACTS) {
  test(`estimator prompt pins ${fact} (${source})`, () => {
    assert.ok(
      ESTIMATOR_SYSTEM_PROMPT.includes(expected),
      `Expected the estimator prompt to contain exactly:\n  ${expected}\nSource: ${source}. If the real-world rate changed, update the prompt and this expectation together.`,
    );
  });
}

test("estimator prompt carries no superseded rate values", () => {
  for (const stale of STALE_VALUES) {
    assert.ok(
      !ESTIMATOR_SYSTEM_PROMPT.includes(stale),
      `The estimator prompt still contains the superseded value ${stale}.`,
    );
  }
});

test("line item schema description matches the current IRS mileage rate", () => {
  const source = readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "../../lib/line-item.ts"),
    "utf8",
  );
  assert.ok(
    source.includes("$0.76/mile → unitRate: 76"),
    "The PER_MILE example in the line item schema must match the IRS mileage rate in the estimator prompt.",
  );
  assert.ok(
    !source.includes("$0.73/mile"),
    "lib/line-item.ts still carries the superseded $0.73/mile IRS rate.",
  );
});

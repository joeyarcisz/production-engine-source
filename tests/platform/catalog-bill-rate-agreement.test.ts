import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { computeBillRate as serverBillRate } from "../../lib/estimate-utils";
import { computeBillRate as previewBillRate } from "../../lib/estimate-line-math";
import type { RateType } from "@prisma/client";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

const CATALOG_MANAGER = "app/app/estimates/catalog/CatalogManager.tsx";

/**
 * The rate catalog shows a producer a bill rate BEFORE the item is saved, and
 * the POST/PUT routes then compute the `billRateCents` they store. Those were
 * two functions implementing one rule, and they disagreed: the preview rounded
 * the $50 bucket UP and had no zero-markup case, so a $1,000 base at 1% markup
 * previewed at $1,050 and saved at $1,000, and a $30 base at 0% markup
 * previewed at $50 and saved at $30. The producer was quoted numbers the
 * workspace never held.
 *
 * The server rule won, on three counts: it is what every saved
 * `billRateCents` was written with, it is what the catalog screen already
 * promises in `CATALOG_FIELD_HELP.markupPercent`, and rounding to nearest is
 * what keeps a small markup from being inflated into a large one. Nothing
 * persisted changed; the preview was corrected to state it.
 *
 * These tests pin both the shared rule and the single-copy arrangement,
 * because agreement enforced only by two functions being written the same way
 * lasts exactly until the next edit.
 */

type Case = {
  what: string;
  baseRate: number;
  markupPercent: number;
  isOwnerLabor: boolean;
  rateType: RateType;
  expected: number;
};

const CASES: Case[] = [
  // The two divergences that started this. Both now answer with the server's.
  {
    what: "$1,000 at 1% markup rounds DOWN to the nearest bucket",
    baseRate: 1000,
    markupPercent: 1,
    isOwnerLabor: false,
    rateType: "DAY",
    expected: 1000, // raw $1,010. The old preview said $1,050.
  },
  {
    what: "$30 with no markup bills at $30, not at the $50 floor",
    baseRate: 30,
    markupPercent: 0,
    isOwnerLabor: false,
    rateType: "DAY",
    expected: 30, // The old preview said $50.
  },

  // The $50 bucket, either side of the halfway point.
  {
    what: "raw $1,024 is below the halfway mark and lands on $1,000",
    baseRate: 1000,
    markupPercent: 2.4,
    isOwnerLabor: false,
    rateType: "DAY",
    expected: 1000,
  },
  {
    what: "raw $1,025 is the halfway mark and lands on $1,050",
    baseRate: 1000,
    markupPercent: 2.5,
    isOwnerLabor: false,
    rateType: "DAY",
    expected: 1050,
  },
  {
    what: "raw $1,026 is past the halfway mark and lands on $1,050",
    baseRate: 1000,
    markupPercent: 2.6,
    isOwnerLabor: false,
    rateType: "DAY",
    expected: 1050,
  },
  {
    what: "a marked-up rate never lands below the $50 floor",
    baseRate: 10,
    markupPercent: 20,
    isOwnerLabor: false,
    rateType: "DAY",
    expected: 50, // raw $12 rounds to $0, so the floor carries it.
  },
  {
    what: "a large markup rounds to the nearest bucket like any other",
    baseRate: 750,
    markupPercent: 35,
    isOwnerLabor: false,
    rateType: "DAY",
    expected: 1000, // raw $1,012.50
  },

  // Owner labor: the producer's own time is never marked up.
  {
    what: "owner labor ignores markup and skips the bucket",
    baseRate: 1200,
    markupPercent: 25,
    isOwnerLabor: true,
    rateType: "DAY",
    expected: 1200,
  },
  {
    what: "owner labor keeps a rate that is not a multiple of $50",
    baseRate: 1234.56,
    markupPercent: 25,
    isOwnerLabor: true,
    rateType: "FLAT",
    expected: 1234.56,
  },

  // PER_MILE holds cents per mile, so a $50 bucket would be a $50/mi bump.
  {
    what: "per-mile rounds up to the next whole cent, not to $50",
    baseRate: 72,
    markupPercent: 10,
    isOwnerLabor: false,
    rateType: "PER_MILE",
    expected: 80, // raw 79.2 cents/mi
  },
  {
    what: "per-mile with no markup is left exactly alone",
    baseRate: 67,
    markupPercent: 0,
    isOwnerLabor: false,
    rateType: "PER_MILE",
    expected: 67,
  },
  {
    what: "per-mile owner labor is left exactly alone",
    baseRate: 58.5,
    markupPercent: 15,
    isOwnerLabor: true,
    rateType: "PER_MILE",
    expected: 58.5,
  },

  // Percent rate types carry a whole percent in the rate field, not money.
  {
    what: "percent of total is a percent and is never marked up or bucketed",
    baseRate: 20,
    markupPercent: 30,
    isOwnerLabor: false,
    rateType: "PERCENT_OF_TOTAL",
    expected: 20,
  },
  {
    what: "percent of BTL is a percent",
    baseRate: 25,
    markupPercent: 30,
    isOwnerLabor: false,
    rateType: "PERCENT_OF_BTL",
    expected: 25,
  },
  {
    what: "percent of payroll is a percent",
    baseRate: 22,
    markupPercent: 0,
    isOwnerLabor: false,
    rateType: "PERCENT_OF_PAYROLL",
    expected: 22,
  },
  {
    what: "percent of line is a percent",
    baseRate: 10,
    markupPercent: 50,
    isOwnerLabor: true,
    rateType: "PERCENT_OF_LINE",
    expected: 10,
  },

  // The remaining money rate types all share the $50 bucket.
  {
    what: "hourly takes the $50 bucket",
    baseRate: 85,
    markupPercent: 20,
    isOwnerLabor: false,
    rateType: "HOUR",
    expected: 100, // raw $102
  },
  {
    what: "flat takes the $50 bucket",
    baseRate: 2400,
    markupPercent: 15,
    isOwnerLabor: false,
    rateType: "FLAT",
    expected: 2750, // raw $2,760
  },
  {
    what: "weekly takes the $50 bucket",
    baseRate: 4000,
    markupPercent: 12,
    isOwnerLabor: false,
    rateType: "WEEKLY",
    expected: 4500, // raw $4,480
  },
  {
    what: "per person takes the $50 bucket",
    baseRate: 300,
    markupPercent: 10,
    isOwnerLabor: false,
    rateType: "PER_PERSON",
    expected: 350, // raw $330
  },
  {
    what: "per occurrence takes the $50 bucket",
    baseRate: 175,
    markupPercent: 20,
    isOwnerLabor: false,
    rateType: "PER_OCCURRENCE",
    expected: 200, // raw $210
  },
];

test("the catalog preview and the write path answer identically", () => {
  for (const c of CASES) {
    const preview = previewBillRate(
      c.baseRate,
      c.markupPercent,
      c.isOwnerLabor,
      c.rateType,
    );
    const saved = serverBillRate(
      c.baseRate,
      c.markupPercent,
      c.isOwnerLabor,
      c.rateType,
    );
    assert.equal(
      preview,
      saved,
      `${c.what}: preview showed ${preview}, save would store ${saved}`,
    );
    assert.equal(preview, c.expected, c.what);
  }
});

test("the rule itself is pinned, so it cannot be edited by accident", () => {
  // Every `billRateCents` in the database was written with these answers, and
  // the catalog help text states them to the producer. Changing one is a
  // data-affecting decision, not a refactor: it has to break this test first.
  for (const c of CASES) {
    assert.equal(
      serverBillRate(c.baseRate, c.markupPercent, c.isOwnerLabor, c.rateType),
      c.expected,
      c.what,
    );
  }
});

test("there is one function, not two that happen to agree today", () => {
  // A table of matching answers only proves the copies agreed at the moment
  // it was written. This is what makes them incapable of drifting.
  assert.equal(
    serverBillRate,
    previewBillRate,
    "lib/estimate-utils must re-export computeBillRate from lib/estimate-line-math, not re-implement it",
  );
});

test("the catalog screen holds no private copy of the bill-rate rule", () => {
  const source = read(CATALOG_MANAGER);

  assert.match(
    source,
    /import \{[^}]*\bcomputeBillRate\b[^}]*\} from "@\/lib\/estimate-line-math"/,
    `${CATALOG_MANAGER} must import the shared bill-rate function`,
  );
  assert.doesNotMatch(
    source,
    /function\s+\w*[Bb]illRate\s*\(/,
    `${CATALOG_MANAGER} must not define its own bill-rate function`,
  );
  // The $50 bucket appearing in the component at all means the rule is being
  // re-derived somewhere on screen instead of being asked for.
  assert.doesNotMatch(
    source,
    /\/\s*50\s*\)\s*\*\s*50/,
    `${CATALOG_MANAGER} must not re-derive the $50 bucket`,
  );
});

test("the shared module stays importable by a client component", () => {
  // computeBillRate is only usable by the preview for as long as its module
  // pulls in nothing server-side. An import added here is what pushed someone
  // into writing the second copy in the first place.
  const source = read("lib/estimate-line-math.ts");
  assert.doesNotMatch(
    source,
    /^\s*import\s/m,
    "lib/estimate-line-math.ts must stay dependency-free",
  );
});

test("both catalog write routes compute the stored rate with it", () => {
  for (const route of [
    "app/api/estimates/catalog/route.ts",
    "app/api/estimates/catalog/[id]/route.ts",
  ]) {
    const source = read(route);
    assert.match(
      source,
      /computeBillRate\(/,
      `${route} must derive billRateCents from the shared function`,
    );
  }
});

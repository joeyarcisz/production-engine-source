import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  formatMarketRateRange,
  normalizeMarketBenchmarkText,
  validateMarketBenchmarkMetadata,
  validateMarketBenchmarkRanges,
} from "../../lib/catalog-market-benchmarks";
import {
  RightsTermsSchema,
  readRightsTerms,
  summarizeRightsTerms,
  TERRITORIES,
} from "../../lib/deal-memo-rights";

// ─────────────────────────────────────────────────────────────
// Market benchmarks
// ─────────────────────────────────────────────────────────────

test("a band must be both ends or neither", () => {
  assert.equal(validateMarketBenchmarkRanges({}), null);
  assert.equal(
    validateMarketBenchmarkRanges({
      regionalLowRateCents: 50000,
      regionalHighRateCents: 90000,
    }),
    null,
  );
  assert.match(
    validateMarketBenchmarkRanges({ regionalLowRateCents: 50000 }) ?? "",
    /both low and high/,
    "half a band renders as an open range and reads as a floor the market never set",
  );
  assert.match(
    validateMarketBenchmarkRanges({ nationalHighRateCents: 90000 }) ?? "",
    /both low and high/,
  );
});

test("a band may not be inverted, negative, or fractional cents", () => {
  assert.match(
    validateMarketBenchmarkRanges({
      regionalLowRateCents: 90000,
      regionalHighRateCents: 50000,
    }) ?? "",
    /cannot exceed/,
  );
  assert.match(
    validateMarketBenchmarkRanges({
      nationalLowRateCents: -1,
      nationalHighRateCents: 10,
    }) ?? "",
    /non-negative/,
  );
  assert.match(
    validateMarketBenchmarkRanges({
      nationalLowRateCents: 10.5,
      nationalHighRateCents: 20,
    }) ?? "",
    /whole cents/,
  );
  assert.match(
    validateMarketBenchmarkRanges({
      regionalLowRateCents: Number.NaN,
      regionalHighRateCents: 20,
    }) ?? "",
    /finite/,
  );
});

test("both bands are checked, not just the first", () => {
  assert.match(
    validateMarketBenchmarkRanges({
      regionalLowRateCents: 100,
      regionalHighRateCents: 200,
      nationalLowRateCents: 900,
    }) ?? "",
    /National/,
  );
});

test("benchmark metadata is text or nothing", () => {
  assert.equal(validateMarketBenchmarkMetadata({}), null);
  assert.equal(
    validateMarketBenchmarkMetadata({ benchmarkSource: "AICP 2026", benchmarkAsOf: "Q1" }),
    null,
  );
  assert.equal(validateMarketBenchmarkMetadata({ benchmarkSource: null }), null);
  assert.match(
    validateMarketBenchmarkMetadata({ benchmarkSource: 12 }) ?? "",
    /must be a string/,
  );
  assert.match(
    validateMarketBenchmarkMetadata({ benchmarkAsOf: {} }) ?? "",
    /must be a string/,
  );
});

test("empty text is not a source", () => {
  assert.equal(normalizeMarketBenchmarkText("  "), null);
  assert.equal(normalizeMarketBenchmarkText("  AICP  "), "AICP");
  assert.equal(normalizeMarketBenchmarkText(7), null);
  assert.equal(normalizeMarketBenchmarkText(null), null);
});

test("a band prints in the unit its rate type actually stores", () => {
  // Dollars.
  assert.equal(formatMarketRateRange(50000, 90000, "DAY"), "$500-$900/day");
  // Per mile keeps its cents.
  assert.equal(formatMarketRateRange(67, 90, "PER_MILE"), "$0.67-$0.90/mi");
  // Percent items store basis points, so 250 is 2.5%.
  assert.equal(
    formatMarketRateRange(250, 500, "PERCENT_OF_BTL"),
    "2.5%-5% BTL",
  );
});

test("a band whose ends match prints once", () => {
  assert.equal(formatMarketRateRange(50000, 50000, "DAY"), "$500/day");
  assert.equal(formatMarketRateRange(90, 90, "PER_MILE"), "$0.90/mi");
});

test("an explicit unit label wins over the rate type's default", () => {
  assert.equal(
    formatMarketRateRange(50000, 90000, "DAY", "/shoot day"),
    "$500-$900/shoot day",
  );
});

// ─────────────────────────────────────────────────────────────
// Deal memo rights
// ─────────────────────────────────────────────────────────────

const VALID = {
  media: ["broadcast", "digital"],
  territory: "us",
  editsAllowed: true,
  exclusivity: { type: "none" },
};

test("a memo must license at least one medium", () => {
  assert.equal(RightsTermsSchema.safeParse(VALID).success, true);
  assert.equal(
    RightsTermsSchema.safeParse({ ...VALID, media: [] }).success,
    false,
    "an empty media array reads downstream as unrestricted",
  );
  assert.equal(
    RightsTermsSchema.safeParse({ ...VALID, media: ["telepathy"] }).success,
    false,
  );
});

test("a custom territory must name something", () => {
  assert.equal(
    RightsTermsSchema.safeParse({ ...VALID, territory: "custom" }).success,
    false,
  );
  assert.equal(
    RightsTermsSchema.safeParse({
      ...VALID,
      territory: "custom",
      customTerritory: "DFW plus Austin",
    }).success,
    true,
  );
});

test("the territory list names no specific market", () => {
  for (const territory of TERRITORIES) {
    assert.doesNotMatch(
      territory,
      /dfw|dallas|texas|chicago|nyc/i,
      `${territory} is one workspace's market, not a territory every workspace can use`,
    );
  }
  assert.ok(TERRITORIES.includes("local"));
});

test("edits and exclusivity are required, not optional", () => {
  const { editsAllowed: _e, ...noEdits } = VALID;
  assert.equal(RightsTermsSchema.safeParse(noEdits).success, false);
  const { exclusivity: _x, ...noExclusivity } = VALID;
  assert.equal(RightsTermsSchema.safeParse(noExclusivity).success, false);
});

test("the summary says what was licensed, and flags a missing term", () => {
  const parsed = RightsTermsSchema.parse(VALID);
  assert.equal(
    summarizeRightsTerms(parsed),
    "broadcast, digital · us · term unspecified, edits allowed",
  );
  const bounded = RightsTermsSchema.parse({
    ...VALID,
    termEnd: "2027-03-01",
    editsAllowed: false,
  });
  assert.equal(
    summarizeRightsTerms(bounded),
    "broadcast, digital · us · through 2027-03-01",
  );
});

test("the summary prints the workspace's own market for a local territory", () => {
  const parsed = RightsTermsSchema.parse({ ...VALID, territory: "local" });
  assert.match(
    summarizeRightsTerms(parsed, { localMarketLabel: "Chicago" }),
    /· Chicago ·/,
  );
  assert.match(summarizeRightsTerms(parsed), /· local ·/, "no label still reads true");
  assert.match(
    summarizeRightsTerms(parsed, { localMarketLabel: "   " }),
    /· local ·/,
    "a blank market is not a market",
  );
});

test("a legacy row reads back as null instead of throwing", () => {
  assert.equal(readRightsTerms({ media: "broadcast" }), null);
  assert.equal(readRightsTerms(null), null);
  assert.notEqual(readRightsTerms(VALID), null);
});

test("the deal memo routes validate rights rather than storing raw JSON", () => {
  for (const file of [
    "app/api/pre-pro/deal-memos/route.ts",
    "app/api/pre-pro/deal-memos/[id]/route.ts",
  ]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /RightsTermsSchema/, `${file} must validate rightsTerms`);
    assert.doesNotMatch(
      source,
      /rightsTerms: z\.unknown\(\)/,
      `${file} must not accept unvalidated licensing terms`,
    );
    assert.doesNotMatch(
      source,
      /Math\.round\([^)]*rate \* 100\)/,
      `${file} must convert money through lib/money, not a float multiply`,
    );
  }
});

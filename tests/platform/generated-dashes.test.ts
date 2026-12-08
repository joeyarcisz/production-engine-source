import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizeGeneratedDashes,
  normalizeGeneratedLineDashes,
} from "../../lib/generated-dashes";
import {
  normalizeEstimateMoney,
  normalizeThreePathEstimateMoney,
} from "../../lib/estimate-money";

/**
 * `check:de-glm` bans the em dash in copy a customer reads, and it scans
 * source. Estimate text does not exist until the model writes it, so four em
 * dashes reached a real budget in production:
 *
 *   "Camera Package \u2014 RED Komodo-X 6K or Sony FX9 + Cinema Prime Set"
 *   "Drone Add-On \u2014 DJI Mavic 4 Pro w/ Part 107 Pilot"
 *   "Catering & Craft Services \u2014 Saturday Full Day"
 *   "Offline Edit \u2014 90s Hero Cut (2 Review Rounds)"
 *
 * Written here as escapes so this file states the rule without breaking it.
 */
const DASH = String.fromCharCode(0x2014);
const EN_DASH = String.fromCharCode(0x2013);

test("a label takes the colon, because it is a title and what it covers", () => {
  assert.equal(
    normalizeGeneratedDashes(`Camera Package ${DASH} RED Komodo-X 6K`, "label"),
    "Camera Package: RED Komodo-X 6K",
  );
  assert.equal(
    normalizeGeneratedDashes(`Offline Edit ${DASH} 90s Hero Cut (2 Rounds)`, "label"),
    "Offline Edit: 90s Hero Cut (2 Rounds)",
  );
});

test("a second dash in one label is a further qualifier, not a second title", () => {
  assert.equal(
    normalizeGeneratedDashes(`Grip Package ${DASH} 1-ton ${DASH} half day`, "label"),
    "Grip Package: 1-ton, half day",
  );
});

test("prose takes the comma, including a matched parenthetical pair", () => {
  assert.equal(
    normalizeGeneratedDashes(
      `The production fee ${DASH} usually 22% ${DASH} applies to below-the-line.`,
      "prose",
    ),
    "The production fee, usually 22%, applies to below-the-line.",
  );
});

test("a tight dash between words is a compound and keeps its hyphen", () => {
  // lib/people-locality.ts parses this shape as a delimiter: a market arrives
  // written both ways. A colon or comma here would change what it means.
  assert.equal(
    normalizeGeneratedDashes(`Dallas${DASH}Fort Worth crew`, "prose"),
    "Dallas-Fort Worth crew",
  );
  assert.equal(
    normalizeGeneratedDashes(`2026${DASH}2027 rate card`, "label"),
    "2026-2027 rate card",
  );
});

test("punctuation already doing the dash's job is not doubled", () => {
  assert.equal(
    normalizeGeneratedDashes(`Includes the following: ${DASH} body, lenses`, "label"),
    "Includes the following: body, lenses",
  );
});

test("a dash with nothing before it is dropped, not turned into punctuation", () => {
  assert.equal(
    normalizeGeneratedDashes(`${DASH} see assumptions`, "prose"),
    "see assumptions",
  );
  assert.equal(
    normalizeGeneratedDashes(`Rate to be confirmed ${DASH}`, "prose"),
    "Rate to be confirmed",
  );
});

test("the en dash is left alone: a range is not a clause break", () => {
  const range = `August 18${EN_DASH}19, 2026`;
  assert.equal(normalizeGeneratedDashes(range, "label"), range);
  assert.equal(normalizeGeneratedDashes(range, "prose"), range);
});

test("text with no em dash comes back identical, not merely equal", () => {
  const clean = "Camera Package: RED Komodo-X 6K";
  assert.equal(normalizeGeneratedDashes(clean, "label"), clean);
  const line = { name: clean, notes: null };
  assert.equal(normalizeGeneratedLineDashes(line), line, "unchanged lines are not copied");
});

test("every free-text field on a line is normalized, and the enum is not touched", () => {
  const line = normalizeGeneratedLineDashes({
    name: `Drone Add-On ${DASH} DJI Mavic 4 Pro`,
    category: "EQUIPMENT",
    department: `Camera ${DASH} Aerial`,
    notes: `Saturday exterior only ${DASH} weather dependent.`,
    rateBasis: `DFW mid-market ${DASH} non-union`,
    sourceClass: "official_rate_reference",
    unitRate: 1200,
  });

  assert.equal(line.name, "Drone Add-On: DJI Mavic 4 Pro");
  assert.equal(line.department, "Camera: Aerial");
  assert.equal(line.notes, "Saturday exterior only, weather dependent.");
  assert.equal(line.rateBasis, "DFW mid-market, non-union");
  // Fields the normalizer does not own must survive the spread untouched.
  assert.equal(line.category, "EQUIPMENT");
  assert.equal(line.sourceClass, "official_rate_reference");
  assert.equal(line.unitRate, 1200);
});

test("the single-estimate normalizer cleans names, notes, warnings and assumptions", () => {
  const normalized = normalizeEstimateMoney({
    lineItems: [
      {
        name: `Catering & Craft Services ${DASH} Saturday Full Day`,
        category: "CREW",
        rateType: "FLAT",
        unitRate: 900,
        quantity: 1,
        days: 1,
        lineTotal: 900,
        notes: `8 crew + 3 talent ${DASH} $30/head.`,
      },
    ],
    warnings: [`Drone rate is an assumption ${DASH} verify with a vendor.`],
    assumptions: [`Two-day shoot ${DASH} Saturday and Sunday.`],
  });

  assert.equal(normalized.lineItems[0].name, "Catering & Craft Services: Saturday Full Day");
  assert.doesNotMatch(normalized.lineItems[0].notes ?? "", /\u2014/);
  assert.doesNotMatch(normalized.warnings?.[0] ?? "", /\u2014/);
  assert.doesNotMatch(normalized.assumptions?.[0] ?? "", /\u2014/);
});

test("the three-path normalizer reaches every path's line names and prose", () => {
  const path = (name: string) => ({
    summary: `Lean build ${DASH} one shoot day.`,
    crewShape: `Four people ${DASH} DP, gaffer, sound, PA.`,
    whyTheseNumbers: `Rates are DFW mid-market ${DASH} non-union.`,
    notIncluded: [`Travel ${DASH} local crew only.`],
    lineItems: [
      {
        name,
        category: "CREW",
        rateType: "DAY",
        unitRate: 1200,
        quantity: 1,
        days: 1,
        lineTotal: 1200,
        notes: null,
      },
    ],
  });

  const normalized = normalizeThreePathEstimateMoney({
    paths: {
      minimum: path(`Director / DP ${DASH} owner rate`),
      right: path(`Director / DP ${DASH} standard`),
      premium: path(`Director / DP ${DASH} premium`),
    },
    recommendationReason: `Right balances scope ${DASH} and budget.`,
    priceMovers: [`Second shoot day ${DASH} adds a full crew day.`],
    warnings: [`Drone rate is an assumption ${DASH} verify it.`],
    assumptions: [`Non-union crew ${DASH} 1099 contractors.`],
    terms: [`Net 30 ${DASH} from invoice date.`],
  });

  for (const key of ["minimum", "right", "premium"] as const) {
    const p = normalized.paths[key];
    assert.doesNotMatch(p.lineItems[0].name, /\u2014/, `${key} line name`);
    assert.doesNotMatch(p.summary ?? "", /\u2014/, `${key} summary`);
    assert.doesNotMatch(p.crewShape ?? "", /\u2014/, `${key} crewShape`);
    assert.doesNotMatch(p.whyTheseNumbers ?? "", /\u2014/, `${key} whyTheseNumbers`);
    assert.doesNotMatch(p.notIncluded?.[0] ?? "", /\u2014/, `${key} notIncluded`);
  }
  assert.equal(normalized.paths.right.lineItems[0].name, "Director / DP: standard");
  assert.doesNotMatch(normalized.recommendationReason ?? "", /\u2014/);
  assert.doesNotMatch(normalized.priceMovers?.[0] ?? "", /\u2014/);
  assert.doesNotMatch(normalized.warnings?.[0] ?? "", /\u2014/);
  assert.doesNotMatch(normalized.assumptions?.[0] ?? "", /\u2014/);
  assert.doesNotMatch(normalized.terms?.[0] ?? "", /\u2014/);
});

test("the dash pass does not disturb the arithmetic it runs beside", () => {
  const normalized = normalizeEstimateMoney({
    lineItems: [
      {
        name: `Camera Package ${DASH} RED Komodo-X`,
        category: "EQUIPMENT",
        rateType: "DAY",
        unitRate: 850,
        quantity: 2,
        days: 2,
        // Deliberately wrong: the recompute owns this number, not the model.
        lineTotal: 1,
        notes: null,
      },
    ],
  });
  assert.equal(normalized.lineItems[0].lineTotal, 3400);
  assert.equal(normalized.lineItems[0].name, "Camera Package: RED Komodo-X");
});

test("a label that already has a colon takes the comma, not a second colon", () => {
  // Real row shape: title, then spec, then description. Promoting the dash to a
  // colon gave "Camera Package: RED Komodo-X 6K: Camera body...", which reads
  // worse than the dash it replaced.
  assert.equal(
    normalizeGeneratedDashes(
      `Camera Package ${DASH} RED Komodo-X 6K: Camera body, owned gear rate`,
      "label",
    ),
    "Camera Package, RED Komodo-X 6K: Camera body, owned gear rate",
  );
  // A label with no colon of its own is unaffected by the rule.
  assert.equal(
    normalizeGeneratedDashes(`Camera Package ${DASH} RED Komodo-X 6K`, "label"),
    "Camera Package: RED Komodo-X 6K",
  );
});

test("the three-path normalizer reaches the estimate title and market", () => {
  // Live 2026-09-23 on /app/estimator: the headline read
  // "Tech Startup Brand Video <em dash> 2-Day Dallas Shoot With Hero + Social".
  const path = {
    lineItems: [
      {
        name: "Director",
        category: "CREW",
        rateType: "DAY",
        unitRate: 1200,
        quantity: 1,
        days: 1,
        lineTotal: 1200,
        notes: null,
      },
    ],
  };
  const normalized = normalizeThreePathEstimateMoney({
    title: `Tech Startup Brand Video ${DASH} 2-Day Dallas Shoot With Hero + Social`,
    market: `Dallas${DASH}Fort Worth, TX`,
    paths: { minimum: path, right: path, premium: path },
  });
  assert.equal(
    normalized.title,
    "Tech Startup Brand Video: 2-Day Dallas Shoot With Hero + Social",
  );
  assert.equal(normalized.market, "Dallas-Fort Worth, TX");
  const paths = { minimum: path, right: path, premium: path };
  const untitled = normalizeThreePathEstimateMoney<{ title?: string; paths: typeof paths }>({
    paths,
  });
  assert.equal(untitled.title, undefined);
});

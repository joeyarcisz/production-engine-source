/**
 * lib/estimate-price-check.ts: the price check shown against the historical
 * BlinkBid archetype bands (lib/estimator-calibration-data). Position always
 * shows; the historical dollars show only when the viewer is a platform owner
 * (POSITION_ONLY otherwise).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { BLINKBID_ARCHETYPE_BANDS } from "../../lib/estimator-calibration-data";
import {
  priceCheckFor,
  priceChecksForEstimate,
  POSITION_ONLY,
  PRICE_CHECK_KIND_LABELS,
  type PriceCheckPosition,
} from "../../lib/estimate-price-check";
import type { EstimateMoneyLineItem, ThreePathEstimateMoneyInput } from "../../lib/estimate-money";

const COMMERCIAL_BAND = BLINKBID_ARCHETYPE_BANDS.commercial_production;

describe("priceCheckFor", () => {
  const cases: Array<[number, PriceCheckPosition]> = [
    [800, "far_below"],
    [1500, "below"],
    [3000, "inside"],
    [9000, "above"],
    [30000, "far_above"],
  ];

  for (const [total, position] of cases) {
    test(`Brand spot at $${total} is ${position}`, () => {
      const check = priceCheckFor("Commercial", "Brand spot", total, POSITION_ONLY);
      assert.ok(check);
      assert.equal(check.position, position);
      assert.equal(check.kind, "Commercial production");
      assert.equal(check.jobs, COMMERCIAL_BAND.records);
    });
  }
});

describe("priceCheckFor dollars", () => {
  test("a platform owner viewer gets the band dollars", () => {
    const check = priceCheckFor("Commercial", "Brand spot", 3000, { showDollars: true });
    assert.ok(check);
    assert.deepEqual(check.dollars, {
      typical: COMMERCIAL_BAND.medianTotal,
      low: COMMERCIAL_BAND.p25Total,
      high: COMMERCIAL_BAND.p75Total,
    });
  });

  test("POSITION_ONLY never carries a dollars key", () => {
    const check = priceCheckFor("Commercial", "Brand spot", 3000, POSITION_ONLY);
    assert.ok(check);
    assert.equal("dollars" in check, false);
  });
});

describe("priceCheckFor withholds every band dollar figure from a non-owner viewer", () => {
  const briefs = [
    "Interview",
    "Drone",
    "Car commercial",
    "Sports",
    "Hotel",
    "Fashion",
    "Medical",
    "Food",
    "Conference",
    "Grip package",
    "Commercial",
    "",
  ];
  const totals = [100, 2000, 50000];

  const bandNumbers = new Set<number>();
  for (const band of Object.values(BLINKBID_ARCHETYPE_BANDS)) {
    bandNumbers.add(band.minTotal);
    bandNumbers.add(band.p25Total);
    bandNumbers.add(band.medianTotal);
    bandNumbers.add(band.p75Total);
    bandNumbers.add(band.maxTotal);
  }

  for (const brief of briefs) {
    for (const total of totals) {
      test(`no band figure leaks for "${brief || "(empty)"}" at $${total}`, () => {
        const check = priceCheckFor(brief, brief, total, POSITION_ONLY);
        const numbers = JSON.stringify(check).match(/-?\d+(\.\d+)?/g) ?? [];
        for (const raw of numbers) {
          assert.ok(
            !bandNumbers.has(Number(raw)),
            `leaked band figure ${raw} for "${brief}" at $${total}`,
          );
        }
      });
    }
  }
});

test("every BLINKBID_ARCHETYPE_BANDS key has a label, and no label contains an underscore", () => {
  for (const archetype of Object.keys(BLINKBID_ARCHETYPE_BANDS)) {
    const label = PRICE_CHECK_KIND_LABELS.get(archetype);
    assert.ok(label, `missing label for ${archetype}`);
    assert.ok(!label.includes("_"), `label "${label}" for ${archetype} contains an underscore`);
  }
});

describe("priceChecksForEstimate", () => {
  const flat = (total: number): EstimateMoneyLineItem => ({
    name: "Package",
    category: "CREW",
    rateType: "FLAT",
    unitRate: total,
    quantity: 1,
    days: 1,
    lineTotal: total,
  });

  function threePath(): ThreePathEstimateMoneyInput & { projectType?: string; title?: string } {
    return {
      title: "Brand spot",
      projectType: "Commercial",
      paths: {
        minimum: { lineItems: [flat(1500)] },
        right: { lineItems: [flat(3000)] },
        premium: { lineItems: [flat(9000)] },
      },
      recommendationReason: "Right covers the brief.",
      priceMovers: [],
      warnings: [],
      assumptions: [],
    };
  }

  test("gives below / inside / above across the three paths", () => {
    const checks = priceChecksForEstimate(threePath(), POSITION_ONLY);
    assert.equal(checks.minimum?.position, "below");
    assert.equal(checks.right?.position, "inside");
    assert.equal(checks.premium?.position, "above");
  });
});

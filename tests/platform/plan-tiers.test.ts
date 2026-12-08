/**
 * lib/billing/plan-tiers.ts, plan-limit checks (plan S8) and Stripe price →
 * tier resolution (used by the webhook). Limits are PlanTier SEED DATA;
 * these are the pure mechanisms that read them.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  checkSeatLimit,
  checkActiveProjectLimit,
  assertSeatAvailable,
  planTierKeyForPriceId,
  PlanLimitError,
} from "../../lib/billing/plan-tiers";

describe("checkSeatLimit", () => {
  test("allows below the limit and reports remaining", () => {
    assert.deepEqual(checkSeatLimit({ key: "STUDIO", seatLimit: 2 }, 1), {
      allowed: true,
      limit: 2,
      remaining: 1,
    });
  });

  test("blocks at the limit", () => {
    assert.deepEqual(checkSeatLimit({ key: "STUDIO", seatLimit: 2 }, 2), {
      allowed: false,
      limit: 2,
      remaining: 0,
    });
  });
});

describe("checkActiveProjectLimit", () => {
  test("null limit means unlimited", () => {
    assert.deepEqual(checkActiveProjectLimit({ key: "PRODUCTION", activeProjectLimit: null }, 999), {
      allowed: true,
      limit: null,
      remaining: null,
    });
  });

  test("enforces a numeric cap", () => {
    const at = checkActiveProjectLimit({ key: "STUDIO", activeProjectLimit: 5 }, 5);
    assert.equal(at.allowed, false);
    assert.equal(at.remaining, 0);
    const below = checkActiveProjectLimit({ key: "STUDIO", activeProjectLimit: 5 }, 3);
    assert.equal(below.allowed, true);
    assert.equal(below.remaining, 2);
  });
});

describe("assertSeatAvailable", () => {
  test("throws PlanLimitError at the seat limit with an upgrade-shaped message", () => {
    assert.throws(
      () => assertSeatAvailable({ key: "STUDIO", seatLimit: 2 }, 2),
      (err: unknown) => err instanceof PlanLimitError && /seat/i.test((err as Error).message)
    );
    assert.doesNotThrow(() => assertSeatAvailable({ key: "STUDIO", seatLimit: 2 }, 1));
  });
});

describe("planTierKeyForPriceId", () => {
  const tiers = [
    { key: "STUDIO", stripePriceIdMonthly: "price_studio_m", stripePriceIdYearly: "price_studio_y" },
    { key: "PRODUCTION", stripePriceIdMonthly: "price_prod_m", stripePriceIdYearly: null },
  ] as const;

  test("resolves monthly and yearly price ids", () => {
    assert.equal(planTierKeyForPriceId(tiers, "price_studio_m"), "STUDIO");
    assert.equal(planTierKeyForPriceId(tiers, "price_studio_y"), "STUDIO");
    assert.equal(planTierKeyForPriceId(tiers, "price_prod_m"), "PRODUCTION");
  });

  test("returns null for unknown prices", () => {
    assert.equal(planTierKeyForPriceId(tiers, "price_nope"), null);
  });
});

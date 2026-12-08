import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  configuredExtraOperatorPriceId,
  configuredPlanPriceId,
  PAID_PLAN_KEYS,
  PLAN_CATALOG,
  PUBLIC_PLANS,
  publicPlan,
  SOLD_PLAN_KEYS,
  THE_PLAN,
  UNLIMITED_SEATS,
  yearlySavingsCents,
} from "../../lib/billing/catalog";
import { INCLUDED_CREDITS } from "../../lib/ai/credits";

const ENV_KEYS = [
  "STRIPE_PRICE_PRODUCER_MONTHLY",
  "STRIPE_PRICE_EXTRA_OPERATOR_YEARLY",
  "STRIPE_PRICE_SOLO_MONTHLY",
] as const;

afterEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
});

describe("public billing catalog", () => {
  test("publishes one plan: $49 a month or $499 a year, unlimited seats and jobs", () => {
    // Owner decision 2026-12-07: "$49 a month no matter how many seats ...
    // $499 annual ... No more tiers just $49 and $499."
    assert.deepEqual(
      PUBLIC_PLANS.map((plan) => [plan.key, plan.name, plan.monthlyCents, plan.yearlyCents]),
      [["SOLO", "Production Engine", 4_900, 49_900]],
    );
    assert.equal(THE_PLAN, PLAN_CATALOG.SOLO);
    assert.equal(THE_PLAN.includedSeats, UNLIMITED_SEATS);
    assert.equal(THE_PLAN.activeProjectLimit, null);
    assert.equal(yearlySavingsCents(THE_PLAN), 8_900);
  });

  test("sells only the one plan; the retired tiers stay readable but are not sold", () => {
    assert.deepEqual([...SOLD_PLAN_KEYS], ["SOLO"]);
    // Retired tiers keep their definitions for the workspaces still on them,
    // and a Stripe price of theirs still maps back to them.
    for (const key of ["STUDIO", "PRODUCTION", "AGENCY"] as const) {
      assert.ok((PAID_PLAN_KEYS as readonly string[]).includes(key));
      assert.ok(!(SOLD_PLAN_KEYS as readonly string[]).includes(key));
    }
    assert.equal(publicPlan("SOLO").name, "Production Engine");
  });

  test("reads Stripe Price ids only from the server environment", () => {
    process.env.STRIPE_PRICE_PRODUCER_MONTHLY = "price_producer_monthly";
    process.env.STRIPE_PRICE_EXTRA_OPERATOR_YEARLY = "price_extra_yearly";
    assert.equal(configuredPlanPriceId("STUDIO", "monthly"), "price_producer_monthly");
    assert.equal(configuredPlanPriceId("STUDIO", "yearly"), null);
    assert.equal(configuredExtraOperatorPriceId("yearly"), "price_extra_yearly");
  });

  test("reads Solo's Stripe Price ids, and Free never has one", () => {
    process.env.STRIPE_PRICE_SOLO_MONTHLY = "price_solo_monthly";
    assert.equal(configuredPlanPriceId("SOLO", "monthly"), "price_solo_monthly");
    assert.equal(configuredPlanPriceId("SOLO", "yearly"), null);
    assert.equal(configuredPlanPriceId("FREE", "monthly"), null);
    assert.equal(configuredPlanPriceId("FREE", "yearly"), null);
  });
});

describe("full plan catalog", () => {
  test("defines Free below the plan, and never publishes it", () => {
    const free = PLAN_CATALOG.FREE;
    assert.deepEqual(
      [free.monthlyCents, free.yearlyCents, free.includedSeats, free.activeProjectLimit],
      [0, 0, 1, 1],
    );
    assert.equal(free.includedCredits, 0);
    assert.equal(free.storageBytes, 250 * 1024 * 1024);
    assert.equal(free.monthlyEmails, 100);

    const plan = PLAN_CATALOG.SOLO;
    assert.deepEqual(
      [plan.monthlyCents, plan.yearlyCents, plan.includedSeats, plan.activeProjectLimit],
      [4_900, 49_900, UNLIMITED_SEATS, null],
    );
    assert.equal(plan.includedCredits, 15);
    assert.equal(plan.bankConnections, 3);
    assert.equal(free.bankConnections, 0);

    /* /pricing, the homepage price and the structured data render from
       PUBLIC_PLANS. Free is never sold, so it stays off, and a signup link
       naming it falls back to the ordinary signup instead of opening a
       checkout. */
    assert.ok(!PUBLIC_PLANS.some((candidate) => candidate.key === "FREE"));
    assert.throws(() => publicPlan("FREE"));
    assert.ok(!(PAID_PLAN_KEYS as readonly string[]).includes("FREE"));
  });

  test("never includes more AI than a plan's own price pays for", () => {
    // One credit is one dollar of AI at list price. Included credits are
    // granted only from a cleared plan payment, so a plan that included more
    // than its price would pay for AI out of the owner's pocket.
    for (const plan of Object.values(PLAN_CATALOG)) {
      assert.equal(INCLUDED_CREDITS[plan.key], plan.includedCredits);
      assert.ok(
        plan.includedCredits * 100 <= plan.monthlyCents,
        `${plan.name} includes ${plan.includedCredits} credits for ${plan.monthlyCents} cents a month`,
      );
      assert.ok(
        plan.includedCredits * 100 * 12 <= plan.yearlyCents,
        `${plan.name} includes more credits a year than its yearly price`,
      );
    }
    assert.equal(INCLUDED_CREDITS.FREE, 0);
  });

  test("the plan-row migrations match the catalog", () => {
    const read = (name: string) =>
      readFileSync(path.join(process.cwd(), "prisma/migrations", name, "migration.sql"), "utf8");
    const rows = read("20261103000100_plan_tier_free_solo_rows");
    const free = PLAN_CATALOG.FREE;
    assert.ok(
      rows.includes(
        `('FREE', 'Free', ${free.monthlyCents}, ${free.yearlyCents}, ${free.includedSeats}, ${free.activeProjectLimit}, '{}'`,
      ),
      "migration row for FREE drifted from the catalog",
    );
    // The SOLO row was inserted as Solo, repriced on 2026-12-03, and became
    // the one plan on 2026-12-07. The latest migration must set every value
    // the seat and job limits read from the row, or the row would cap a
    // workspace the catalog calls unlimited.
    const plan = PLAN_CATALOG.SOLO;
    const onePlan = read("20261207000000_one_plan_49");
    assert.ok(onePlan.includes(`"name" = '${plan.name}',`), "plan name drifted");
    assert.ok(onePlan.includes(`"priceMonthlyCents" = ${plan.monthlyCents},`), "monthly price drifted");
    assert.ok(onePlan.includes(`"priceYearlyCents" = ${plan.yearlyCents},`), "yearly price drifted");
    assert.ok(onePlan.includes(`"seatLimit" = ${plan.includedSeats},`), "seat limit drifted");
    assert.ok(onePlan.includes(`"activeProjectLimit" = NULL,`), "live-job limit drifted");
    assert.ok(onePlan.includes(`WHERE "key" = 'SOLO'`), "the migration targets the wrong row");
  });
});

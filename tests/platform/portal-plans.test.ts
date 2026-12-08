/**
 * The billing portal offers only plans a team fits, and only plans that are
 * sold (lib/billing/portal-plans.ts). One plan is sold now, so the portal
 * offers its two prices and nothing else: never a retired tier's price and
 * never the old $199 founding price.
 *
 * WHAT WAS WRONG. The portal's plan switcher listed every plan to everyone,
 * and the subscription sync applied whatever Stripe reported. A five-person
 * Studio team could switch to Producer and keep all five people, because seat
 * and job limits only stop new invites and new jobs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  assertFoundingPricesOnlyForFounders,
  choosePortalConfiguration,
  parsePortalConfigurationMap,
  planPortalConfigurations,
  portalFloor,
  teamFitsPlan,
  type PlanLimits,
  type PortalCatalog,
  type PortalFitInput,
} from "../../lib/billing/portal-plans";
import { PLAN_CATALOG, UNLIMITED_SEATS, type PaidPlanKey } from "../../lib/billing/catalog";

const catalog: PortalCatalog = {
  plans: {
    SOLO: { product: "prod_solo", monthly: "price_solo_m", yearly: "price_solo_y" },
    STUDIO: { product: "prod_producer", monthly: "price_producer_m", yearly: "price_producer_y" },
    PRODUCTION: { product: "prod_studio", monthly: "price_studio_m", yearly: "price_studio_y" },
    AGENCY: { product: "prod_company", monthly: "price_company_m", yearly: "price_company_y" },
  },
  founding: { monthly: "price_founding_m", yearly: "price_founding_y" },
};

const limits: Record<PaidPlanKey, PlanLimits> = {
  SOLO: { includedSeats: PLAN_CATALOG.SOLO.includedSeats, activeProjectLimit: PLAN_CATALOG.SOLO.activeProjectLimit },
  STUDIO: { includedSeats: 1, activeProjectLimit: 5 },
  PRODUCTION: { includedSeats: 5, activeProjectLimit: null },
  AGENCY: { includedSeats: 15, activeProjectLimit: null },
};

function fit(input: Partial<PortalFitInput>): PortalFitInput {
  return { usedSeats: 1, extraSeats: 0, liveJobs: 0, limits, ...input };
}

function pricesIn(key: string): string[] {
  const spec = planPortalConfigurations(catalog).find((candidate) => candidate.key === key);
  assert.ok(spec, `no configuration ${key}`);
  return spec.products.flatMap((entry) => entry.prices);
}

test("the one floor offers the one plan's two prices, and no retired tier's", () => {
  assert.deepEqual(pricesIn("standard:SOLO"), ["price_solo_m", "price_solo_y"]);
  // The retired tiers have prices in the catalog, but no configuration offers them.
  const keys = planPortalConfigurations(catalog).map((spec) => spec.key);
  assert.deepEqual(keys, ["standard:SOLO", "standard:NONE"]);
});

test("a team no plan fits gets the portal with switching off", () => {
  const none = planPortalConfigurations(catalog).find((spec) => spec.key === "standard:NONE");
  assert.ok(none);
  assert.equal(none.switching, false);
  assert.deepEqual(none.products, []);
});

test("the founding price appears in no configuration, now that Studio is not sold", () => {
  // The founding price discounted Studio. Studio is retired, so even with the
  // founding prices still in the catalog no founder configuration is built and
  // no configuration anyone can open lists them.
  const specs = planPortalConfigurations(catalog);
  assert.ok(specs.every((spec) => spec.variant === "standard"));
  for (const spec of specs) {
    const prices = spec.products.flatMap((entry) => entry.prices);
    assert.ok(!prices.includes("price_founding_m"), `${spec.key} offers the founding price`);
    assert.ok(!prices.includes("price_founding_y"), `${spec.key} offers the founding price`);
  }
});

test("no founder configurations exist until the founding prices do", () => {
  const specs = planPortalConfigurations({ plans: catalog.plans });
  assert.ok(specs.every((spec) => spec.variant === "standard"));
});

test("a configuration that would leak a founding price to everyone is refused", () => {
  const leaked = [
    {
      key: "standard:STUDIO",
      variant: "standard" as const,
      floor: "STUDIO" as const,
      switching: true,
      products: [{ product: "prod_studio", prices: ["price_founding_m"] }],
    },
  ];
  assert.throws(() => assertFoundingPricesOnlyForFounders(leaked, catalog), /founding price/);
});

test("a plan with no prices yet is left off every floor", () => {
  const withoutSolo = planPortalConfigurations({ ...catalog, plans: { ...catalog.plans, SOLO: undefined } });
  const solo = withoutSolo.find((spec) => spec.key === "standard:SOLO");
  assert.ok(solo);
  assert.ok(!solo.products.some((entry) => entry.product === "prod_solo"));
});

test("a retired tier that shares the plan's product still never lends it a price", () => {
  const shared: PortalCatalog = {
    plans: {
      SOLO: { product: "prod_base", monthly: "price_solo_m", yearly: "price_solo_y" },
      STUDIO: { product: "prod_base", monthly: "price_producer_m", yearly: "price_producer_y" },
      PRODUCTION: { product: "prod_base", monthly: "price_studio_m", yearly: "price_studio_y" },
    },
  };
  const spec = planPortalConfigurations(shared).find((candidate) => candidate.key === "standard:SOLO");
  assert.ok(spec);
  assert.deepEqual(spec.products, [{ product: "prod_base", prices: ["price_solo_m", "price_solo_y"] }]);
});

test("every real team fits the one plan: unlimited seats and live jobs", () => {
  assert.equal(portalFloor(fit({ usedSeats: 1, liveJobs: 3 })), "SOLO");
  assert.equal(portalFloor(fit({ usedSeats: 40, liveJobs: 120 })), "SOLO");
  assert.equal(portalFloor(fit({ usedSeats: UNLIMITED_SEATS })), "SOLO");
  // Past the "unlimited" sentinel there is no sold plan left to fit.
  assert.equal(portalFloor(fit({ usedSeats: UNLIMITED_SEATS + 1 })), "NONE");
});

test("extra seats count only on the retired tiers that sold them, never on the plan", () => {
  // The plan sells no extra seats, so an old extra-seat line adds nothing to it.
  assert.equal(teamFitsPlan("SOLO", fit({ usedSeats: UNLIMITED_SEATS + 1, extraSeats: 5 })), false);
  // A retired tier still counts the extra seats a workspace on it bought.
  assert.equal(teamFitsPlan("STUDIO", fit({ usedSeats: 2, extraSeats: 1 })), true);
  assert.equal(teamFitsPlan("STUDIO", fit({ usedSeats: 2, extraSeats: 0 })), false);
});

test("the configuration map accepts only bpc_ ids in a JSON object", () => {
  assert.deepEqual(parsePortalConfigurationMap(undefined), {});
  assert.deepEqual(parsePortalConfigurationMap("not json"), {});
  assert.deepEqual(parsePortalConfigurationMap('["bpc_1"]'), {});
  assert.deepEqual(
    parsePortalConfigurationMap('{"standard:SOLO":"bpc_1","standard:STUDIO":"price_x","n":3}'),
    { "standard:SOLO": "bpc_1" },
  );
});

test("a missing founder or floor configuration falls back safely, never to the open switcher", () => {
  const map = { "standard:STUDIO": "bpc_standard_studio", "standard:NONE": "bpc_none" };
  assert.equal(choosePortalConfiguration(map, "founding", "STUDIO"), "bpc_standard_studio");
  assert.equal(choosePortalConfiguration(map, "standard", "SOLO"), "bpc_none");
  assert.equal(choosePortalConfiguration({}, "standard", "SOLO"), undefined);
});

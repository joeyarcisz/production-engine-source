/**
 * Plan changes for a subscription with add-on seats, which Stripe's portal
 * refuses to change (lib/billing/plan-change.ts). Fake Stripe only: the real
 * update was proven on a sandbox subscription (upgrade charged at once, the
 * seat item deleted on a move to fewer seats, a declined card left the plan
 * as it was with the change pending).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { startDatabase } from "./helpers/ephemeral-db";

const PRICES = {
  STRIPE_PRICE_SOLO_MONTHLY: "price_solo_m",
  STRIPE_PRICE_PRODUCER_MONTHLY: "price_producer_m",
  STRIPE_PRICE_STUDIO_MONTHLY: "price_studio_m",
  STRIPE_PRICE_COMPANY_MONTHLY: "price_company_m",
  STRIPE_PRICE_EXTRA_OPERATOR_MONTHLY: "price_seat_m",
  STRIPE_PRICE_STUDIO_FOUNDING_MONTHLY: "price_founding_m",
} as const;

type Item = { id: string; price: { id: string; recurring: { interval: string } }; quantity: number };

function item(id: string, price: string, quantity = 1): Item {
  return { id, price: { id: price, recurring: { interval: "month" } }, quantity };
}

test("a team with add-on seats changes plan in Plan & Billing", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const saved = Object.fromEntries(Object.keys(PRICES).map((key) => [key, process.env[key]]));
  Object.assign(process.env, PRICES);

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { changeSubscriptionPlan } = await import("../../lib/billing/plan-change");
    type FakeStripe = NonNullable<Parameters<typeof changeSubscriptionPlan>[1]>;

    const tenant = await prismaUnsafe.tenant.create({
      data: {
        slug: "plan-change",
        name: "Plan Change Films",
        createdAt: new Date("2026-01-01T00:00:00Z"),
        status: "ACTIVE",
        planTier: "STUDIO",
        extraSeatCount: 2,
        stripeCustomerId: "cus_pc",
        stripeSubscriptionId: "sub_pc",
      },
    });
    // Three people: the owner and two open invites.
    await withTenant({ tenantId: tenant.id }, async () => {
      await prisma.membership.create({
        data: { tenantId: tenant.id, clerkUserId: "owner", email: "owner@example.com" },
      });
      for (const n of [1, 2]) {
        await prisma.membershipInvite.create({
          data: {
            tenantId: tenant.id,
            email: `crew${n}@example.com`,
            tokenHash: `plan-change-invite-${n}`,
            expiresAt: new Date(Date.now() + 60 * 60_000),
            invitedByUserId: "owner",
          },
        });
      }
    });

    let subscription: Record<string, unknown> = {};
    let updates: { params: Record<string, unknown>; key?: string }[] = [];
    let pendingOnUpdate = false;
    const reset = (items: Item[], extra: Record<string, unknown> = {}) => {
      subscription = {
        id: "sub_pc",
        object: "subscription",
        customer: "cus_pc",
        status: "active",
        created: 1,
        pending_update: null,
        items: { data: items },
        ...extra,
      };
      updates = [];
      pendingOnUpdate = false;
    };
    const stripe = {
      subscriptions: {
        retrieve: async () => subscription,
        list: async () => ({ data: [subscription] }),
        update: async (_id: string, params: Record<string, unknown>, options?: { idempotencyKey?: string }) => {
          updates.push({ params, key: options?.idempotencyKey });
          if (pendingOnUpdate) return { ...subscription, pending_update: { subscription_items: [] } };
          return subscription;
        },
      },
    } as unknown as FakeStripe;
    const change = (planTierKey: "SOLO" | "STUDIO" | "PRODUCTION" | "AGENCY") =>
      withTenant({ tenantId: tenant.id }, () =>
        changeSubscriptionPlan({ tenantId: tenant.id, planTierKey, idempotencyKey: "test-key-1" }, stripe),
      );

    await t.test("a retired plan with two seats moves onto Production Engine, which sells no seats", async () => {
      reset([item("si_plan", "price_producer_m"), item("si_seat", "price_seat_m", 2)]);
      const outcome = await change("SOLO");
      assert.deepEqual(outcome, { status: "changed", planTierKey: "SOLO", extraSeats: 0 });
      assert.equal(updates.length, 1);
      assert.deepEqual(updates[0].params.items, [
        { id: "si_plan", price: "price_solo_m" },
        { id: "si_seat", deleted: true },
      ]);
      assert.equal(updates[0].params.proration_behavior, "always_invoice");
      assert.equal(updates[0].params.payment_behavior, "pending_if_incomplete");
      assert.equal(updates[0].key, `pe-plan-change:${tenant.id}:test-key-1`);
    });

    await t.test("a move onto a retired tier is refused and nothing is sent to Stripe", async () => {
      const refusals = [
        ["STUDIO", /Producer is no longer sold/],
        ["PRODUCTION", /Studio is no longer sold/],
        ["AGENCY", /Company is no longer sold/],
      ] as const;
      for (const [key, message] of refusals) {
        reset([item("si_plan", "price_solo_m")]);
        await assert.rejects(change(key), message);
        assert.equal(updates.length, 0, `${key} sent nothing to Stripe`);
      }
      // From another retired tier too, not only from Production Engine.
      reset([item("si_plan", "price_studio_m")]);
      await assert.rejects(change("AGENCY"), /Choose the Production Engine plan/);
      assert.equal(updates.length, 0);
    });

    await t.test("Production Engine is never refused for team size and carries no seat line", async () => {
      // Three people (the owner and two open invites) on a plan with no seat item.
      reset([item("si_plan", "price_studio_m")]);
      const outcome = await change("SOLO");
      assert.deepEqual(outcome, { status: "changed", planTierKey: "SOLO", extraSeats: 0 });
      assert.deepEqual(updates[0].params.items, [{ id: "si_plan", price: "price_solo_m" }]);
    });

    await t.test("a founder and a non-founder pay the same Production Engine price", async () => {
      reset([item("si_plan", "price_producer_m"), item("si_seat", "price_seat_m", 2)]);
      await change("SOLO");
      assert.equal((updates[0].params.items as { price?: string }[])[0].price, "price_solo_m");

      await prismaUnsafe.tenant.update({ where: { id: tenant.id }, data: { foundingGrantedAt: new Date() } });
      reset([item("si_plan", "price_producer_m"), item("si_seat", "price_seat_m", 2)]);
      await change("SOLO");
      assert.equal((updates[0].params.items as { price?: string }[])[0].price, "price_solo_m");
      await prismaUnsafe.tenant.update({ where: { id: tenant.id }, data: { foundingGrantedAt: null } });
    });

    await t.test("staying on the plan keeps the price the subscription has and drops a stray seat line", async () => {
      // A Production Engine subscription still on an older price the PlanTier row names.
      const { PLAN_CATALOG } = await import("../../lib/billing/catalog");
      const solo = PLAN_CATALOG.SOLO;
      // The migration seeds the SOLO row; point it at the older price and put it back after.
      const seeded = await prismaUnsafe.planTier.findUnique({ where: { key: "SOLO" } });
      await prismaUnsafe.planTier.upsert({
        where: { key: "SOLO" },
        update: { stripePriceIdMonthly: "price_old_solo" },
        create: {
          key: "SOLO",
          name: solo.name,
          priceMonthlyCents: solo.monthlyCents,
          priceYearlyCents: solo.yearlyCents,
          stripePriceIdMonthly: "price_old_solo",
          seatLimit: solo.includedSeats,
          activeProjectLimit: solo.activeProjectLimit,
        },
      });
      reset([item("si_plan", "price_old_solo"), item("si_seat", "price_seat_m", 4)]);
      await change("SOLO");
      assert.deepEqual(updates[0].params.items, [
        { id: "si_plan", price: "price_old_solo" },
        { id: "si_seat", deleted: true },
      ]);
      if (seeded) {
        await prismaUnsafe.planTier.update({
          where: { key: "SOLO" },
          data: { stripePriceIdMonthly: seeded.stripePriceIdMonthly },
        });
      } else {
        await prismaUnsafe.planTier.delete({ where: { key: "SOLO" } });
      }
    });

    await t.test("nothing to change is refused", async () => {
      reset([item("si_plan", "price_solo_m")]);
      await assert.rejects(change("SOLO"), /already on Production Engine/);
      assert.equal(updates.length, 0);
    });

    await t.test("an item it does not recognize is never touched", async () => {
      reset([item("si_plan", "price_producer_m"), item("si_seat", "price_seat_m", 2), item("si_other", "price_callsheet")]);
      await assert.rejects(change("SOLO"), /cannot change/);
      assert.equal(updates.length, 0);
    });

    await t.test("a past-due subscription is told to pay first", async () => {
      reset([item("si_plan", "price_producer_m"), item("si_seat", "price_seat_m", 2)], { status: "past_due" });
      await assert.rejects(change("SOLO"), /Pay the open invoice/);
      assert.equal(updates.length, 0);
    });

    await t.test("another customer's subscription is refused", async () => {
      reset([item("si_plan", "price_producer_m"), item("si_seat", "price_seat_m", 2)], { customer: "cus_someone" });
      await assert.rejects(change("SOLO"), /does not belong/);
      assert.equal(updates.length, 0);
    });

    await t.test("a declined card leaves the change pending and the workspace on its plan", async () => {
      reset([item("si_plan", "price_producer_m"), item("si_seat", "price_seat_m", 2)]);
      pendingOnUpdate = true;
      // Earlier successful changes synced the workspace; start it back on a retired plan.
      await prismaUnsafe.tenant.update({ where: { id: tenant.id }, data: { planTier: "STUDIO" } });
      assert.deepEqual(await change("SOLO"), { status: "payment_pending" });
      const row = await prismaUnsafe.tenant.findUniqueOrThrow({ where: { id: tenant.id } });
      assert.equal(row.planTier, "STUDIO");
    });

    await t.test("a successful change is synced onto the workspace at once", async () => {
      reset([item("si_plan", "price_producer_m"), item("si_seat", "price_seat_m", 2)]);
      const after = [item("si_plan", "price_solo_m")];
      stripe.subscriptions.update = (async (_id: string, params: Record<string, unknown>) => {
        updates.push({ params });
        subscription = { ...subscription, items: { data: after } };
        return subscription;
      }) as unknown as typeof stripe.subscriptions.update;
      await change("SOLO");
      const row = await prismaUnsafe.tenant.findUniqueOrThrow({ where: { id: tenant.id } });
      assert.equal(row.planTier, "SOLO");
      assert.equal(row.extraSeatCount, 0);
    });

    await prisma.$disconnect();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await db.stop();
  }
});

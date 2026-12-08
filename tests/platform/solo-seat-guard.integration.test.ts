/**
 * Production Engine (stored as SOLO) has unlimited seats and sells no extra
 * seats, so Checkout takes a workspace of any size, counting members and open
 * invites, with no seat refusal and no seat-quantity line. A retired tier
 * (Producer, STUDIO) is refused. Against a real database.
 *
 * Every case stops before Stripe: with no secret key, a checkout that passes
 * the checks fails on "Stripe billing is not configured", which is how a case
 * proves it got past them. The extra-operator Stripe Price is left unset, so
 * a seat-quantity line would fail on "extra-operator Stripe Price is required"
 * instead: reaching the Stripe error proves no seat line was built.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { startDatabase } from "./helpers/ephemeral-db";

const DAY = 24 * 60 * 60_000;
const ENV_KEYS = [
  "STRIPE_SECRET_KEY",
  "STRIPE_PRICE_SOLO_MONTHLY",
  "STRIPE_PRICE_PRODUCER_MONTHLY",
  "STRIPE_PRICE_EXTRA_OPERATOR_MONTHLY",
] as const;

test("Production Engine checkout takes a workspace of any size and refuses a retired tier", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  delete process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_PRICE_SOLO_MONTHLY = "price_solo_monthly_test";
  process.env.STRIPE_PRICE_PRODUCER_MONTHLY = "price_producer_monthly_test";
  delete process.env.STRIPE_PRICE_EXTRA_OPERATOR_MONTHLY;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { createSubscriptionCheckout } = await import("../../lib/billing/checkout");
    const { PLAN_CATALOG } = await import("../../lib/billing/catalog");

    for (const key of ["SOLO", "STUDIO"] as const) {
      const plan = PLAN_CATALOG[key];
      await prisma.planTier.upsert({
        where: { key },
        create: {
          key,
          name: plan.name,
          priceMonthlyCents: plan.monthlyCents,
          priceYearlyCents: plan.yearlyCents,
          seatLimit: plan.includedSeats,
          activeProjectLimit: plan.activeProjectLimit,
        },
        update: {},
      });
    }

    async function workspace(slug: string, people: { members?: number; invites?: number } = {}) {
      const tenant = await prisma.tenant.create({
        data: {
          slug,
          name: `${slug} films`,
          status: "TRIALING",
          planTier: "STUDIO",
          trialEndsAt: new Date(Date.now() + 30 * DAY),
        },
      });
      await withTenant({ tenantId: tenant.id }, async () => {
        await prisma.membership.create({
          data: { tenantId: tenant.id, clerkUserId: `${slug}-owner`, email: `${slug}@example.com`, role: "OWNER" },
        });
        for (let i = 0; i < (people.members ?? 0); i += 1) {
          await prisma.membership.create({
            data: { tenantId: tenant.id, clerkUserId: `${slug}-member-${i}`, email: `${slug}-${i}@example.com`, role: "MEMBER" },
          });
        }
        for (let i = 0; i < (people.invites ?? 0); i += 1) {
          await prisma.membershipInvite.create({
            data: {
              tenantId: tenant.id,
              email: `${slug}-invite-${i}@example.com`,
              tokenHash: `${slug}-invite-${i}`,
              expiresAt: new Date(Date.now() + 7 * DAY),
              invitedByUserId: `${slug}-owner`,
            },
          });
        }
      });
      return tenant;
    }

    const buy = (tenantId: string, planTierKey: "SOLO" | "STUDIO") =>
      withTenant({ tenantId }, () =>
        createSubscriptionCheckout({
          tenantId,
          email: "owner@example.com",
          planTierKey,
          interval: "monthly",
          idempotencyKey: `solo-seat-guard-${tenantId}-${planTierKey}`,
        }),
      );

    await t.test("one person passes the seat check", async () => {
      const alone = await workspace("alone");
      await assert.rejects(buy(alone.id, "SOLO"), /Stripe billing is not configured/);
    });

    await t.test("a second member is not refused and no seat line is built", async () => {
      const pair = await workspace("pair", { members: 1 });
      await assert.rejects(buy(pair.id, "SOLO"), /Stripe billing is not configured/);
    });

    await t.test("an open invite is not refused and no seat line is built", async () => {
      const invited = await workspace("invited", { invites: 1 });
      await assert.rejects(buy(invited.id, "SOLO"), /Stripe billing is not configured/);
    });

    await t.test("several members plus open invites still check out with no seat line", async () => {
      const crowd = await workspace("crowd", { members: 4, invites: 3 });
      await assert.rejects(buy(crowd.id, "SOLO"), /Stripe billing is not configured/);
    });

    await t.test("a retired tier is refused for the same workspace", async () => {
      const team = await workspace("team", { members: 1 });
      await assert.rejects(
        buy(team.id, "STUDIO"),
        /Producer is no longer sold\. Choose the Production Engine plan\./,
      );
    });

    await prisma.$disconnect();
  } finally {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    await db.stop();
  }
});

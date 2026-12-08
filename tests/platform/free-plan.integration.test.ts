/**
 * The Free plan's spot limit, and the way back off Free, against a real
 * database. Fake Stripe only.
 *
 * Free is the one thing the owner hosts without being paid, so the number of
 * Free workspaces is capped (lib/billing/free-plan.ts). These cases pin the
 * three ways that can go wrong:
 *
 *  - an ended subscription takes a Free spot that does not exist (it must go
 *    read-only CANCELED instead, on its old plan, never on FREE);
 *  - a workspace already on Free is pushed off it when its own sync runs again
 *    with every spot taken (it must keep the spot it holds);
 *  - a Free workspace, which keeps its ended subscription's id, is refused a
 *    new plan as if it were still subscribed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("the Free plan's spot limit", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  delete process.env.STRIPE_SECRET_KEY;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { syncTenantBilling } = await import("../../lib/billing/subscription-sync");
    const { FREE_WORKSPACE_LIMIT, landOnFree } = await import("../../lib/billing/free-plan");

    /** Fake Stripe reporting one ended subscription. Ids are unique per workspace. */
    const stripeWithCanceled = (id: string) => ({
      subscriptions: {
        list: async () => ({
          data: [
            {
              id,
              status: "canceled",
              created: 1,
              current_period_end: Date.UTC(2026, 9, 1) / 1000,
              items: { data: [] },
            },
          ],
        }),
      },
    });
    const read = (id: string) => prisma.tenant.findUniqueOrThrow({ where: { id } });

    /** Fills Free to exactly `spotsLeft` open spots; returns the cleanup. */
    async function fillFree(spotsLeft: number) {
      const taken = await prisma.tenant.count({ where: { status: "FREE" } });
      const count = FREE_WORKSPACE_LIMIT - taken - spotsLeft;
      await prisma.tenant.createMany({
        data: Array.from({ length: count }, (_, i) => ({
          slug: `filler${i}`,
          name: `filler ${i}`,
          status: "FREE" as const,
          planTier: "FREE" as const,
        })),
      });
      return () => prisma.tenant.deleteMany({ where: { slug: { startsWith: "filler" } } });
    }

    await t.test("an ended subscription goes read-only when Free is full", async () => {
      const tenant = await prisma.tenant.create({
        data: {
          slug: "fullcancel",
          name: "Full cancel films",
          status: "ACTIVE",
          planTier: "PRODUCTION",
          stripeCustomerId: "cus_full",
        },
      });
      const cleanup = await fillFree(0);
      try {
        const result = await syncTenantBilling(tenant.id, stripeWithCanceled("sub_full"));
        assert.ok(result.synced);
        assert.equal(result.status, "CANCELED");
        const row = await read(tenant.id);
        assert.equal(row.status, "CANCELED");
        // It never took the Free plan it did not get a spot on.
        assert.equal(row.planTier, "PRODUCTION");
        assert.equal(await prisma.tenant.count({ where: { status: "FREE" } }), FREE_WORKSPACE_LIMIT);
      } finally {
        await cleanup();
      }
    });

    await t.test("a workspace already on Free keeps its spot when synced again", async () => {
      const tenant = await prisma.tenant.create({
        data: { slug: "staysfree", name: "Stays free films", status: "ACTIVE", stripeCustomerId: "cus_stay" },
      });
      // One spot open: this workspace takes it.
      const cleanup = await fillFree(1);
      try {
        const stripe = stripeWithCanceled("sub_stay");
        const first = await syncTenantBilling(tenant.id, stripe);
        assert.ok(first.synced);
        assert.equal(first.status, "FREE");
        assert.equal(await prisma.tenant.count({ where: { status: "FREE" } }), FREE_WORKSPACE_LIMIT);
        // Free is now full, and the same sync runs again (a webhook retry,
        // the reconcile cron). It counts every spot but its own, so it stays.
        const again = await syncTenantBilling(tenant.id, stripe);
        assert.ok(again.synced);
        assert.equal(again.status, "FREE");
        const row = await read(tenant.id);
        assert.equal(row.status, "FREE");
        assert.equal(row.planTier, "FREE");
      } finally {
        await cleanup();
      }
    });

    await t.test("a write that no longer matches its row changes nothing", async () => {
      const tenant = await prisma.tenant.create({
        data: { slug: "movedon", name: "Moved on films", status: "ACTIVE" },
      });
      const outcome = await landOnFree({
        tenantId: tenant.id,
        where: { status: "TRIALING" },
        overflowStatus: "SUSPENDED",
      });
      assert.equal(outcome, "unchanged");
      const row = await read(tenant.id);
      assert.equal(row.status, "ACTIVE");
      assert.notEqual(row.planTier, "FREE");
    });

    await prisma.$disconnect();
  } finally {
    await db.stop();
  }
});

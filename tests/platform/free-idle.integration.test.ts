/**
 * Idle Free workspaces give their spot back (lib/billing/free-idle.ts), against
 * a real database, with a fake warning sender.
 *
 * Pins: a fresh Free period is stamped by landOnFree; the warning comes first
 * and a failed or impossible send means no release; a sign-in after the
 * warning clears it; only FREE is swept (comp, baseline, trials and paying
 * workspaces are never touched); a released workspace reopens through the
 * Free ceiling, and can still buy a plan with a stale subscription id.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { startDatabase } from "./helpers/ephemeral-db";

const DAY = 24 * 60 * 60_000;

test("idle Free workspaces are warned, then released, and can reopen", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  delete process.env.STRIPE_SECRET_KEY;
  const savedComps = process.env.PE_AI_COMP_BUDGETS;
  process.env.PE_AI_COMP_BUDGETS = "comped-free=10";

  try {
    const { prisma } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { landOnFree, FREE_WORKSPACE_LIMIT } = await import("../../lib/billing/free-plan");
    const { runFreeIdleSweep, reopenOnFree: reopenBare } = await import("../../lib/billing/free-idle");
    const { syncTenantBilling } = await import("../../lib/billing/subscription-sync");
    // The route runs it inside the workspace's scope, so the tests do too.
    const reopenOnFree = (id: string) => withTenant({ tenantId: id }, () => reopenBare(id));
    const { createSubscriptionCheckout } = await import("../../lib/billing/checkout");
    const { PE_BASELINE_TENANT_ID } = await import("../../lib/pe-baseline");

    const now = new Date("2026-12-01T09:30:00Z");
    const daysAgo = (n: number) => new Date(now.getTime() - n * DAY);
    const read = (id: string) => prisma.tenant.findUniqueOrThrow({ where: { id } });

    let sent: { workspaceName: string; recipients: string[]; releaseOn: string }[] = [];
    let failSend = false;
    const recordedBeforeSend: string[] = [];
    const sendWarning = async (args: { workspaceName: string; recipients: string[]; releaseOn: string }) => {
      if (args.recipients.length === 0) return null;
      sent.push(args);
      // A run killed mid-send must leave no record of a warning nobody got.
      const row = await prisma.tenant.findFirst({ where: { name: args.workspaceName } });
      if (row?.freeIdleWarnedAt) recordedBeforeSend.push(args.workspaceName);
      return failSend ? { error: "provider down" } : { id: "email_1" };
    };
    const sweep = () => runFreeIdleSweep(now, { sendWarning: sendWarning as never });

    async function workspace(
      slug: string,
      data: Record<string, unknown>,
      options: { owner?: boolean; lastSeenAt?: Date } = {},
    ) {
      const tenant = await prisma.tenant.create({
        data: { slug, name: `${slug} films`, status: "FREE", planTier: "FREE", ...data },
      });
      await withTenant({ tenantId: tenant.id }, async () => {
        if (options.owner !== false) {
          await prisma.membership.create({
            data: { tenantId: tenant.id, clerkUserId: `${slug}-owner`, email: `${slug}@example.com`, role: "OWNER" },
          });
        }
        if (options.lastSeenAt) {
          await prisma.userSession.create({
            data: {
              tenantId: tenant.id,
              userId: `${slug}-owner`,
              email: `${slug}@example.com`,
              lastSeenAt: options.lastSeenAt,
              expiresAt: new Date(now.getTime() + 30 * DAY),
            },
          });
        }
      });
      return tenant;
    }

    await t.test("landing on Free stamps a fresh Free period; staying on Free keeps it", async () => {
      const tenant = await prisma.tenant.create({
        data: {
          slug: "landing",
          name: "Landing films",
          status: "TRIALING",
          freeIdleWarnedAt: daysAgo(3),
          freeReleasedAt: daysAgo(2),
        },
      });
      assert.equal(await landOnFree({ tenantId: tenant.id, overflowStatus: "SUSPENDED" }), "free");
      const landed = await read(tenant.id);
      assert.ok(landed.freeSince && Date.now() - landed.freeSince.getTime() < 60_000);
      assert.equal(landed.freeIdleWarnedAt, null);
      assert.equal(landed.freeReleasedAt, null);

      await prisma.tenant.update({ where: { id: tenant.id }, data: { freeSince: daysAgo(40), freeIdleWarnedAt: daysAgo(1) } });
      assert.equal(await landOnFree({ tenantId: tenant.id, overflowStatus: "CANCELED" }), "free");
      const again = await read(tenant.id);
      assert.equal(again.freeSince?.getTime(), daysAgo(40).getTime());
      assert.equal(again.freeIdleWarnedAt?.getTime(), daysAgo(1).getTime());
      // Off Free, so no later sweep or count sees it. Tests never delete a
      // workspace; only scripts/delete-tenant.ts may.
      await prisma.tenant.update({ where: { id: tenant.id }, data: { status: "CANCELED" } });
    });

    // Every case below shares one sweep run per step, so the workspaces live
    // side by side the way production's do.
    const unstamped = await workspace("unstamped", { freeSince: null });
    const fresh = await workspace("fresh", { freeSince: daysAgo(10) }, { lastSeenAt: daysAgo(100) });
    const idle = await workspace("idle", { freeSince: daysAgo(90) }, { lastSeenAt: daysAgo(61) });
    const ownerless = await workspace("ownerless", { freeSince: daysAgo(90) }, { owner: false });
    const comped = await workspace("comped-free", { freeSince: daysAgo(300) });
    const trialing = await workspace("idle-trial", { status: "TRIALING", planTier: "PRODUCTION", freeSince: daysAgo(300) });
    const handSetUp = await workspace("hand-set-up", { status: "ACTIVE", planTier: "PRODUCTION", freeSince: daysAgo(300) });
    const paying = await workspace("paying", {
      status: "ACTIVE",
      planTier: "STUDIO",
      stripeSubscriptionId: "sub_paying",
      freeSince: daysAgo(300),
    });
    await prisma.tenant.upsert({
      where: { id: PE_BASELINE_TENANT_ID },
      create: { id: PE_BASELINE_TENANT_ID, slug: "pe_baseline", name: "Baseline", status: "FREE", planTier: "FREE", freeSince: daysAgo(300) },
      update: { status: "FREE", planTier: "FREE", freeSince: daysAgo(300) },
    });

    await t.test("the first run stamps, warns the idle one, and touches nothing else", async () => {
      const result = await sweep();
      assert.equal(result.stamped, 1);
      assert.equal(result.warned, 1);
      assert.equal(result.comped, 1);
      assert.equal(result.warnFailed, 1, "the workspace with no owner cannot be warned");
      assert.equal(result.released, 0);

      assert.ok((await read(unstamped.id)).freeSince);
      assert.equal((await read(fresh.id)).freeIdleWarnedAt, null, "idle counts from landing on Free");
      assert.equal((await read(idle.id)).freeIdleWarnedAt?.getTime(), now.getTime());
      assert.deepEqual(sent.map((s) => s.recipients), [["idle@example.com"]]);
      assert.equal(sent[0].releaseOn, "December 8, 2026");
      assert.equal((await read(ownerless.id)).freeIdleWarnedAt, null, "no warning recorded, so no release later");
      for (const untouched of [comped, trialing, handSetUp, paying]) {
        const row = await read(untouched.id);
        assert.equal(row.freeIdleWarnedAt, null, `${untouched.slug} is never warned`);
        assert.equal(row.freeReleasedAt, null, `${untouched.slug} is never released`);
      }
      assert.equal((await read(PE_BASELINE_TENANT_ID)).freeIdleWarnedAt, null, "the baseline fixture is never warned");
    });

    await t.test("a failed send hands the warning back so the next run tries again", async () => {
      const flaky = await workspace("flaky", { freeSince: daysAgo(90) });
      failSend = true;
      sent = [];
      const result = await sweep();
      failSend = false;
      assert.equal(result.warnFailed, 2);
      assert.equal((await read(flaky.id)).freeIdleWarnedAt, null);
      // Off Free, so no later sweep or count sees it. Tests never delete a
      // workspace; only scripts/delete-tenant.ts may.
      await prisma.tenant.update({ where: { id: flaky.id }, data: { status: "CANCELED" } });
    });

    await t.test("a week after the warning, the still-idle workspace is released", async () => {
      await prisma.tenant.update({ where: { id: idle.id }, data: { freeIdleWarnedAt: daysAgo(7) } });
      sent = [];
      const result = await sweep();
      assert.equal(result.released, 1);
      const row = await read(idle.id);
      assert.equal(row.status, "SUSPENDED");
      assert.equal(row.planTier, "FREE");
      assert.equal(row.freeReleasedAt?.getTime(), now.getTime());
      for (const untouched of [comped, trialing, handSetUp, paying, ownerless]) {
        assert.equal((await read(untouched.id)).freeReleasedAt, null, `${untouched.slug} is never released`);
      }
    });

    await t.test("a sign-in after the warning clears it instead of releasing", async () => {
      const returning = await workspace("returning", { freeSince: daysAgo(90), freeIdleWarnedAt: daysAgo(7) }, { lastSeenAt: daysAgo(1) });
      const result = await sweep();
      assert.equal(result.cleared, 1);
      const row = await read(returning.id);
      assert.equal(row.status, "FREE");
      assert.equal(row.freeIdleWarnedAt, null);
    });

    await t.test("a released workspace can still buy a plan despite its old subscription id", async () => {
      await prisma.tenant.update({ where: { id: idle.id }, data: { stripeSubscriptionId: "sub_ended" } });
      const overflow = await workspace("overflowed", {
        status: "SUSPENDED",
        planTier: "PRODUCTION",
        stripeSubscriptionId: "sub_live_elsewhere",
      });
      const buy = (tenantId: string) =>
        withTenant({ tenantId }, () =>
          createSubscriptionCheckout({
            tenantId,
            email: "owner@example.com",
            planTierKey: "SOLO",
            interval: "monthly",
            idempotencyKey: "free-idle-test",
          }),
        );
      const { PLAN_CATALOG } = await import("../../lib/billing/catalog");
      const solo = PLAN_CATALOG.SOLO;
      await prisma.planTier.upsert({
        where: { key: "SOLO" },
        create: {
          key: "SOLO",
          name: solo.name,
          priceMonthlyCents: solo.monthlyCents,
          priceYearlyCents: solo.yearlyCents,
          seatLimit: solo.includedSeats,
          activeProjectLimit: solo.activeProjectLimit,
        },
        update: {},
      });
      // Past the subscription check, it stops at the unconfigured price instead.
      await assert.rejects(buy(idle.id), /billing is not configured/);
      await assert.rejects(buy(overflow.id), /already has a subscription/);
      await prisma.tenant.update({ where: { id: idle.id }, data: { stripeSubscriptionId: null } });
    });

    await t.test("reopening waits for a Free spot and keeps the workspace read-only until one opens", async () => {
      const taken = await prisma.tenant.count({ where: { status: "FREE", id: { not: PE_BASELINE_TENANT_ID } } });
      await prisma.tenant.createMany({
        data: Array.from({ length: FREE_WORKSPACE_LIMIT - taken }, (_, i) => ({
          slug: `filler${i}`,
          name: `filler ${i}`,
          status: "FREE" as const,
          planTier: "FREE" as const,
        })),
      });
      assert.equal(await reopenOnFree(idle.id), "locked");
      const locked = await read(idle.id);
      assert.equal(locked.status, "SUSPENDED");
      assert.ok(locked.freeReleasedAt, "still marked released, so the owner can try again");

      await prisma.tenant.deleteMany({ where: { slug: { startsWith: "filler" } } });
      assert.equal(await reopenOnFree(idle.id), "free");
      const reopened = await read(idle.id);
      assert.equal(reopened.status, "FREE");
      assert.equal(reopened.freeReleasedAt, null);
      assert.equal(reopened.freeIdleWarnedAt, null);
      assert.ok(reopened.freeSince && Date.now() - reopened.freeSince.getTime() < 60_000);
    });

    await t.test("a billing sync leaves a released workspace released, Free open or full", async () => {
      const released = await workspace("released-canceled", {
        status: "SUSPENDED",
        planTier: "FREE",
        freeReleasedAt: daysAgo(1),
        stripeCustomerId: "cus_released",
        stripeSubscriptionId: "sub_released_old",
      });
      const stripe = {
        subscriptions: {
          list: async () => ({
            data: [{ id: "sub_released_old", status: "canceled", created: 1, items: { data: [] } }],
          }),
        },
      };
      for (const full of [false, true]) {
        if (full) {
          const taken = await prisma.tenant.count({ where: { status: "FREE", id: { not: PE_BASELINE_TENANT_ID } } });
          await prisma.tenant.createMany({
            data: Array.from({ length: FREE_WORKSPACE_LIMIT - taken }, (_, i) => ({
              slug: `syncfill${i}`,
              name: `sync filler ${i}`,
              status: "FREE" as const,
              planTier: "FREE" as const,
            })),
          });
        }
        const outcome = await syncTenantBilling(released.id, stripe as never);
        assert.deepEqual(outcome, { synced: true, status: "SUSPENDED", subscriptionId: "sub_released_old" });
        const row = await read(released.id);
        assert.equal(row.status, "SUSPENDED", `full=${full}`);
        assert.ok(row.freeReleasedAt, `full=${full}: still released, so its owner can reopen it`);
      }
      await prisma.tenant.deleteMany({ where: { slug: { startsWith: "syncfill" } } });
    });

    await t.test("a released workspace can buy and cancel a new plan", async () => {
      const tenant = await workspace("released-repurchase", {
        status: "SUSPENDED", planTier: "FREE", freeReleasedAt: daysAgo(1),
        freeIdleWarnedAt: daysAgo(2), stripeCustomerId: "cus_repurchase",
      });
      let status = "active";
      const stripe = { subscriptions: { list: async () => ({ data: [
        { id: "sub_repurchase", status, created: 2, items: { data: [] } },
      ] }) } };
      await syncTenantBilling(tenant.id, stripe as never);
      const active = await read(tenant.id);
      assert.equal(active.status, "ACTIVE");
      assert.equal(active.freeReleasedAt, null);
      assert.equal(active.freeIdleWarnedAt, null);
      status = "canceled";
      await syncTenantBilling(tenant.id, stripe as never);
      const canceled = await read(tenant.id);
      assert.equal(canceled.status, "FREE");
      assert.equal(canceled.planTier, "FREE");
    });

    await t.test("cancellation repairs an active row with an old release marker", async () => {
      const tenant = await workspace("stale-release-active", {
        status: "ACTIVE", planTier: "PRODUCTION", freeReleasedAt: daysAgo(1),
        stripeCustomerId: "cus_stale_release",
      });
      const stripe = { subscriptions: { list: async () => ({ data: [
        { id: "sub_stale_release", status: "canceled", created: 2, items: { data: [] } },
      ] }) } };
      const result = await syncTenantBilling(tenant.id, stripe as never);
      const row = await read(tenant.id);
      assert.equal(result.synced && result.status, "SUSPENDED");
      assert.equal(row.status, "SUSPENDED");
      assert.equal(row.planTier, "FREE");
      assert.ok(row.freeReleasedAt);
    });

    await t.test("only a released workspace reopens on Free", async () => {
      const overflow = await workspace("trial-overflow", { status: "SUSPENDED", planTier: "PRODUCTION" });
      assert.equal(await reopenOnFree(overflow.id), "unchanged");
      assert.equal((await read(overflow.id)).status, "SUSPENDED");
    });

    await t.test("a warning is recorded only after it is sent", () => {
      assert.ok(sent.length > 0 || recordedBeforeSend.length === 0);
      assert.deepEqual(recordedBeforeSend, []);
    });

    await prisma.$disconnect();
  } finally {
    if (savedComps === undefined) delete process.env.PE_AI_COMP_BUDGETS;
    else process.env.PE_AI_COMP_BUDGETS = savedComps;
    await db.stop();
  }
});

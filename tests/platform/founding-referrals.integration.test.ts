/**
 * Founding 100 referral months signup could not grant, against a real
 * Postgres and a fake Stripe.
 *
 * Signup settles every referral except a referrer on a trialing Stripe
 * subscription (Stripe owns that trial end) and a trialing referrer whose
 * compare-and-set lost a race with the nightly sweep. settleFoundingReferrals
 * settles those, reading the date from Stripe when Stripe is involved, and
 * survives one referral failing.
 *
 * THE CLOCK IS FIXED and no request leaves the process: Stripe is a fake that
 * records every retrieve and update.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { startDatabase } from "./helpers/ephemeral-db";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-10-20T12:00:00Z");
const days = (from: Date, n: number) => new Date(from.getTime() + n * DAY);
const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

test("founding referral settlement", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { settleFoundingReferrals, foundingReferralPassEnabled, countOpenFoundingReferrals } =
      await import("../../lib/billing/founding-referrals");

    const subscriptions = new Map<string, Record<string, unknown>>();
    const retrieved: string[] = [];
    const updates: { id: string; trialEnd: number; key: string }[] = [];
    // Subscription ids whose next update() call throws once, then clears.
    // Keyed by id rather than a bare flag, so which referral is processed
    // first in the run does not decide which update call fails.
    const failNextUpdate = new Set<string>();
    const fakeStripe = {
      subscriptions: {
        async retrieve(id: string) {
          retrieved.push(id);
          const subscription = subscriptions.get(id);
          if (!subscription) throw new Error(`No such subscription: '${id}'`);
          return subscription;
        },
        async update(
          id: string,
          params: { trial_end: number; proration_behavior: "none" },
          options: { idempotencyKey: string },
        ) {
          if (failNextUpdate.has(id)) {
            failNextUpdate.delete(id);
            throw new Error("stripe down");
          }
          updates.push({ id, trialEnd: params.trial_end, key: options.idempotencyKey });
          const subscription = subscriptions.get(id);
          if (subscription) subscription.trial_end = params.trial_end;
          return subscription;
        },
      },
    };
    const notified: { tenantId: string; freeUntil: number; referredTenantId: string }[] = [];
    const run = (now: Date) =>
      settleFoundingReferrals(now, () => fakeStripe, {
        notify: async (credit, referredTenantId) => {
          notified.push({ tenantId: credit.tenantId, freeUntil: credit.freeUntil.getTime(), referredTenantId });
        },
      });
    /** The founders emailed since the last call, in a stable order. */
    const takeNotified = () =>
      notified.splice(0).sort((a, b) => a.tenantId.localeCompare(b.tenantId));
    const byTenant = (rows: { tenantId: string; freeUntil: number; referredTenantId: string }[]) =>
      [...rows].sort((a, b) => a.tenantId.localeCompare(b.tenantId));

    let seq = 0;
    async function seedTenant(args: {
      slug: string;
      createdAt: Date;
      status: "TRIALING" | "ACTIVE";
      trialEndsAt: Date;
      stripeSubscriptionId?: string;
      subscriptionTrialEnd?: Date;
      stripe?: Record<string, unknown>;
    }) {
      const tenant = await prismaUnsafe.tenant.create({
        data: {
          slug: args.slug,
          name: `${args.slug} films`,
          createdAt: args.createdAt,
          status: args.status,
          trialEndsAt: args.trialEndsAt,
          currentPeriodEnd: args.subscriptionTrialEnd ?? null,
          subscriptionTrialEnd: args.subscriptionTrialEnd ?? null,
          ...(args.stripeSubscriptionId
            ? { stripeCustomerId: `cus_${args.slug}`, stripeSubscriptionId: args.stripeSubscriptionId }
            : {}),
        },
      });
      if (args.stripeSubscriptionId && args.stripe) {
        subscriptions.set(args.stripeSubscriptionId, { id: args.stripeSubscriptionId, ...args.stripe });
      }
      return tenant;
    }
    async function seedReferral(args: {
      referrerSlug: string | null;
      createdTenantId: string;
      settled?: Date | null;
    }) {
      seq++;
      return prismaUnsafe.signupRequest.create({
        data: {
          email: `ref-${seq}@example.com`,
          companyName: `Referred ${seq}`,
          passwordHash: "hash",
          tokenHash: `token-${seq}`,
          homeMarket: "Austin, TX",
          referrerSlug: args.referrerSlug,
          rewardSettledAt: args.settled ?? null,
          expiresAt: days(NOW, 30),
          // Distinct and increasing with call order, so findMany's
          // orderBy: consumedAt asc is deterministic across runs.
          consumedAt: new Date(NOW.getTime() + seq * 1000),
          createdTenantId: args.createdTenantId,
        },
      });
    }
    const trialing = (end: Date) => ({ status: "trialing", trial_end: seconds(end) });

    const signedUp = new Date("2026-09-25T00:00:00Z");
    const endsSoon = days(NOW, 20);

    // 1. Founder on a trialing subscription: Stripe owns the trial end.
    const onSub = await seedTenant({
      slug: "on-sub",
      createdAt: signedUp,
      status: "ACTIVE",
      trialEndsAt: endsSoon,
      stripeSubscriptionId: "sub_on-sub",
      subscriptionTrialEnd: endsSoon,
      stripe: trialing(endsSoon),
    });
    const created1 = await seedTenant({ slug: "created-1", createdAt: NOW, status: "TRIALING", trialEndsAt: days(NOW, 90) });
    const referral1 = await seedReferral({ referrerSlug: "on-sub", createdTenantId: created1.id });

    // 2. Trialing founder with no subscription.
    const trialer = await seedTenant({ slug: "trialer", createdAt: signedUp, status: "TRIALING", trialEndsAt: endsSoon });
    const created2 = await seedTenant({ slug: "created-2", createdAt: NOW, status: "TRIALING", trialEndsAt: days(NOW, 90) });
    const referral2 = await seedReferral({ referrerSlug: "trialer", createdTenantId: created2.id });

    // 3. Stripe says the subscription is paying already.
    const paying = await seedTenant({
      slug: "paying",
      createdAt: signedUp,
      status: "ACTIVE",
      trialEndsAt: endsSoon,
      stripeSubscriptionId: "sub_paying",
      subscriptionTrialEnd: endsSoon,
      stripe: { status: "active", trial_end: null },
    });
    const created3 = await seedTenant({ slug: "created-3", createdAt: NOW, status: "TRIALING", trialEndsAt: days(NOW, 90) });
    const referral3 = await seedReferral({ referrerSlug: "paying", createdTenantId: created3.id });

    // 4. Cap: Stripe trial_end is already createdAt + 365 days.
    const capped = await seedTenant({
      slug: "capped",
      createdAt: signedUp,
      status: "ACTIVE",
      trialEndsAt: days(signedUp, 365),
      stripeSubscriptionId: "sub_capped",
      subscriptionTrialEnd: days(signedUp, 365),
      stripe: trialing(days(signedUp, 365)),
    });
    const created4 = await seedTenant({ slug: "created-4", createdAt: NOW, status: "TRIALING", trialEndsAt: days(NOW, 90) });
    const referral4 = await seedReferral({ referrerSlug: "capped", createdTenantId: created4.id });

    // 5. update throws once.
    const flaky = await seedTenant({
      slug: "flaky",
      createdAt: signedUp,
      status: "ACTIVE",
      trialEndsAt: endsSoon,
      stripeSubscriptionId: "sub_flaky",
      subscriptionTrialEnd: endsSoon,
      stripe: trialing(endsSoon),
    });
    const created5 = await seedTenant({ slug: "created-5", createdAt: NOW, status: "TRIALING", trialEndsAt: days(NOW, 90) });
    const referral5 = await seedReferral({ referrerSlug: "flaky", createdTenantId: created5.id });

    // 6. Unknown referrer slug.
    const created6 = await seedTenant({ slug: "created-6", createdAt: NOW, status: "TRIALING", trialEndsAt: days(NOW, 90) });
    const referral6 = await seedReferral({ referrerSlug: "no-such-slug", createdTenantId: created6.id });

    // 7. Already settled referral: never read.
    const created7 = await seedTenant({ slug: "created-7", createdAt: NOW, status: "TRIALING", trialEndsAt: days(NOW, 90) });
    await seedReferral({ referrerSlug: "on-sub", createdTenantId: created7.id, settled: days(NOW, -1) });

    failNextUpdate.add("sub_flaky");

    await t.test("first run settles or grants everything readable", async () => {
      const result = await run(NOW);
      assert.deepEqual(result, { open: 6, granted: 2, failed: 1 });

      const movedOnSub = days(endsSoon, 30);
      assert.deepEqual(
        updates.filter((u) => u.id === "sub_on-sub"),
        [{ id: "sub_on-sub", trialEnd: seconds(movedOnSub), key: `pe-founding-referral:${referral1.id}:${seconds(movedOnSub)}` }],
      );
      const onSubRow = await prismaUnsafe.tenant.findUnique({ where: { id: onSub.id } });
      assert.equal(onSubRow?.trialEndsAt?.getTime(), seconds(movedOnSub) * 1000);
      assert.equal(onSubRow?.currentPeriodEnd?.getTime(), seconds(movedOnSub) * 1000);
      assert.equal(onSubRow?.subscriptionTrialEnd?.getTime(), seconds(movedOnSub) * 1000);
      const ref1 = await prismaUnsafe.signupRequest.findUnique({ where: { id: referral1.id } });
      assert.ok(ref1?.rewardSettledAt);

      const trialerRow = await prismaUnsafe.tenant.findUnique({ where: { id: trialer.id } });
      assert.equal(trialerRow?.trialEndsAt?.getTime(), days(endsSoon, 30).getTime());
      const ref2 = await prismaUnsafe.signupRequest.findUnique({ where: { id: referral2.id } });
      assert.ok(ref2?.rewardSettledAt);
      assert.ok(!retrieved.includes("sub_trialer"), "no subscription, no Stripe call");

      const payingRow = await prismaUnsafe.tenant.findUnique({ where: { id: paying.id } });
      assert.equal(payingRow?.trialEndsAt?.getTime(), endsSoon.getTime(), "not moved: already paying");
      const ref3 = await prismaUnsafe.signupRequest.findUnique({ where: { id: referral3.id } });
      assert.ok(ref3?.rewardSettledAt);

      const cappedRow = await prismaUnsafe.tenant.findUnique({ where: { id: capped.id } });
      assert.equal(cappedRow?.trialEndsAt?.getTime(), days(signedUp, 365).getTime(), "not moved: already at the cap");
      const ref4 = await prismaUnsafe.signupRequest.findUnique({ where: { id: referral4.id } });
      assert.ok(ref4?.rewardSettledAt);
      assert.ok(!updates.some((u) => u.id === "sub_capped"));

      const flakyRow = await prismaUnsafe.tenant.findUnique({ where: { id: flaky.id } });
      assert.equal(flakyRow?.trialEndsAt?.getTime(), endsSoon.getTime(), "unchanged: update threw");
      const ref5 = await prismaUnsafe.signupRequest.findUnique({ where: { id: referral5.id } });
      assert.equal(ref5?.rewardSettledAt, null, "still open for tomorrow");

      const ref6 = await prismaUnsafe.signupRequest.findUnique({ where: { id: referral6.id } });
      assert.ok(ref6?.rewardSettledAt, "unknown referrer settled");

      assert.equal(
        retrieved.filter((id) => id === "sub_on-sub").length,
        1,
        "the settled referral to the same founder is never read",
      );

      // Only the two months granted are emailed, each naming its new date.
      assert.deepEqual(
        takeNotified(),
        byTenant([
          { tenantId: onSub.id, freeUntil: seconds(movedOnSub) * 1000, referredTenantId: created1.id },
          { tenantId: trialer.id, freeUntil: days(endsSoon, 30).getTime(), referredTenantId: created2.id },
        ]),
      );
    });

    await t.test("a second run settles nothing already settled, and grants the retried referral", async () => {
      const result = await run(NOW);
      assert.deepEqual(result, { open: 1, granted: 1, failed: 0 });
      const movedFlaky = days(endsSoon, 30);
      assert.deepEqual(updates.at(-1), {
        id: "sub_flaky",
        trialEnd: seconds(movedFlaky),
        key: `pe-founding-referral:${referral5.id}:${seconds(movedFlaky)}`,
      });
      const flakyRow = await prismaUnsafe.tenant.findUnique({ where: { id: flaky.id } });
      assert.equal(flakyRow?.trialEndsAt?.getTime(), seconds(movedFlaky) * 1000);
      const ref5 = await prismaUnsafe.signupRequest.findUnique({ where: { id: referral5.id } });
      assert.ok(ref5?.rewardSettledAt);
      assert.deepEqual(takeNotified(), [
        { tenantId: flaky.id, freeUntil: seconds(movedFlaky) * 1000, referredTenantId: created5.id },
      ]);
    });

    await t.test("a third run has nothing open", async () => {
      const result = await run(NOW);
      assert.deepEqual(result, { open: 0, granted: 0, failed: 0 });
      assert.deepEqual(takeNotified(), []);
    });

    await t.test("the pass is off unless the flag is exactly 1", () => {
      assert.equal(foundingReferralPassEnabled({}), false);
      assert.equal(foundingReferralPassEnabled({ FOUNDING_REFERRAL_PASS_ENABLED: "true" }), false);
      assert.equal(foundingReferralPassEnabled({ FOUNDING_REFERRAL_PASS_ENABLED: "0" }), false);
      assert.equal(foundingReferralPassEnabled({ FOUNDING_REFERRAL_PASS_ENABLED: "1" }), true);
    });

    await t.test("while the pass is off, the cron only counts what is waiting", async () => {
      const created8 = await seedTenant({ slug: "created-8", createdAt: NOW, status: "TRIALING", trialEndsAt: days(NOW, 90) });
      await seedReferral({ referrerSlug: "on-sub", createdTenantId: created8.id });
      const before = { retrieved: retrieved.length, updates: updates.length };
      assert.equal(await countOpenFoundingReferrals(), 1);
      assert.deepEqual({ retrieved: retrieved.length, updates: updates.length }, before, "no Stripe call");
      assert.deepEqual(takeNotified(), []);
    });

    await t.test("the cron route asks the flag before it runs the pass", () => {
      const route = readFileSync("app/api/cron/trial-expiry/route.ts", "utf8");
      assert.match(route, /foundingReferralPassEnabled\(\)\s*\?\s*await settleFoundingReferrals\(/);
      assert.match(route, /:\s*\{ paused: true, open: await countOpenFoundingReferrals\(\) \}/);
    });
  } finally {
    await db.stop();
  }
});

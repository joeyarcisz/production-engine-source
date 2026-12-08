/**
 * Founders who chose a plan during their free period, against a real Postgres
 * and a fake Stripe.
 *
 * Checkout carries the remaining trial into the subscription, so such a
 * founder is ACTIVE on a `trialing` subscription and the trial-expiry sweep
 * never reads them. extendFoundingSubscriptionTrials keeps "free until a
 * client pays you" for them by moving the Stripe trial end. This proves it
 * picks the right workspaces, reads the date from Stripe, moves only a trial
 * that is owed, keeps the row in step, tells a Studio founder's owners, stops
 * at a year, and survives one workspace failing.
 *
 * THE CLOCK IS FIXED and no request leaves the process: Stripe is a fake that
 * records every retrieve and update.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-20T12:00:00Z");
const days = (from: Date, n: number) => new Date(from.getTime() + n * DAY);
const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

test("founding subscription trials", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { extendFoundingSubscriptionTrials } = await import(
      "../../lib/billing/founding-subscription-trials"
    );

    const subscriptions = new Map<string, Record<string, unknown>>();
    const retrieved: string[] = [];
    const updates: { id: string; trialEnd: number; key: string }[] = [];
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
          updates.push({ id, trialEnd: params.trial_end, key: options.idempotencyKey });
          const subscription = subscriptions.get(id);
          if (subscription) subscription.trial_end = params.trial_end;
          return subscription;
        },
      },
    };
    const sent: { workspaceName: string; endsOn: string; recipients: string[] }[] = [];
    const run = (now: Date) =>
      extendFoundingSubscriptionTrials(now, () => fakeStripe, {
        sendExtended: async (args) => {
          sent.push(args);
          return { id: "test-send" } as never;
        },
      });

    /** A workspace on a subscription, as the webhook's sync leaves it. */
    async function seed(args: {
      slug: string;
      createdAt: Date;
      periodEnd: Date;
      /** What Stripe holds for it; omitted means Stripe has no such subscription. */
      stripe?: Record<string, unknown>;
      /** Defaults to the schema's STUDIO, which is the Producer plan. */
      planTier?: "PRODUCTION";
    }) {
      const subscriptionId = `sub_${args.slug}`;
      const tenant = await prismaUnsafe.tenant.create({
        data: {
          slug: args.slug,
          name: `${args.slug} films`,
          createdAt: args.createdAt,
          status: "ACTIVE",
          trialEndsAt: args.periodEnd,
          currentPeriodEnd: args.periodEnd,
          stripeCustomerId: `cus_${args.slug}`,
          stripeSubscriptionId: subscriptionId,
          ...(args.planTier ? { planTier: args.planTier } : {}),
        },
      });
      await prismaUnsafe.membership.create({
        data: {
          tenantId: tenant.id,
          clerkUserId: `user_${args.slug}`,
          email: `owner@${args.slug}.test`,
          role: "OWNER",
        },
      });
      if (args.stripe) subscriptions.set(subscriptionId, { id: subscriptionId, ...args.stripe });
      return tenant;
    }
    const trialing = (end: Date) => ({ status: "trialing", trial_end: seconds(end) });

    const signedUp = new Date("2026-09-25T00:00:00Z");
    const endsSoon = days(NOW, 5);
    const due = await seed({
      slug: "due",
      createdAt: signedUp,
      periodEnd: endsSoon,
      stripe: trialing(endsSoon),
      planTier: "PRODUCTION",
    });
    const notYet = await seed({
      slug: "not-yet",
      createdAt: signedUp,
      periodEnd: days(NOW, 9),
      stripe: trialing(days(NOW, 9)),
    });
    await seed({
      slug: "paying",
      createdAt: signedUp,
      periodEnd: days(NOW, 3),
      stripe: { status: "active", trial_end: null },
    });
    await seed({
      slug: "canceling",
      createdAt: signedUp,
      periodEnd: endsSoon,
      stripe: { ...trialing(endsSoon), cancel_at_period_end: true },
    });
    const paidClient = await seed({
      slug: "paid-client",
      createdAt: signedUp,
      periodEnd: endsSoon,
      stripe: trialing(endsSoon),
    });
    const beforeFounding = await seed({
      slug: "before-founding",
      createdAt: new Date("2026-08-01T00:00:00Z"),
      periodEnd: endsSoon,
      stripe: trialing(endsSoon),
    });
    await seed({ slug: "missing", createdAt: signedUp, periodEnd: endsSoon });

    // A client paid an invoice in this one, so its free run is over.
    const client = await prismaUnsafe.client.create({ data: { tenantId: paidClient.id, name: "Bluebonnet" } });
    const contact = await prismaUnsafe.contact.create({ data: { tenantId: paidClient.id, name: "Dana Ruiz" } });
    const project = await prismaUnsafe.project.create({
      data: { tenantId: paidClient.id, name: "Brand film", status: "ACTIVE", clientId: client.id },
    });
    await prismaUnsafe.clientInvoice.create({
      data: {
        tenantId: paidClient.id,
        number: "INV-1",
        projectId: project.id,
        contactId: contact.id,
        currency: "USD",
        subtotalCents: 100_000,
        taxCents: 0,
        totalCents: 100_000,
        status: "paid",
        paidAt: days(NOW, -2),
      },
    });

    await t.test("an owed trial moves a month on Stripe, and the row follows", async () => {
      const result = await run(NOW);
      // Inside the 8-day window: due, paying, canceling, paid-client, missing.
      // not-yet is 9 days out and before-founding predates the offer.
      assert.deepEqual(result, { candidates: 5, extended: 1, failed: 1 });

      const moved = days(endsSoon, 30);
      assert.deepEqual(updates, [
        { id: "sub_due", trialEnd: seconds(moved), key: `pe-founding-trial:sub_due:${seconds(moved)}` },
      ]);
      const row = await prismaUnsafe.tenant.findUnique({ where: { id: due.id } });
      assert.equal(row?.status, "ACTIVE");
      assert.equal(row?.trialEndsAt?.getTime(), seconds(moved) * 1000);
      assert.equal(row?.currentPeriodEnd?.getTime(), seconds(moved) * 1000);
      assert.equal(row?.subscriptionTrialEnd?.getTime(), seconds(moved) * 1000, "the AI ceiling reads this");
    });

    await t.test("a Studio founder's owners hear about the free month", async () => {
      assert.deepEqual(sent, [
        { workspaceName: "due films", endsOn: "January 24, 2027", recipients: ["owner@due.test"] },
      ]);
    });

    await t.test("Stripe is only asked about founders no client has paid", async () => {
      assert.ok(!retrieved.includes(`sub_${notYet.slug}`), "outside the window");
      assert.ok(!retrieved.includes(`sub_${beforeFounding.slug}`), "not a founding workspace");
      assert.ok(!retrieved.includes(`sub_${paidClient.slug}`), "a client has paid");
      for (const slug of ["paying", "canceling", "missing"]) {
        assert.ok(retrieved.includes(`sub_${slug}`), slug);
      }
    });

    await t.test("a second run the same night moves nothing", async () => {
      const result = await run(NOW);
      assert.equal(result.extended, 0);
      assert.equal(updates.length, 1);
      assert.equal(sent.length, 1, "no second email");
    });

    await t.test("the free run stops a year after signup", async () => {
      const capSignup = new Date("2026-09-26T00:00:00Z");
      const lastEnd = days(capSignup, 359);
      const capped = await seed({ slug: "capped", createdAt: capSignup, periodEnd: lastEnd, stripe: trialing(lastEnd) });
      const later = days(lastEnd, -5);
      const result = await run(later);
      assert.equal(result.extended, 1, JSON.stringify(result));
      const cap = days(capSignup, 365);
      assert.deepEqual(updates.at(-1), {
        id: "sub_capped",
        trialEnd: seconds(cap),
        key: `pe-founding-trial:sub_capped:${seconds(cap)}`,
      });
      const row = await prismaUnsafe.tenant.findUnique({ where: { id: capped.id } });
      assert.equal(row?.trialEndsAt?.getTime(), cap.getTime());
      // Producer: moved on Stripe, but the Studio email would misstate its plan.
      assert.equal(sent.length, 1, "a Producer founder is moved without the Studio email");
    });
  } finally {
    await db.stop();
  }
});

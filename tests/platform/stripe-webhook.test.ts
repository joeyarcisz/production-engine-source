/**
 * Stripe billing core (plan S7), idempotent webhook processing + tenant
 * status transitions, run against a real Postgres (shared ephemeral-db
 * helper). Auth-independent by design: the webhook is a PUBLIC route
 * (Stripe → server), Tenant is [ROOT] and StripeEvent is [PLATFORM], so no
 * tenant context is needed: the scoped client passes both through.
 *
 * Also exercises the route handler end-to-end with REAL signature
 * verification via stripe.webhooks.generateTestHeaderString.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

function makeEvent(id: string, type: string, object: Record<string, unknown>) {
  return { id, type, data: { object } };
}

test("stripe billing core", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  // Point the lazy lib/prisma singleton at the ephemeral DB BEFORE first query.
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    // Imports INSIDE try: if they throw (module missing during TDD RED), the
    // finally still stops the pglite server so the test process can exit.
    const { prisma } = await import("../../lib/prisma");
    const { processStripeEvent } = await import("../../lib/billing/stripe-webhook");
    process.env.STRIPE_PRICE_EXTRA_OPERATOR_MONTHLY = "price_extra_m";

    // Seed: plan tiers with Stripe price ids + one tenant.
    await prisma.planTier.create({
      data: {
        key: "STUDIO",
        name: "Studio",
        priceMonthlyCents: 9900,
        priceYearlyCents: 99000,
        seatLimit: 2,
        activeProjectLimit: 5,
        stripePriceIdMonthly: "price_studio_m",
      },
    });
    await prisma.planTier.create({
      data: {
        key: "PRODUCTION",
        name: "Production Company",
        priceMonthlyCents: 29900,
        priceYearlyCents: 299000,
        seatLimit: 5,
        stripePriceIdMonthly: "price_prod_m",
      },
    });
    const tenant = await prisma.tenant.create({
      data: { slug: "acme", name: "Acme Films" },
    });

    await t.test("checkout.session.completed activates the tenant", async () => {
      const result = await processStripeEvent(
        makeEvent("evt_checkout_1", "checkout.session.completed", {
          client_reference_id: tenant.id,
          customer: "cus_123",
          subscription: "sub_123",
          payment_status: "paid",
          metadata: {
            productionEngineTenantId: tenant.id,
            planTierKey: "PRODUCTION",
            priceId: "price_prod_m",
          },
        })
      );
      assert.deepEqual(
        { duplicate: result.duplicate, handled: result.handled },
        { duplicate: false, handled: true }
      );
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.equal(after?.status, "ACTIVE");
      assert.equal(after?.planTier, "PRODUCTION");
      assert.equal(after?.stripeCustomerId, "cus_123");
      assert.equal(after?.stripeSubscriptionId, "sub_123");
      const row = await prisma.stripeEvent.findUnique({ where: { id: "evt_checkout_1" } });
      assert.ok(row?.processedAt, "event stamped processedAt");
    });

    await t.test("checkout completion without payment does not activate", async () => {
      await prisma.tenant.update({ where: { id: tenant.id }, data: { status: "CANCELED" } });
      await processStripeEvent(
        makeEvent("evt_checkout_unpaid", "checkout.session.completed", {
          client_reference_id: tenant.id,
          customer: "cus_123",
          subscription: "sub_123",
          payment_status: "unpaid",
          metadata: {
            productionEngineTenantId: tenant.id,
            priceId: "price_prod_m",
          },
        }),
      );
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.equal(after?.status, "CANCELED");
      assert.equal(after?.planTier, "PRODUCTION");
    });

    await t.test("replaying the same event id is a no-op", async () => {
      // Put the tenant in a different state; the replay must NOT re-apply.
      await prisma.tenant.update({ where: { id: tenant.id }, data: { status: "PAST_DUE" } });
      const result = await processStripeEvent(
        makeEvent("evt_checkout_1", "checkout.session.completed", {
          client_reference_id: tenant.id,
          metadata: { planTierKey: "STUDIO" },
        })
      );
      assert.equal(result.duplicate, true);
      assert.equal(result.handled, false);
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.equal(after?.status, "PAST_DUE", "replay must not re-apply the transition");
      assert.equal(after?.planTier, "PRODUCTION");
      assert.equal(await prisma.stripeEvent.count({ where: { id: "evt_checkout_1" } }), 1);
    });

    await t.test("subscription.updated maps status, price→tier, period end", async () => {
      const periodEnd = 1780000000;
      await processStripeEvent(
        makeEvent("evt_sub_1", "customer.subscription.updated", {
          id: "sub_123",
          customer: "cus_123",
          status: "past_due",
          current_period_end: periodEnd,
          metadata: { productionEngineTenantId: tenant.id },
          items: {
            data: [
              { price: { id: "price_studio_m" }, quantity: 1 },
              { price: { id: "price_extra_m" }, quantity: 2 },
            ],
          },
        })
      );
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.equal(after?.status, "PAST_DUE");
      assert.equal(after?.planTier, "STUDIO");
      assert.equal(after?.extraSeatCount, 2);
      assert.equal(after?.currentPeriodEnd?.getTime(), periodEnd * 1000);
    });

    await t.test("subscription.updated with unpaid status suspends", async () => {
      await processStripeEvent(
        makeEvent("evt_sub_2", "customer.subscription.updated", {
          id: "sub_123",
          customer: "cus_123",
          status: "unpaid",
        })
      );
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.equal(after?.status, "SUSPENDED");
    });

    await t.test("subscription.deleted lands the workspace on Free", async () => {
      await processStripeEvent(
        makeEvent("evt_sub_3", "customer.subscription.deleted", { id: "sub_123" })
      );
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      // Free, not read-only: a spot was open. Status and plan move together.
      assert.equal(after?.status, "FREE");
      assert.equal(after?.planTier, "FREE");
    });

    await t.test("invoice.payment_failed marks past due", async () => {
      await prisma.tenant.update({ where: { id: tenant.id }, data: { status: "ACTIVE" } });
      await processStripeEvent(
        makeEvent("evt_inv_1", "invoice.payment_failed", { customer: "cus_123" })
      );
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.equal(after?.status, "PAST_DUE");
    });

    await t.test("invoice.paid restores active access", async () => {
      await processStripeEvent(
        makeEvent("evt_inv_paid_1", "invoice.paid", {
          customer: "cus_123",
          subscription: "sub_123",
        }),
      );
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.equal(after?.status, "ACTIVE");
    });

    await t.test("unknown event types are recorded but not handled", async () => {
      const result = await processStripeEvent(
        makeEvent("evt_misc_1", "payment_method.attached", { id: "pm_1" })
      );
      assert.equal(result.handled, false);
      assert.equal(result.duplicate, false);
      const row = await prisma.stripeEvent.findUnique({ where: { id: "evt_misc_1" } });
      assert.ok(row?.processedAt, "recorded as seen");
    });

    await t.test("events for not-yet-created tenants remain retryable", async () => {
      await assert.rejects(
        processStripeEvent(makeEvent("evt_ghost_1", "checkout.session.completed", {
          client_reference_id: "t_does_not_exist",
          payment_status: "paid",
          metadata: { productionEngineTenantId: "t_does_not_exist" },
        })),
        /not available yet/,
      );
      const recorded = await prisma.stripeEvent.findUnique({ where: { id: "evt_ghost_1" } });
      assert.equal(recorded?.processedAt, null);
    });

    // Everything below is the ordering and double-sale hardening. Stripe does
    // not deliver events in order and stops retrying after about three days,
    // so state is read back from Stripe and a payload is only the trigger.
    await t.test("a late delete for a replaced subscription cannot cancel a payer", async () => {
      await prisma.tenant.update({
        where: { id: tenant.id },
        data: { status: "ACTIVE", stripeSubscriptionId: "sub_new" },
      });
      const result = await processStripeEvent(
        makeEvent("evt_stale_delete", "customer.subscription.deleted", {
          id: "sub_old",
          status: "canceled",
          metadata: { productionEngineTenantId: tenant.id },
        }),
      );
      assert.equal(result.handled, false);
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.equal(after?.status, "ACTIVE");
      assert.equal(after?.stripeSubscriptionId, "sub_new");
    });

    await t.test("an invoice for another subscription is ignored", async () => {
      await processStripeEvent(
        makeEvent("evt_inv_foreign", "invoice.payment_failed", {
          customer: "cus_123",
          subscription: "sub_old",
        }),
      );
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.equal(after?.status, "ACTIVE");
    });

    await t.test("a paid one-off invoice does not reopen a canceled workspace", async () => {
      await prisma.tenant.update({ where: { id: tenant.id }, data: { status: "CANCELED" } });
      await processStripeEvent(
        makeEvent("evt_inv_oneoff", "invoice.paid", {
          customer: "cus_123",
          billing_reason: "manual",
        }),
      );
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.equal(after?.status, "CANCELED");
    });

    await t.test("with a Stripe client, a stale payload loses to live Stripe state", async () => {
      await prisma.tenant.update({
        where: { id: tenant.id },
        data: { status: "ACTIVE", stripeSubscriptionId: "sub_new" },
      });
      const listed: string[] = [];
      const stripe = {
        subscriptions: {
          list: async ({ customer }: { customer: string }) => {
            listed.push(customer);
            return {
              data: [
                { id: "sub_old", status: "canceled", created: 1, items: { data: [] } },
                {
                  id: "sub_new",
                  status: "active",
                  created: 2,
                  items: { data: [{ price: { id: "price_studio_m" }, quantity: 1, current_period_end: 1900000000 }] },
                },
              ],
            };
          },
        },
      };
      // The payload claims past_due; Stripe says active. Stripe wins.
      await processStripeEvent(
        makeEvent("evt_out_of_order", "customer.subscription.updated", {
          id: "sub_new",
          customer: "cus_123",
          status: "past_due",
        }),
        stripe,
      );
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.deepEqual(listed, ["cus_123"]);
      assert.equal(after?.status, "ACTIVE");
      assert.equal(after?.stripeSubscriptionId, "sub_new");
      assert.equal(after?.planTier, "STUDIO");
    });

    await t.test("a Stripe outage writes nothing and leaves the event retryable", async () => {
      const stripe = {
        subscriptions: {
          list: async () => {
            throw new Error("stripe is down");
          },
        },
      };
      await assert.rejects(
        processStripeEvent(
          makeEvent("evt_outage", "customer.subscription.deleted", { id: "sub_new", customer: "cus_123" }),
          stripe,
        ),
      );
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.equal(after?.status, "ACTIVE");
      const row = await prisma.stripeEvent.findUnique({ where: { id: "evt_outage" } });
      assert.equal(row?.processedAt, null);
    });

    await t.test("a failed delayed payment for an abandoned attempt cannot touch a payer", async () => {
      await prisma.tenant.update({
        where: { id: tenant.id },
        data: { status: "ACTIVE", stripeSubscriptionId: "sub_new" },
      });
      const result = await processStripeEvent(
        makeEvent("evt_async_fail_stale", "checkout.session.async_payment_failed", {
          client_reference_id: tenant.id,
          customer: "cus_123",
          subscription: "sub_abandoned",
          payment_status: "unpaid",
        }),
      );
      assert.equal(result.handled, false);
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.equal(after?.status, "ACTIVE");
      assert.equal(after?.stripeSubscriptionId, "sub_new");
    });

    await t.test("an unfinished first payment never moves a free trial", async () => {
      const { syncTenantBilling } = await import("../../lib/billing/subscription-sync");
      const trial = await prisma.tenant.create({
        data: { slug: "trial-inc", name: "Trial Inc", status: "TRIALING", stripeCustomerId: "cus_inc" },
      });
      const outcome = await syncTenantBilling(trial.id, {
        subscriptions: { list: async () => ({ data: [{ id: "sub_inc", status: "incomplete", created: 9 }] }) },
      });
      assert.equal(outcome.synced, false);
      const after = await prisma.tenant.findUnique({ where: { id: trial.id } });
      assert.equal(after?.status, "TRIALING");
      assert.equal(after?.stripeSubscriptionId, null);
    });

    await t.test("a customer with no subscriptions is left exactly as it was", async () => {
      const { syncTenantBilling } = await import("../../lib/billing/subscription-sync");
      const trial = await prisma.tenant.create({
        data: { slug: "trial-co", name: "Trial Co", status: "TRIALING", stripeCustomerId: "cus_trial" },
      });
      const outcome = await syncTenantBilling(trial.id, {
        subscriptions: { list: async () => ({ data: [] }) },
      });
      assert.deepEqual(outcome, { synced: false, reason: "no_subscription" });
      const after = await prisma.tenant.findUnique({ where: { id: trial.id } });
      assert.equal(after?.status, "TRIALING");
    });

    await t.test("checkout refuses a second subscription Stripe knows about and heals the row", async () => {
      const { assertNoSubscriptionInFlight, BillingConflictError } = await import(
        "../../lib/billing/checkout"
      );
      const unsynced = await prisma.tenant.create({
        data: { slug: "unsynced", name: "Unsynced", status: "TRIALING", stripeCustomerId: "cus_unsynced" },
      });
      const stripe = {
        subscriptions: {
          list: async () => ({ data: [{ id: "sub_paid", status: "active", created: 5, items: { data: [] } }] }),
        },
        checkout: { sessions: { list: async () => ({ data: [] }), expire: async () => ({}) } },
      };
      await assert.rejects(
        assertNoSubscriptionInFlight(stripe as never, unsynced.id, "cus_unsynced"),
        BillingConflictError,
      );
      const after = await prisma.tenant.findUnique({ where: { id: unsynced.id } });
      assert.equal(after?.status, "ACTIVE");
      assert.equal(after?.stripeSubscriptionId, "sub_paid");
    });

    await t.test("checkout expires an older open Checkout page before opening another", async () => {
      const { assertNoSubscriptionInFlight } = await import("../../lib/billing/checkout");
      const expired: string[] = [];
      const stripe = {
        subscriptions: { list: async () => ({ data: [{ id: "sub_dead", status: "canceled" }] }) },
        checkout: {
          sessions: {
            list: async () => ({ data: [{ id: "cs_tab_one" }] }),
            expire: async (id: string) => {
              expired.push(id);
              return {};
            },
          },
        },
      };
      await assertNoSubscriptionInFlight(stripe as never, tenant.id, "cus_123");
      assert.deepEqual(expired, ["cs_tab_one"]);
    });

    await t.test("a paid plan invoice grants its month of AI credits, once", async () => {
      const payer = await prisma.tenant.create({
        data: {
          slug: "credits-co",
          name: "Credits Co",
          status: "ACTIVE",
          stripeCustomerId: "cus_credits",
          stripeSubscriptionId: "sub_credits",
        },
      });
      const now = Math.floor(Date.now() / 1000);
      const invoice = (id: string, amountPaid: number) => ({
        id,
        customer: "cus_credits",
        subscription: "sub_credits",
        billing_reason: "subscription_cycle",
        amount_paid: amountPaid,
        lines: {
          data: [
            // An extra seat is not a plan and grants nothing.
            { pricing: { price_details: { price: "price_extra_m" } }, period: { start: now, end: now + 30 * 86_400 } },
            { pricing: { price_details: { price: "price_studio_m" } }, period: { start: now, end: now + 30 * 86_400 } },
          ],
        },
      });
      const balance = async () =>
        (await prisma.tenant.findUniqueOrThrow({ where: { id: payer.id } })).aiCreditMicroCents;

      await processStripeEvent(makeEvent("evt_credit_free", "invoice.paid", invoice("in_free", 0)));
      assert.equal(await balance(), 0, "a $0 invoice grants nothing");

      await processStripeEvent(makeEvent("evt_credit_1", "invoice.paid", invoice("in_paid", 14_900)));
      // STUDIO is the Producer plan: 40 credits of $1.
      assert.equal(await balance(), 40 * 100_000);
      // The same invoice under a new event id, as a Stripe retry can arrive.
      await processStripeEvent(makeEvent("evt_credit_2", "invoice.paid", invoice("in_paid", 14_900)));
      assert.equal(await balance(), 40 * 100_000);
      // A failed payment grants nothing.
      await processStripeEvent(makeEvent("evt_credit_3", "invoice.payment_failed", invoice("in_failed", 14_900)));
      assert.equal(await balance(), 40 * 100_000);
    });

    await t.test("a dispute freezes unspent credits and a won dispute returns them", async () => {
      const balance = async () =>
        (await prisma.tenant.findFirstOrThrow({ where: { slug: "credits-co" } })).aiCreditMicroCents;
      const held = await balance();
      assert.ok(held > 0);

      // The dispute names its charge, not its customer: read back from Stripe.
      const reader = {
        subscriptions: { list: async () => ({ data: [] }) },
        charges: { retrieve: async () => ({ id: "ch_1", customer: "cus_credits" }) },
      };
      const created = await processStripeEvent(
        makeEvent("evt_dispute_1", "charge.dispute.created", { id: "dp_1", charge: "ch_1", status: "needs_response" }),
        reader,
      );
      assert.equal(created.handled, true);
      assert.equal(await balance(), 0);

      const lost = await processStripeEvent(
        makeEvent("evt_dispute_lost", "charge.dispute.closed", {
          id: "dp_2",
          charge: { id: "ch_2", customer: "cus_credits" },
          status: "lost",
        }),
      );
      assert.equal(lost.handled, true);
      assert.equal(await balance(), 0);

      await processStripeEvent(
        makeEvent("evt_dispute_won", "charge.dispute.closed", { id: "dp_1", charge: "ch_1", status: "won" }),
        reader,
      );
      assert.equal(await balance(), held);
    });

    await t.test("a refund takes back credits worth what was refunded, once per step", async () => {
      const balance = async () =>
        (await prisma.tenant.findFirstOrThrow({ where: { slug: "credits-co" } })).aiCreditMicroCents;
      const start = await balance();
      assert.ok(start >= 25 * 100_000);
      const refund = (eventId: string, total: number) =>
        processStripeEvent(
          makeEvent(eventId, "charge.refunded", { id: "ch_refund", customer: "cus_credits", amount_refunded: total }),
        );
      assert.equal((await refund("evt_refund_1", 1_000)).handled, true);
      assert.equal(await balance(), start - 10 * 100_000);
      // The same running total under a new event id takes nothing more.
      await refund("evt_refund_1b", 1_000);
      assert.equal(await balance(), start - 10 * 100_000);
      // A second partial refund takes only its own $15.
      await refund("evt_refund_2", 2_500);
      assert.equal(await balance(), start - 25 * 100_000);
      // A guest payment's refund belongs to no workspace.
      const guest = await processStripeEvent(
        makeEvent("evt_refund_guest", "charge.refunded", { id: "ch_guest", customer: null, amount_refunded: 1_000 }),
      );
      assert.equal(guest.handled, false);
    });

    await t.test("a dispute whose charge cannot be read fails, so Stripe retries it", async () => {
      await assert.rejects(
        processStripeEvent(
          makeEvent("evt_dispute_unread", "charge.dispute.created", { id: "dp_9", charge: "ch_9", status: "needs_response" }),
        ),
      );
      const row = await prisma.stripeEvent.findUnique({ where: { id: "evt_dispute_unread" } });
      assert.equal(row?.processedAt, null, "the event stays retryable");
    });

    const packSession = (tenantId: string, customer: string, overrides: Record<string, unknown> = {}) => ({
      id: `cs_${customer}`,
      mode: "payment",
      client_reference_id: tenantId,
      customer,
      payment_intent: `pi_${customer}`,
      payment_status: "paid",
      currency: "usd",
      amount_total: 1_000,
      metadata: { productionEngineTenantId: tenantId, kind: "ai_credit_pack", creditPackId: "credits_4" },
      ...overrides,
    });

    await t.test("a paid credit pack grants its credits once and never touches the plan", async () => {
      const buyer = await prisma.tenant.create({
        data: { slug: "pack-buyer", name: "Pack Buyer", status: "TRIALING", stripeCustomerId: "cus_pack" },
      });
      const read = () => prisma.tenant.findUniqueOrThrow({ where: { id: buyer.id } });

      const result = await processStripeEvent(
        makeEvent("evt_pack_1", "checkout.session.completed", packSession(buyer.id, "cus_pack")),
      );
      assert.equal(result.handled, true);
      const after = await read();
      assert.equal(after.aiCreditMicroCents, 4 * 100_000);
      // A pack buys credits, not a plan: the trial stays a trial.
      assert.equal(after.status, "TRIALING");
      assert.equal(after.stripeSubscriptionId, null);
      assert.equal(after.planTier, buyer.planTier);

      // The delayed-payment event for the same payment grants nothing more.
      await processStripeEvent(
        makeEvent("evt_pack_1b", "checkout.session.async_payment_succeeded", packSession(buyer.id, "cus_pack")),
      );
      assert.equal((await read()).aiCreditMicroCents, 4 * 100_000);

      const { getCreditSummary } = await import("../../lib/billing/credit-summary");
      const summary = await getCreditSummary(buyer.id);
      assert.equal(summary?.balanceCredits, 4);
      assert.equal(summary?.canBuy, true);
      assert.equal(summary?.includedCreditsPerMonth, null);
      assert.deepEqual(
        summary?.recent.map((row) => [row.label, row.credits]),
        [["Credit pack", 4]],
      );
    });

    await t.test("an unpaid pack waits for its money, and a short payment buys only what it covers", async () => {
      const waiter = await prisma.tenant.create({
        data: { slug: "pack-waiter", name: "Pack Waiter", status: "TRIALING", stripeCustomerId: "cus_wait" },
      });
      const read = () => prisma.tenant.findUniqueOrThrow({ where: { id: waiter.id } });

      await processStripeEvent(
        makeEvent("evt_wait_1", "checkout.session.completed", packSession(waiter.id, "cus_wait", { payment_status: "unpaid" })),
      );
      await processStripeEvent(
        makeEvent("evt_wait_2", "checkout.session.async_payment_failed", packSession(waiter.id, "cus_wait", { payment_status: "unpaid" })),
      );
      let after = await read();
      assert.equal(after.aiCreditMicroCents, 0);
      assert.equal(after.status, "TRIALING", "a failed pack payment is not a failed plan payment");

      // $3 cleared for a $10 pack: 30% of the price buys 30% of the pack, 1 credit,
      // even though $3 less card fees would cover 2.
      await processStripeEvent(
        makeEvent(
          "evt_wait_3",
          "checkout.session.async_payment_succeeded",
          packSession(waiter.id, "cus_wait", { amount_total: 300 }),
        ),
      );
      after = await read();
      assert.equal(after.aiCreditMicroCents, 1 * 100_000);

      // A half-price $10 pack buys half the pack, not all 4 credits.
      await processStripeEvent(
        makeEvent(
          "evt_wait_4",
          "checkout.session.completed",
          packSession(waiter.id, "cus_wait", { id: "cs_wait_half", payment_intent: "pi_wait_half", amount_total: 500 }),
        ),
      );
      after = await read();
      assert.equal(after.aiCreditMicroCents, 3 * 100_000);
    });

    await t.test("pack metadata on a subscription session sells nothing and is not retried", async () => {
      const subscriber = await prisma.tenant.create({
        data: { slug: "pack-sub", name: "Pack Sub", status: "TRIALING", stripeCustomerId: "cus_psub" },
      });
      const result = await processStripeEvent(
        makeEvent(
          "evt_psub_1",
          "checkout.session.completed",
          packSession(subscriber.id, "cus_psub", { mode: "subscription", payment_intent: null, subscription: "sub_psub" }),
        ),
      );
      assert.equal(result.handled, false);
      const after = await prisma.tenant.findUniqueOrThrow({ where: { id: subscriber.id } });
      assert.equal(after.aiCreditMicroCents, 0);
      assert.equal(after.status, "TRIALING");
      assert.equal(after.stripeSubscriptionId, null);
      const row = await prisma.stripeEvent.findUnique({ where: { id: "evt_psub_1" } });
      assert.notEqual(row?.processedAt, null, "recorded, so Stripe stops retrying it");
    });

    await t.test("a pack refunded or disputed after a customer change still finds its workspace", async () => {
      const moved = await prisma.tenant.create({
        data: { slug: "pack-moved", name: "Pack Moved", status: "TRIALING", stripeCustomerId: "cus_old" },
      });
      const balance = async () =>
        (await prisma.tenant.findUniqueOrThrow({ where: { id: moved.id } })).aiCreditMicroCents;
      await processStripeEvent(
        makeEvent(
          "evt_moved_buy",
          "checkout.session.completed",
          packSession(moved.id, "cus_old", {
            id: "cs_moved",
            payment_intent: "pi_moved",
            amount_total: 2_500,
            metadata: { productionEngineTenantId: moved.id, kind: "ai_credit_pack", creditPackId: "credits_10" },
          }),
        ),
      );
      assert.equal(await balance(), 10 * 100_000);
      await prisma.tenant.update({ where: { id: moved.id }, data: { stripeCustomerId: "cus_new" } });

      // A workspace that never bought this pack, named by a forged id, loses nothing.
      const bystander = await prisma.tenant.create({
        data: { slug: "pack-bystander", name: "Pack Bystander", status: "ACTIVE", aiCreditMicroCents: 7 * 100_000 },
      });
      const forged = await processStripeEvent(
        makeEvent("evt_moved_forged", "charge.refunded", {
          id: "ch_moved",
          customer: "cus_old",
          payment_intent: "pi_moved",
          metadata: { productionEngineTenantId: bystander.id },
          amount: 2_500,
          amount_refunded: 500,
        }),
      );
      assert.equal(forged.handled, false);
      const bystanderAfter = await prisma.tenant.findUniqueOrThrow({ where: { id: bystander.id } });
      assert.equal(bystanderAfter.aiCreditMicroCents, 7 * 100_000);
      assert.equal(await balance(), 10 * 100_000);

      // The charge carries the workspace the pack's payment named.
      const refunded = await processStripeEvent(
        makeEvent("evt_moved_refund", "charge.refunded", {
          id: "ch_moved",
          customer: "cus_old",
          payment_intent: "pi_moved",
          metadata: { productionEngineTenantId: moved.id },
          amount: 2_500,
          amount_refunded: 500,
        }),
      );
      assert.equal(refunded.handled, true);
      assert.equal(refunded.tenantId, moved.id);
      assert.equal(await balance(), 8 * 100_000);

      // A dispute carries no metadata of its own: the payment is read back from Stripe.
      const reader = {
        subscriptions: { list: async () => ({ data: [] }) },
        paymentIntents: {
          retrieve: async (id: string) => ({ id, metadata: { productionEngineTenantId: moved.id } }),
        },
      };
      const disputed = await processStripeEvent(
        makeEvent("evt_moved_dispute", "charge.dispute.created", {
          id: "dp_moved",
          charge: { id: "ch_moved", customer: "cus_old" },
          payment_intent: "pi_moved",
          status: "needs_response",
        }),
        reader,
      );
      assert.equal(disputed.handled, true);
      assert.equal(await balance(), 0);
    });

    await t.test("a one-time payment that is not a pack, or not in dollars, grants nothing", async () => {
      const other = await prisma.tenant.create({
        data: { slug: "pack-other", name: "Pack Other", status: "TRIALING", stripeCustomerId: "cus_other" },
      });
      const read = () => prisma.tenant.findUniqueOrThrow({ where: { id: other.id } });

      const stranger = await processStripeEvent(
        makeEvent(
          "evt_other_1",
          "checkout.session.completed",
          packSession(other.id, "cus_other", { metadata: { productionEngineTenantId: other.id } }),
        ),
      );
      assert.equal(stranger.handled, false);
      const euros = await processStripeEvent(
        makeEvent("evt_other_2", "checkout.session.completed", packSession(other.id, "cus_other", { currency: "eur" })),
      );
      assert.equal(euros.handled, false);
      const after = await read();
      assert.equal(after.aiCreditMicroCents, 0);
      assert.equal(after.status, "TRIALING");

      // Paid with nothing to key the grant on: fail so Stripe retries it.
      await assert.rejects(
        processStripeEvent(
          makeEvent("evt_other_3", "checkout.session.completed", packSession(other.id, "cus_other", { payment_intent: null })),
        ),
      );
      const row = await prisma.stripeEvent.findUnique({ where: { id: "evt_other_3" } });
      assert.equal(row?.processedAt, null, "the event stays retryable");
    });

    await t.test("refunding a pack takes back that pack's share, not a credit per dollar", async () => {
      const refunded = await prisma.tenant.create({
        data: { slug: "pack-refund", name: "Pack Refund", status: "ACTIVE", stripeCustomerId: "cus_pr" },
      });
      const balance = async () =>
        (await prisma.tenant.findUniqueOrThrow({ where: { id: refunded.id } })).aiCreditMicroCents;
      await processStripeEvent(
        makeEvent(
          "evt_pr_buy_10",
          "checkout.session.completed",
          packSession(refunded.id, "cus_pr", {
            id: "cs_pr_10",
            payment_intent: "pi_pr_10",
            amount_total: 2_500,
            metadata: { productionEngineTenantId: refunded.id, kind: "ai_credit_pack", creditPackId: "credits_10" },
          }),
        ),
      );
      await processStripeEvent(
        makeEvent(
          "evt_pr_buy_4",
          "checkout.session.completed",
          packSession(refunded.id, "cus_pr", { id: "cs_pr_4", payment_intent: "pi_pr_4" }),
        ),
      );
      assert.equal(await balance(), 14 * 100_000);

      const refund = (eventId: string, total: number) =>
        processStripeEvent(
          makeEvent(eventId, "charge.refunded", {
            id: "ch_pr_10",
            customer: "cus_pr",
            payment_intent: "pi_pr_10",
            amount: 2_500,
            amount_refunded: total,
          }),
        );
      // Half of the 10-credit pack refunded takes back 5 credits, not $12.50 of them.
      await refund("evt_pr_refund_1", 1_250);
      assert.equal(await balance(), 9 * 100_000);
      await refund("evt_pr_refund_1b", 1_250);
      assert.equal(await balance(), 9 * 100_000);
      // The rest of it takes the other 5 and leaves the 4-credit pack alone.
      await refund("evt_pr_refund_2", 2_500);
      assert.equal(await balance(), 4 * 100_000);
    });

    await t.test("route: signature verification end-to-end", async () => {
      const { POST } = await import("../../app/api/stripe/webhook/route");
      const StripeSdk = (await import("stripe")).default;
      const stripe = new StripeSdk("sk_test_dummy");
      const secret = "whsec_test_secret";
      process.env.STRIPE_WEBHOOK_SECRET = secret;

      // Valid signature → 200 and the transition applies.
      await prisma.tenant.update({ where: { id: tenant.id }, data: { status: "CANCELED" } });
      const payload = JSON.stringify(
        makeEvent("evt_route_1", "checkout.session.completed", {
          client_reference_id: tenant.id,
          customer: "cus_123",
          subscription: "sub_123",
          payment_status: "paid",
          metadata: {
            productionEngineTenantId: tenant.id,
            planTierKey: "STUDIO",
            priceId: "price_studio_m",
          },
        })
      );
      const goodRes = await POST(
        new Request("http://localhost/api/stripe/webhook", {
          method: "POST",
          body: payload,
          headers: {
            "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret }),
          },
        })
      );
      assert.equal(goodRes.status, 200);
      const body = (await goodRes.json()) as { duplicate: boolean; handled: boolean };
      assert.equal(body.handled, true);
      const after = await prisma.tenant.findUnique({ where: { id: tenant.id } });
      assert.equal(after?.status, "ACTIVE");
      assert.equal(after?.planTier, "STUDIO");

      // Tampered payload → 400, nothing recorded.
      const badRes = await POST(
        new Request("http://localhost/api/stripe/webhook", {
          method: "POST",
          body: payload.replace("evt_route_1", "evt_route_2"),
          headers: {
            "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret }),
          },
        })
      );
      assert.equal(badRes.status, 400);
      assert.equal(await prisma.stripeEvent.count({ where: { id: "evt_route_2" } }), 0);

      // Missing signature header → 400.
      const noSig = await POST(
        new Request("http://localhost/api/stripe/webhook", { method: "POST", body: payload })
      );
      assert.equal(noSig.status, 400);

      // Unconfigured (no secret) → 503.
      delete process.env.STRIPE_WEBHOOK_SECRET;
      const unconfigured = await POST(
        new Request("http://localhost/api/stripe/webhook", { method: "POST", body: payload })
      );
      assert.equal(unconfigured.status, 503);
    });
  } finally {
    try {
      const { prismaUnsafe } = await import("../../lib/prisma");
      await prismaUnsafe.$disconnect();
    } catch {
      // client never came up, nothing to disconnect
    }
    await db.stop();
  }
});

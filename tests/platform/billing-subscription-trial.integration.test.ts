/**
 * A plan chosen during the free trial carries the days left into the Stripe
 * subscription as its own trial, and that subscription reads as ACTIVE.
 * syncTenantBilling records when the trial ends in Tenant.subscriptionTrialEnd
 * so the AI ceiling can keep the workspace on the trial budget until it pays,
 * and clears it once Stripe says the subscription is anything but trialing.
 * Fake Stripe only.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("sync records a subscription's trial end and clears it once billing starts", async (t) => {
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

    const tenant = await prisma.tenant.create({
      data: { slug: "on-plan", name: "On plan films", status: "TRIALING", stripeCustomerId: "cus_p" },
    });
    const trialEnd = Date.UTC(2026, 11, 23, 3, 52, 49) / 1000;
    const renewal = Date.UTC(2027, 11, 23, 3, 52, 49) / 1000;
    let sub: Record<string, unknown> = {};
    const stripe = { subscriptions: { list: async () => ({ data: [sub] }) } };
    const read = async () => await prisma.tenant.findUniqueOrThrow({ where: { id: tenant.id } });
    const base = { id: "sub_p", created: 1, items: { data: [] } };

    sub = { ...base, status: "trialing", trial_end: trialEnd, current_period_end: trialEnd };
    await syncTenantBilling(tenant.id, stripe);
    let row = await read();
    assert.equal(row.status, "ACTIVE", "trialing reads as ACTIVE");
    assert.equal(row.subscriptionTrialEnd?.getTime(), trialEnd * 1000);

    // The trial ended and the first charge went through. Stripe keeps the old
    // trial_end on the subscription, so the status is what clears it.
    sub = { ...base, status: "active", trial_end: trialEnd, current_period_end: renewal };
    await syncTenantBilling(tenant.id, stripe);
    row = await read();
    assert.equal(row.status, "ACTIVE");
    assert.equal(row.subscriptionTrialEnd, null);

    // A subscription that never had a trial never sets it.
    sub = { ...base, status: "active", trial_end: null, current_period_end: renewal };
    await syncTenantBilling(tenant.id, stripe);
    assert.equal((await read()).subscriptionTrialEnd, null);

    // Canceled during the trial: not trialing any more, so it is cleared.
    sub = { ...base, status: "trialing", trial_end: trialEnd, current_period_end: trialEnd };
    await syncTenantBilling(tenant.id, stripe);
    assert.equal((await read()).subscriptionTrialEnd?.getTime(), trialEnd * 1000);
    sub = { ...base, status: "canceled", trial_end: trialEnd, current_period_end: trialEnd };
    await syncTenantBilling(tenant.id, stripe);
    row = await read();
    // An ended subscription lands on Free while a Free spot is open.
    assert.equal(row.status, "FREE");
    assert.equal(row.subscriptionTrialEnd, null);
    await prisma.$disconnect();
  } finally {
    await db.stop();
  }
});

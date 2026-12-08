/**
 * A portal cancellation keeps the workspace paid until the period ends, so
 * the status stays ACTIVE. syncTenantBilling records the end date in
 * Tenant.cancelAt so Plan & Billing can say the plan is ending, and clears it
 * when the customer changes their mind. Fake Stripe only.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("sync records a scheduled cancellation and clears it on renewal", async (t) => {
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
      data: { slug: "cancelling", name: "Cancelling films", status: "ACTIVE", stripeCustomerId: "cus_c" },
    });
    const periodEnd = Date.UTC(2026, 9, 23) / 1000;
    let sub: Record<string, unknown> = {};
    const stripe = { subscriptions: { list: async () => ({ data: [sub] }) } };
    const read = async () => (await prisma.tenant.findUniqueOrThrow({ where: { id: tenant.id } }));
    const base = { id: "sub_c", status: "active", created: 1, current_period_end: periodEnd, items: { data: [] } };

    sub = { ...base, cancel_at: periodEnd };
    await syncTenantBilling(tenant.id, stripe);
    let row = await read();
    assert.equal(row.status, "ACTIVE");
    assert.equal(row.cancelAt?.toISOString().slice(0, 10), "2026-10-23");

    sub = { ...base, cancel_at: null, cancel_at_period_end: false };
    await syncTenantBilling(tenant.id, stripe);
    row = await read();
    assert.equal(row.cancelAt, null);

    sub = { ...base, cancel_at_period_end: true };
    await syncTenantBilling(tenant.id, stripe);
    row = await read();
    assert.equal(row.cancelAt?.toISOString().slice(0, 10), "2026-10-23");

    sub = { ...base, status: "canceled", cancel_at: periodEnd };
    await syncTenantBilling(tenant.id, stripe);
    row = await read();
    // An ended subscription lands on Free while a Free spot is open.
    assert.equal(row.status, "FREE");
    assert.equal(row.cancelAt, null);
    await prisma.$disconnect();
  } finally {
    await db.stop();
  }
});

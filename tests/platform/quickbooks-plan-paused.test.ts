/**
 * A workspace that moves to a plan without QuickBooks keeps its saved
 * connection, but nothing is sent to or read from QuickBooks until the plan
 * includes it again (lib/billing/plan-features.ts). Every path that would have
 * called Intuit skips quietly or says the plan is the reason; none throws a
 * "not connected" error from a cron, and an upgrade turns it back on with the
 * same saved connection.
 *
 * Real tenant-scoped Prisma on pglite; only global fetch is mocked.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

test("a plan without QuickBooks pauses the saved connection, and an upgrade resumes it", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.QUICKBOOKS_ENCRYPTION_KEY = "test-only-key-with-enough-entropy";

  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(typeof input === "string" ? input : input.toString());
    throw new Error("QuickBooks must not be called on a paused plan");
  }) as typeof fetch;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const qb = await import("../../lib/quickbooks");
    const { runReadSync } = await import("../../lib/quickbooks-read-sync");
    const { reconcileExportedClientInvoices } = await import("../../lib/quickbooks-reconcile");
    const { syncCrewVendorToQB } = await import("../../lib/quickbooks-sync");
    const { PlanFeatureError } = await import("../../lib/billing/plan-features");

    // A workspace on the Free plan that connected QuickBooks while it was on a paid plan.
    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "qb-paused", name: "QB Paused", status: "FREE", planTier: "FREE" },
    });
    await prismaUnsafe.quickBooksConnection.create({
      data: {
        tenantId: tenant.id, realmId: "realm-1", connected: true,
        accessTokenEncrypted: qb.encryptQuickBooksSecret("access"),
        accessTokenExpiresAt: new Date(Date.now() + 60 * 60_000),
      },
    });
    await prismaUnsafe.qBSyncLog.create({
      data: { tenantId: tenant.id, entityType: "client_invoice", entityId: "inv-1", action: "create", success: true, qbId: "Q1" },
    });
    const crew = await prismaUnsafe.crewMember.create({ data: { tenantId: tenant.id, name: "Ana Ruiz", role: "Gaffer", email: "ana@example.com" } });
    const asTenant = <T,>(fn: () => Promise<T>) => withTenant({ tenantId: tenant.id, writable: true }, fn);

    assert.equal(await asTenant(() => qb.getQuickBooksClient()), null, "the client reads as absent");
    assert.deepEqual(await asTenant(() => runReadSync()), { ok: false, reason: "plan" });
    assert.deepEqual(await asTenant(() => reconcileExportedClientInvoices()), { checked: 0, alerts: 0 });
    const vendor = await asTenant(() => syncCrewVendorToQB(crew.id));
    assert.equal(vendor.success, false);
    await assert.rejects(asTenant(() => qb.qbRequest("/companyinfo/realm-1")), (error: unknown) =>
      error instanceof PlanFeatureError && /Production Engine/.test(error.message));
    assert.deepEqual(calls, [], "nothing reached QuickBooks");

    const saved = await prismaUnsafe.quickBooksConnection.findUniqueOrThrow({ where: { tenantId: tenant.id } });
    assert.equal(saved.connected, true, "the connection stays saved");
    assert.equal((await prismaUnsafe.crewMember.findUniqueOrThrow({ where: { id: crew.id } })).qbVendorId, null, "no half-written vendor id");

    // Production Engine includes QuickBooks: the same saved connection works again.
    await prismaUnsafe.tenant.update({
      where: { id: tenant.id },
      data: { planTier: "SOLO", status: "ACTIVE", stripeSubscriptionId: "sub_qb_paused" },
    });
    const client = await asTenant(() => qb.getQuickBooksClient());
    assert.equal(client?.realmId, "realm-1");
  } finally {
    globalThis.fetch = originalFetch;
    await db.stop();
  }
});

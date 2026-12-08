import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const read = (path: string) => readFileSync(path, "utf8");

test("QuickBooks reconcile fallback keeps the donor machine-auth contract", () => {
  const route = read("app/api/cron/qb-reconcile/route.ts");
  assert.match(route, /export const maxDuration = 60/);
  assert.match(route, /verifyCronSecret\(request\)/);
  assert.match(route, /reconcileAllActiveTenants\(\)/);
  assert.match(route, /status: "ok"/);
  assert.match(route, /Internal server error/);
});

test("QuickBooks reconcile fallback runs once per active tenant and aggregates", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { requireTenant } = await import("../../lib/tenant-context");
    const { reconcileAllActiveTenants } =
      await import("../../lib/quickbooks-reconcile-all-tenants");
    const activeA = await prismaUnsafe.tenant.create({
      data: { slug: "qb-reconcile-a", name: "QB Reconcile A", status: "ACTIVE" },
    });
    const activeB = await prismaUnsafe.tenant.create({
      data: { slug: "qb-reconcile-b", name: "QB Reconcile B", status: "ACTIVE" },
    });
    await prismaUnsafe.tenant.create({
      data: { slug: "qb-reconcile-paused", name: "QB Reconcile Paused", status: "SUSPENDED" },
    });
    const seen: string[] = [];
    const result = await reconcileAllActiveTenants(async () => {
      const tenantId = requireTenant().tenantId;
      seen.push(tenantId);
      return tenantId === activeA.id
        ? { checked: 3, alerts: 1 }
        : { checked: 5, alerts: 2 };
    });
    assert.deepEqual(new Set(seen), new Set([activeA.id, activeB.id]));
    assert.deepEqual(result, { checked: 8, alerts: 3 });
  } finally {
    await db.stop();
  }
});

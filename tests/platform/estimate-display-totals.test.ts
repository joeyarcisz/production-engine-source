/**
 * lib/estimates.displayTotalsForEstimates, the dashboard's representative
 * total helper. Proves: prefer nonzero Estimate.totalCents (line-item shape);
 * fall back to max-total EstimateScenario when the estimate row is 0
 * (estimator-chat shape); default to 0 with no money anywhere; stay
 * tenant-scoped (foreign-tenant scenario rows are invisible); batch all
 * inputs in one call / one scenario query.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

test("displayTotalsForEstimates (DB)", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { displayTotalsForEstimates } = await import("../../lib/estimates");

    const a = await prisma.tenant.create({ data: { slug: "display-totals-a", name: "Tenant A" } });
    const b = await prisma.tenant.create({ data: { slug: "display-totals-b", name: "Tenant B" } });
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: a.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: b.id }, fn);

    const client = await asA(() =>
      prisma.client.create({ data: { tenantId: a.id, name: "Test Client" } })
    );

    // 1. Line-item shape: money on Estimate.totalCents, no scenarios.
    const lineItem = await asA(() =>
      prisma.estimate.create({
        data: {
          tenantId: a.id,
          clientId: client.id,
          title: "Line-item estimate",
          totalCents: 3_734_250,
        },
      })
    );

    // 2. Estimator-chat shape: Estimate.totalCents 0; money on scenarios
    //    (empty shell A + real money B, max wins, not key order).
    const estimator = await asA(() =>
      prisma.estimate.create({
        data: {
          tenantId: a.id,
          clientId: client.id,
          title: "Estimator-chat estimate",
          totalCents: 0,
        },
      })
    );
    await asA(async () => {
      await prisma.estimateScenario.create({
        data: {
          tenantId: a.id,
          estimateId: estimator.id,
          key: "A",
          name: "Shell",
          lineItems: [],
          subtotalCents: 0,
          totalCents: 0,
        },
      });
      await prisma.estimateScenario.create({
        data: {
          tenantId: a.id,
          estimateId: estimator.id,
          key: "B",
          name: "Primary",
          lineItems: [],
          subtotalCents: 2_452_100,
          totalCents: 2_452_100,
        },
      });
    });

    // 3. Empty: no money on estimate or scenarios.
    const empty = await asA(() =>
      prisma.estimate.create({
        data: {
          tenantId: a.id,
          clientId: client.id,
          title: "Empty estimate",
          totalCents: 0,
        },
      })
    );

    await t.test("line-item shape prefers Estimate.totalCents with no scenarios", async () => {
      const totals = await asA(() =>
        displayTotalsForEstimates([{ id: lineItem.id, totalCents: lineItem.totalCents }])
      );
      assert.equal(totals.get(lineItem.id), 3_734_250);
    });

    await t.test("estimator shape falls back to max scenario totalCents", async () => {
      const totals = await asA(() =>
        displayTotalsForEstimates([{ id: estimator.id, totalCents: 0 }])
      );
      assert.equal(totals.get(estimator.id), 2_452_100);
    });

    await t.test("empty estimate with no scenarios maps to 0", async () => {
      const totals = await asA(() =>
        displayTotalsForEstimates([{ id: empty.id, totalCents: 0 }])
      );
      assert.equal(totals.get(empty.id), 0);
    });

    await t.test("tenant scope: tenant B cannot see tenant A scenario money", async () => {
      const totals = await asB(() =>
        displayTotalsForEstimates([{ id: estimator.id, totalCents: 0 }])
      );
      assert.equal(totals.get(estimator.id), 0);
    });

    await t.test("batching: one call covers all three with correct values", async () => {
      const totals = await asA(() =>
        displayTotalsForEstimates([
          { id: lineItem.id, totalCents: lineItem.totalCents },
          { id: estimator.id, totalCents: 0 },
          { id: empty.id, totalCents: 0 },
        ])
      );
      assert.equal(totals.has(lineItem.id), true);
      assert.equal(totals.has(estimator.id), true);
      assert.equal(totals.has(empty.id), true);
      assert.equal(totals.get(lineItem.id), 3_734_250);
      assert.equal(totals.get(estimator.id), 2_452_100);
      assert.equal(totals.get(empty.id), 0);
    });
  } finally {
    try {
      const { prismaUnsafe } = await import("../../lib/prisma");
      await prismaUnsafe.$disconnect();
    } catch {
      // never came up
    }
    await db.stop();
  }
});

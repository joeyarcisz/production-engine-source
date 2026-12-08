/**
 * Live 2026-09-23 on /app/estimator: a priced three-path estimate died at
 * save time with a ZodError on `lineTotal` ("expected int, received number").
 * The estimator recomputes line totals server-side, and a PER_MILE line lands
 * on cents, while the persisted line schema wants whole dollars. The save now
 * rounds that drift reference and keeps its own cents math.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

const generated = {
  title: "Mileage job",
  lineItems: [
    {
      name: "DP",
      category: "CREW",
      department: "Camera",
      rateType: "DAY",
      unitRate: 1500,
      quantity: 1,
      days: 1,
      lineTotal: 1500,
      notes: null,
    },
    {
      name: "Crew mileage",
      category: "TRAVEL",
      department: "Production",
      rateType: "PER_MILE",
      unitRate: 76,
      quantity: 48,
      days: 1,
      // What recomputeEstimateLineTotals produces: 0.76 * 48.
      lineTotal: 36.48,
      notes: null,
    },
  ],
  warnings: [],
  assumptions: [],
};

test("an estimate whose recomputed line total has cents still saves", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { createEstimateFromGeneration } = await import("../../lib/estimates");

    const tenant = await prisma.tenant.create({ data: { slug: "frac-total", name: "Frac" } });
    const estimate = await withTenant({ tenantId: tenant.id }, () =>
      createEstimateFromGeneration({
        title: "Mileage job",
        scenarios: [{ key: "B", name: "Recommended", generated }],
      }),
    );
    assert.ok(estimate.id, "the estimate was saved");

    // Live 2026-09-23: the saved estimate opened at $0.00 with no line items,
    // because only scenario JSON was written. The primary scenario now lands
    // as the estimate's own rows, number and total.
    const primary = await withTenant({ tenantId: tenant.id }, () =>
      createEstimateFromGeneration({
        title: "Primary job",
        primaryScenarioKey: "B",
        scenarios: [{ key: "B", name: "Recommended", generated }],
      }),
    );
    const rows = await withTenant({ tenantId: tenant.id }, () =>
      prisma.estimateLineItem.findMany({
        where: { estimateId: primary.id },
        orderBy: { sortOrder: "asc" },
      }),
    );
    assert.deepEqual(rows.map((r) => r.name), ["DP", "Crew mileage"]);
    const scenarioTotal = primary.scenarios[0].totalCents;
    assert.ok(scenarioTotal > 0);
    assert.equal(primary.totalCents, scenarioTotal);
    assert.equal(
      rows.reduce((sum, r) => sum + r.lineTotalCents, 0),
      scenarioTotal,
      "rows sum to the stored total",
    );
    assert.ok(primary.estimateNumber, "the estimate gets a number");
    // Without the key, nothing changes for the approval flow.
    assert.equal(estimate.estimateNumber, null);
  } finally {
    try {
      const { prismaUnsafe } = await import("../../lib/prisma");
      await prismaUnsafe.$disconnect();
    } catch {
      // client never came up
    }
    await db.stop();
  }
});

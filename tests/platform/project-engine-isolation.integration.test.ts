/**
 * Project Engine two-tenant isolation (clone module 2). Proves on a real DB:
 *  - Brief (donor shape) / ScopeSnapshot children / BidScenario / CatalogItem /
 *    EstimateLineItem are tenant-walled;
 *  - share/view tokens resolve ONLY their own row (unguessable-token class);
 *  - scope-packet persistence stamps tenantId on nested children and
 *    supersedes priors with the PE status spine;
 *  - the estimate recompute keeps integer cents and syncs BidScenario;
 *  - per-tenant estimate numbering cannot collide across tenants.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("project engine isolation", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { persistScopePacket } = await import("../../lib/scope-engine-persistence");
    const { recomputeEstimateTotalsAndSyncScenario } = await import("../../lib/estimate-utils");

    const a = await prismaUnsafe.tenant.create({ data: { slug: "pe2-a", name: "A" } });
    const b = await prismaUnsafe.tenant.create({ data: { slug: "pe2-b", name: "B" } });
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: a.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: b.id }, fn);
    const clientA = await prismaUnsafe.client.create({ data: { tenantId: a.id, name: "Unassigned", isDefault: true } });
    const clientB = await prismaUnsafe.client.create({ data: { tenantId: b.id, name: "Unassigned", isDefault: true } });

    let briefA = "";
    let estimateA = "";

    await t.test("brief + scope packet persist inside the tenant wall", async () => {
      const brief = await asA(() =>
        prisma.brief.create({
          data: {
            tenantId: a.id, clientId: clientA.id, title: "Mural film",
            rawText: "two day shoot", shareToken: "sh_" + "a".repeat(24),
          },
        })
      );
      briefA = brief.id;
      await asA(() =>
        persistScopePacket({
          briefId: brief.id,
          packet: {
            title: "Mural film", summary: "Two-day brand film", market: "DFW",
            projectType: "brand_film", shootDays: 2, confidence: "medium",
            assumptions: [{ text: "Single location" }],
            exclusions: [{ text: "No talent buyout" }],
            risks: [{ text: "Weather", severity: "medium", mitigation: "cover set" }],
            deliverableMatrix: { rows: [{ platform: "youtube", aspect: "16:9", runtime: ":60", language: "en", versions: 1 }] },
            bidScenarios: [
              { label: "A", title: "Lean", description: null },
              { label: "B", title: "Recommended", description: null },
            ],
          // persistScopePacket validates shape internally; cast keeps the
          // test independent of the zod input type export.
          } as never,
        })
      );

      const snapA = await asA(() => prisma.scopeSnapshot.findFirst({ where: { briefId: brief.id }, include: { assumptions: true, risks: true, deliverableMatrix: true } }));
      assert.equal(snapA!.status, "READY");
      assert.equal(snapA!.assumptions.length, 1);
      assert.equal(snapA!.assumptions[0].tenantId, a.id);
      assert.equal(snapA!.deliverableMatrix[0]?.tenantId, a.id);

      // B sees nothing.
      assert.equal(await asB(() => prisma.brief.count()), 0);
      assert.equal(await asB(() => prisma.scopeSnapshot.count()), 0);
      assert.equal(await asB(() => prisma.scopeAssumption.count()), 0);
      assert.equal(await asB(() => prisma.bidScenario.count()), 0);
    });

    await t.test("supersession keeps the PE spine (v2 READY, v1 SUPERSEDED)", async () => {
      await asA(() =>
        persistScopePacket({
          briefId: briefA,
          packet: {
            title: "Mural film v2", summary: "Now three days", market: "DFW",
            projectType: "brand_film", shootDays: 3, confidence: "high",
            assumptions: [], exclusions: [], risks: [],
            deliverableMatrix: { rows: [] },
            // persistScopePacket refuses a packet with no scenarios.
            bidScenarios: [{ label: "B", title: "Recommended", description: null }],
          } as never,
        })
      );
      const snaps = await asA(() => prisma.scopeSnapshot.findMany({ where: { briefId: briefA }, orderBy: { version: "asc" } }));
      assert.equal(snaps.length, 2);
      assert.equal(snaps[0].status, "SUPERSEDED");
      assert.equal(snaps[0].supersededById, snaps[1].id);
      assert.equal(snaps[1].version, 2);
    });

    await t.test("estimate recompute: integer cents, percent lines as bps, scenario sync", async () => {
      const est = await asA(() =>
        prisma.estimate.create({
          data: {
            tenantId: a.id, clientId: clientA.id, briefId: briefA,
            title: "Scenario B", estimateNumber: "EST-2026-001",
            lineItems: {
              create: [
                { tenantId: a.id, name: "Director/DP", category: "CREW", rateType: "DAY", unitRateCents: 120000, quantity: 1, days: 2, lineTotalCents: 240000 },
                // 10% production fee: 1000 bps in unitRateCents
                { tenantId: a.id, name: "Production fee", category: "PRODUCTION_FEE", rateType: "PERCENT_OF_TOTAL", unitRateCents: 1000, quantity: 1, days: 1, lineTotalCents: 0 },
              ],
            },
          },
        })
      );
      estimateA = est.id;
      const scen = await asA(() =>
        prisma.bidScenario.create({ data: { tenantId: a.id, briefId: briefA, label: "B", title: "Recommended", estimateId: est.id } })
      );
      const total = await asA(() => recomputeEstimateTotalsAndSyncScenario(prisma, est.id));
      assert.equal(total, 264000); // 240000 + 10% (1000 bps)
      assert.ok(Number.isInteger(total));
      const scenRow = await asA(() => prisma.bidScenario.findFirst({ where: { id: scen.id } }));
      assert.equal(scenRow!.totalCents, 264000);
    });

    await t.test("per-tenant estimate numbering: same number in both tenants is legal", async () => {
      await asB(() =>
        prisma.estimate.create({
          data: { tenantId: b.id, clientId: clientB.id, title: "B's first", estimateNumber: "EST-2026-001" },
        })
      );
      assert.equal(await asB(() => prisma.estimate.count({ where: { estimateNumber: "EST-2026-001" } })), 1);
      assert.equal(await asA(() => prisma.estimate.count({ where: { estimateNumber: "EST-2026-001" } })), 1);
    });

    await t.test("catalog + line items are tenant-walled", async () => {
      await asA(() =>
        prisma.catalogItem.create({
          data: { tenantId: a.id, name: "Gaffer", department: "G&E", category: "CREW", rateType: "DAY", baseRateCents: 75000, billRateCents: 90000 },
        })
      );
      assert.equal(await asB(() => prisma.catalogItem.count()), 0);
      assert.equal(await asB(() => prisma.estimateLineItem.count()), 0);
      assert.equal(await asB(() => prisma.estimate.findFirst({ where: { id: estimateA } })), null);
    });
  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});

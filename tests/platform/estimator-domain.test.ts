/**
 * WS1 domain, estimate persistence + rate cards, run against a real
 * Postgres under the tenant context (no auth needed: the domain layer takes
 * tenancy from withTenant, exactly how the future withAuth will drive it).
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";
import { buildRateCardPromptContext } from "../../lib/rate-cards";

describe("buildRateCardPromptContext (pure)", () => {
  test("renders a prompt-injectable rate block with formatted money", () => {
    const block = buildRateCardPromptContext(
      { name: "2026 Chicago", market: "Chicago, Illinois" },
      [
        { category: "CREW", role: "DP", unit: "DAY", rateCents: 165_000 },
        { category: "CREW", role: "Gaffer", unit: "DAY", rateCents: 95_000 },
      ]
    );
    assert.ok(block.includes("TENANT RATE CARD"));
    assert.ok(block.includes("2026 Chicago"));
    assert.ok(block.includes("Chicago, Illinois"));
    assert.ok(block.includes("DP"));
    assert.ok(block.includes("$1,650.00"));
    assert.ok(block.includes("$950.00"));
    assert.match(block, /override/i);
  });

  test("renders entry notes inline (range guidance rides the note)", () => {
    const block = buildRateCardPromptContext(
      { name: "Owner card", market: "DFW" },
      [
        {
          category: "CREW",
          role: "DP",
          unit: "day",
          rateCents: 120_000,
          notes: "Range $1,200-$2,500/day.",
        },
      ]
    );
    assert.ok(block.includes("Range $1,200-$2,500/day."));
    assert.match(block, /Minimum prices near/);
  });

  test("renders POLICY entries as binding rules, not priced lines", () => {
    const block = buildRateCardPromptContext(
      { name: "Owner card", market: "DFW" },
      [
        { category: "CREW", role: "DP", unit: "day", rateCents: 120_000 },
        {
          category: "POLICY",
          role: "Markup and margin",
          unit: "policy",
          rateCents: 0,
          notes: "No default markup or margin, ever; per-job owner decision only.",
        },
      ]
    );
    assert.ok(block.includes("RATE POLICIES (BINDING"));
    assert.ok(block.includes("No default markup or margin, ever"));
    assert.ok(!block.includes("$0.00/policy"), "policy entries must not render as priced lines");
  });
});

test("estimate persistence domain", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const {
      createEstimateFromGeneration,
      getEstimateWithScenarios,
      listEstimates,
      snapshotEstimate,
    } = await import("../../lib/estimates");
    const { createRateCard } = await import("../../lib/rate-cards");

    const a = await prisma.tenant.create({ data: { slug: "tenant-a", name: "Tenant A" } });
    const b = await prisma.tenant.create({ data: { slug: "tenant-b", name: "Tenant B" } });
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: a.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: b.id }, fn);

    const generated = {
      title: "Acme brand spot",
      lineItems: [
        {
          name: "DP",
          category: "CREW",
          department: "Camera",
          rateType: "DAY",
          unitRate: 1500,
          quantity: 1,
          days: 2,
          lineTotal: 3000,
          notes: null,
        },
        {
          name: "Production Fee",
          category: "PRODUCTION_FEE",
          department: "Production",
          rateType: "PERCENT_OF_BTL",
          unitRate: 25,
          quantity: 1,
          days: 1,
          lineTotal: 0,
          notes: null,
        },
      ],
      warnings: ["w1"],
      assumptions: ["a1"],
    };

    let estimateId = "";

    await t.test("createEstimateFromGeneration persists scenarios + snapshot v1 atomically", async () => {
      const created = await asA(() =>
        createEstimateFromGeneration({
          title: "Acme brand spot",
          scenarios: [
            { key: "A", name: "Lean", generated },
            { key: "B", name: "Recommended", generated },
          ],
        })
      );
      estimateId = created.id;
      assert.equal(created.tenantId, a.id);
      assert.equal(created.currentVersion, 1);
      assert.equal(created.scenarios.length, 2);

      const scenarioA = created.scenarios.find((s) => s.key === "A");
      // $3,000 crew subtotal + 25% of $3,000 BTL = $3,750 total
      assert.equal(scenarioA?.subtotalCents, 300_000);
      assert.equal(scenarioA?.totalCents, 375_000);

      const snapshots = await asA(() =>
        prisma.estimateSnapshot.findMany({ where: { estimateId } })
      );
      assert.equal(snapshots.length, 1);
      assert.equal(snapshots[0].version, 1);
      assert.equal(snapshots[0].reason, "GENERATED");
    });

    await t.test("cross-tenant: B sees nothing", async () => {
      assert.equal(await asB(() => getEstimateWithScenarios(estimateId)), null);
      const listed = await asB(() => listEstimates());
      assert.equal(listed.items.length, 0);
      // And the rows really exist (unscoped view).
      assert.equal(await prismaUnsafe.estimate.count(), 1);
    });

    await t.test("owner reads it back with scenarios", async () => {
      const found = await asA(() => getEstimateWithScenarios(estimateId));
      assert.ok(found);
      assert.equal(found!.scenarios.length, 2);
    });

    await t.test("snapshotEstimate appends version 2 and bumps currentVersion", async () => {
      const snap = await asA(() => snapshotEstimate(estimateId, "EDITED", { edited: true }));
      assert.equal(snap.version, 2);
      const found = await asA(() => getEstimateWithScenarios(estimateId));
      assert.equal(found!.currentVersion, 2);
    });

    await t.test("listEstimates paginates with a cursor", async () => {
      for (let i = 0; i < 3; i++) {
        await asA(() =>
          createEstimateFromGeneration({
            title: `Job ${i}`,
            scenarios: [{ key: "A", name: "Only", generated }],
          })
        );
      }
      const page1 = await asA(() => listEstimates({ take: 2 }));
      assert.equal(page1.items.length, 2);
      assert.ok(page1.nextCursor);
      const page2 = await asA(() => listEstimates({ take: 2, cursor: page1.nextCursor! }));
      assert.equal(page2.items.length, 2);
      const ids = new Set([...page1.items, ...page2.items].map((e) => e.id));
      assert.equal(ids.size, 4, "no duplicates across pages");
    });

    await t.test("rate cards are tenant-scoped", async () => {
      const card = await asA(() =>
        createRateCard({
          name: "2026 Chicago",
          market: "Chicago, Illinois",
          entries: [
            { category: "CREW", role: "DP", unit: "DAY", rateCents: 165_000 },
            { category: "CREW", role: "Gaffer", unit: "DAY", rateCents: 95_000 },
          ],
        })
      );
      assert.equal(card.entries.length, 2);
      assert.equal(card.card.tenantId, a.id);
      const fromB = await asB(() => prisma.rateCard.findMany());
      assert.equal(fromB.length, 0);
    });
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

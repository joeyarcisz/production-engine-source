/**
 * lib/estimator-context.ts, the tenant-aware estimator prompt composition
 * that sits behind withAppTenant (plan table-stakes #6: per-tenant rates feed
 * generation, de-DFW-ing the flagship). Run against a real Postgres under the
 * tenant scope, the same scope withAppTenant enters at request time.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

test("tenant estimator prompt composition", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { createRateCard, getDefaultRateCard } = await import("../../lib/rate-cards");
    const { buildTenantEstimatorSystemPrompt } = await import("../../lib/estimator-context");

    // Tenant A: full config (Chicago) + a default rate card.
    const a = await prisma.tenant.create({ data: { slug: "rc-a", name: "Acme Films" } });
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: a.id }, fn);
    await asA(() =>
      prisma.tenantConfig.create({
        data: {
          tenantId: a.id,
          companyName: "Acme Films",
          homeMarket: "Chicago, Illinois",
          documentNumberPrefix: "ACME",
        },
      })
    );
    await asA(() =>
      createRateCard({
        name: "2026 Chicago",
        market: "Chicago, Illinois",
        isDefault: true,
        entries: [
          { category: "CREW", role: "DP", unit: "DAY", rateCents: 165_000 },
          { category: "CREW", role: "Gaffer", unit: "DAY", rateCents: 95_000 },
        ],
      })
    );

    // Tenant B: NO config, NO rate card, just a name.
    const b = await prisma.tenant.create({ data: { slug: "rc-b", name: "Beta Post" } });
    const asB = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: b.id }, fn);

    await t.test("getDefaultRateCard prefers the isDefault card", async () => {
      await asA(() =>
        createRateCard({
          name: "Old 2024",
          market: "Chicago, Illinois",
          isDefault: false,
          entries: [{ category: "CREW", role: "DP", unit: "DAY", rateCents: 100_000 }],
        })
      );
      const card = await asA(() => getDefaultRateCard());
      assert.equal(card?.card.name, "2026 Chicago");
      assert.equal(card?.entries.length, 2);
    });

    await t.test("A: prompt names the tenant, its market, and injects the rate card", async () => {
      const prompt = await asA(() => buildTenantEstimatorSystemPrompt());
      assert.ok(prompt.includes("You work for Acme Films, a production company based in Chicago, Illinois"));
      assert.ok(prompt.includes("- Home market: Chicago, Illinois"));
      assert.ok(prompt.includes("MARKET NOTE"), "non-DFW market gets the rate-anchor disclaimer");
      assert.ok(prompt.includes("TENANT RATE CARD"));
      assert.ok(prompt.includes("$1,650.00"));
      assert.ok(prompt.includes("$950.00"));
      // The rate corpus is still present.
      assert.ok(prompt.includes("SCOPE CALIBRATION"));
    });

    await t.test("B: no config uses a neutral market and no rate block", async () => {
      const prompt = await asB(() => buildTenantEstimatorSystemPrompt());
      assert.ok(prompt.includes("You work for Beta Post"));
      assert.ok(prompt.includes("- Home market: United States"));
      assert.ok(prompt.includes("MARKET NOTE"), "neutral default discloses the regional rate anchor");
      assert.ok(!prompt.includes("TENANT RATE CARD"), "no card → no injected block");
    });

    await t.test("cross-tenant: B's prompt never contains A's rate entries", async () => {
      const prompt = await asB(() => buildTenantEstimatorSystemPrompt());
      assert.ok(!prompt.includes("$1,650.00"));
      assert.ok(!prompt.includes("2026 Chicago"));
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

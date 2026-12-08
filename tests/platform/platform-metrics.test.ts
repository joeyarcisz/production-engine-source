/**
 * lib/platform/metrics.ts, the cross-tenant read layer for the command
 * center. Uses prismaUnsafe (the ONE sanctioned cross-tenant client) to
 * aggregate over ALL tenants. Seeds directly via prismaUnsafe with explicit
 * tenantIds (bypassing the scoping extension is the whole point here).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("platform metrics (cross-tenant)", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const {
      getPlatformOverview,
      listTenantsWithActivity,
      getHealthSignals,
      getRecentActivity,
      getTenantDetail,
    } = await import("../../lib/platform/metrics");

    // Tenant A, healthy: 2 users, 3 estimates, 1 project.
    const a = await prismaUnsafe.tenant.create({
      data: { slug: "obs-a", name: "Acme Films", status: "ACTIVE", planTier: "PRODUCTION" },
    });
    // Tenant B, billing problem: 1 user, 1 estimate.
    const b = await prismaUnsafe.tenant.create({
      data: { slug: "obs-b", name: "Beta Co", status: "PAST_DUE", planTier: "STUDIO" },
    });
    // Tenant C, suspended AND empty (onboarding stalled): 0 users, 0 estimates.
    const c = await prismaUnsafe.tenant.create({
      data: { slug: "obs-c", name: "Gamma LLC", status: "SUSPENDED", planTier: "STUDIO" },
    });
    // Tenant D, active but empty (onboarding not started).
    const d = await prismaUnsafe.tenant.create({
      data: { slug: "obs-d", name: "Delta Media", status: "ACTIVE", planTier: "STUDIO" },
    });

    await prismaUnsafe.membership.createMany({
      data: [
        { tenantId: a.id, clerkUserId: "u_a1", email: "a1@acme.test", role: "OWNER" },
        { tenantId: a.id, clerkUserId: "u_a2", email: "a2@acme.test", role: "MEMBER" },
        { tenantId: b.id, clerkUserId: "u_b1", email: "b1@beta.test", role: "OWNER" },
      ],
    });
    // Estimates/projects carry a client (Migration B NOT NULL).
    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: a.id, name: "Unassigned", isDefault: true },
    });
    const clientB = await prismaUnsafe.client.create({
      data: { tenantId: b.id, name: "Unassigned", isDefault: true },
    });
    await prismaUnsafe.estimate.createMany({
      data: [
        { tenantId: a.id, clientId: clientA.id, title: "A job 1" },
        { tenantId: a.id, clientId: clientA.id, title: "A job 2" },
        { tenantId: a.id, clientId: clientA.id, title: "A job 3" },
        { tenantId: b.id, clientId: clientB.id, title: "B job 1" },
      ],
    });
    await prismaUnsafe.project.create({
      data: { tenantId: a.id, clientId: clientA.id, name: "A project 1" },
    });

    await t.test("getPlatformOverview aggregates across all tenants", async () => {
      const o = await getPlatformOverview();
      assert.equal(o.tenants.total, 4);
      assert.equal(o.tenants.active, 2); // A, D
      assert.equal(o.tenants.pastDue, 1); // B
      assert.equal(o.tenants.suspended, 1); // C
      assert.equal(o.users, 3);
      assert.equal(o.estimates, 4);
      assert.equal(o.projects, 1);
    });

    await t.test("listTenantsWithActivity gives a per-tenant rollup", async () => {
      const rows = await listTenantsWithActivity();
      assert.equal(rows.length, 4);
      const byId = new Map(rows.map((r) => [r.id, r]));
      assert.equal(byId.get(a.id)?.userCount, 2);
      assert.equal(byId.get(a.id)?.estimateCount, 3);
      assert.equal(byId.get(a.id)?.projectCount, 1);
      assert.equal(byId.get(a.id)?.status, "ACTIVE");
      assert.equal(byId.get(c.id)?.userCount, 0);
      assert.equal(byId.get(c.id)?.estimateCount, 0);
      assert.ok(byId.get(a.id)?.lastActivityAt instanceof Date);
    });

    await t.test("getHealthSignals surfaces who needs attention", async () => {
      const h = await getHealthSignals();
      const billingIds = h.billingIssues.map((x) => x.id).sort();
      assert.deepEqual(billingIds, [b.id, c.id].sort()); // PAST_DUE + SUSPENDED
      // Empty ACTIVE tenants (onboarding not started) = D only (A has estimates).
      const emptyIds = h.emptyActive.map((x) => x.id);
      assert.deepEqual(emptyIds, [d.id]);
    });

    await t.test("getRecentActivity returns a merged, time-desc, capped feed", async () => {
      const feed = await getRecentActivity(3);
      assert.ok(feed.length <= 3);
      assert.ok(feed.length > 0);
      for (const item of feed) {
        assert.ok(typeof item.kind === "string");
        assert.ok(item.at instanceof Date);
        assert.ok(typeof item.tenantName === "string");
      }
      // Descending by time.
      for (let i = 1; i < feed.length; i++) {
        assert.ok(feed[i - 1].at.getTime() >= feed[i].at.getTime());
      }
    });

    await t.test("getTenantDetail returns members + counts, or null when missing", async () => {
      const detail = await getTenantDetail(a.id);
      assert.ok(detail);
      assert.equal(detail!.tenant.name, "Acme Films");
      assert.equal(detail!.counts.users, 2);
      assert.equal(detail!.counts.estimates, 3);
      assert.equal(detail!.counts.projects, 1);
      assert.equal(detail!.members.length, 2);
      assert.equal(await getTenantDetail("does_not_exist"), null);
    });

    // ── the reserved baseline tenant is a fixture, not a customer ────────
    //
    // scripts/seed-pe-baseline.ts upserts it ACTIVE on every deploy, with no
    // membership and nobody able to sign in as it. Counted, it overstated
    // active tenants by one and showed up as a workspace whose onboarding
    // never started. Everything above ran before it existed, so those numbers
    // are the customers-only baseline these assertions must reproduce.
    const { PE_BASELINE_TENANT_ID, PE_BASELINE_SLUG } = await import("../../lib/pe-baseline");
    await prismaUnsafe.tenant.create({
      data: {
        id: PE_BASELINE_TENANT_ID,
        slug: PE_BASELINE_SLUG,
        name: "PE Baseline",
        status: "ACTIVE",
      },
    });

    await t.test("getPlatformOverview counts customers only", async () => {
      const o = await getPlatformOverview();
      assert.equal(o.tenants.total, 4, "the reserved tenant is not a company");
      assert.equal(o.tenants.active, 2, "A and D, not the baseline fixture");
    });

    await t.test("listTenantsWithActivity omits the reserved tenant", async () => {
      const rows = await listTenantsWithActivity();
      assert.equal(rows.length, 4);
      assert.ok(!rows.some((r) => r.id === PE_BASELINE_TENANT_ID));
    });

    await t.test("getHealthSignals does not flag the reserved tenant", async () => {
      const h = await getHealthSignals();
      // The load-bearing one: seeded ACTIVE with zero estimates forever, it
      // would otherwise read as a customer who stalled during onboarding.
      assert.deepEqual(h.emptyActive.map((x) => x.id), [d.id]);
      assert.ok(!h.billingIssues.some((x) => x.id === PE_BASELINE_TENANT_ID));
    });

    await t.test("getRecentActivity never announces the reserved tenant", async () => {
      const feed = await getRecentActivity(50);
      assert.ok(feed.length > 0);
      assert.ok(
        !feed.some((item) => item.tenantName === "PE Baseline"),
        "'New company: PE Baseline' is not a real signup"
      );
    });

    await t.test("rows owned by the reserved tenant stay out of the totals", async () => {
      // The real baseline tenant owns only reference rows today. These are
      // defensive: a future curated baseline that carries its own example work
      // must still not inflate customer totals.
      const baselineClient = await prismaUnsafe.client.create({
        data: { tenantId: PE_BASELINE_TENANT_ID, name: "Unassigned", isDefault: true },
      });
      await prismaUnsafe.estimate.create({
        data: {
          tenantId: PE_BASELINE_TENANT_ID,
          clientId: baselineClient.id,
          title: "Baseline example",
        },
      });
      await prismaUnsafe.project.create({
        data: {
          tenantId: PE_BASELINE_TENANT_ID,
          clientId: baselineClient.id,
          name: "Baseline example project",
        },
      });
      await prismaUnsafe.membership.create({
        data: {
          tenantId: PE_BASELINE_TENANT_ID,
          clerkUserId: "u_baseline",
          email: "baseline@internal.test",
          role: "OWNER",
        },
      });

      const o = await getPlatformOverview();
      assert.equal(o.users, 3, "customer memberships only");
      assert.equal(o.estimates, 4, "customer estimates only");
      assert.equal(o.projects, 1, "customer projects only");

      const feed = await getRecentActivity(50);
      assert.ok(!feed.some((item) => item.tenantName === "PE Baseline"));
    });

    await t.test("getTenantDetail 404s for the reserved tenant", async () => {
      // The row exists; the console must still refuse to render a reference
      // fixture as a customer space. Null is what makes the page notFound().
      assert.ok(
        await prismaUnsafe.tenant.findUnique({ where: { id: PE_BASELINE_TENANT_ID } }),
        "the fixture is present, so null below is the exclusion and not a missing row"
      );
      assert.equal(await getTenantDetail(PE_BASELINE_TENANT_ID), null);

      // Still resolves a real customer, and still null for a bogus id.
      const real = await getTenantDetail(a.id);
      assert.equal(real?.tenant.name, "Acme Films");
      assert.equal(await getTenantDetail("does_not_exist"), null);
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

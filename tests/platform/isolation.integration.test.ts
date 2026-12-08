/**
 * Tenant isolation, INTEGRATION (S2/S3 acceptance criteria, run against a
 * real Postgres).
 *
 * Database resolution order:
 *  1. TEST_DATABASE_URL env (any reachable Postgres, e.g. a Neon branch)
 *  2. In-process ephemeral Postgres via @electric-sql/pglite + pglite-socket
 *     (no external services needed)
 *  3. Neither works → the test SKIPS with a clear message. The pure-transform
 *     suite (tenant-scope.test.ts) still covers the scoping logic offline.
 *
 * Acceptance being proven (from the launch plan):
 *  - create in scope A stamps tenantId=A
 *  - findMany/count in scope B cannot read A
 *  - PlanTier/StripeEvent are exempt (work with no tenant context)
 *  - scoped ops outside a context fail closed
 *  - updateMany/deleteMany in B cannot touch A's rows
 *  - tenant-db wrappers cannot fetch cross-tenant rows by id
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { withTenant } from "../../lib/tenant-context";
import { startDatabase } from "./helpers/ephemeral-db";

describe("tenant isolation (integration)", () => {
  test("full isolation acceptance", async (t) => {
    const db = await startDatabase();
    if (!db) {
      t.skip(
        "no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)",
      );
      return;
    }

    // Imports are lazy so merely loading this file never constructs a client.
    const { PrismaClient } = await import("@prisma/client");
    const { buildScopedClient } = await import("../../lib/prisma");
    const base = new PrismaClient({ datasourceUrl: db.url });
    const prisma = buildScopedClient(base);

    try {
      // Arrange: two tenants, created OUTSIDE any scope via the base client
      // (what prisma/seed.ts and platform-admin do).
      const a = await base.tenant.create({
        data: { slug: `a-${Date.now()}`, name: "Tenant A" },
      });
      const b = await base.tenant.create({
        data: { slug: `b-${Date.now()}`, name: "Tenant B" },
      });
      const asA = <T>(fn: () => T | Promise<T>) =>
        withTenant({ tenantId: a.id }, fn);
      const asB = <T>(fn: () => T | Promise<T>) =>
        withTenant({ tenantId: b.id }, fn);

      // 1. createScoped supplies tenantId from the scope (Prisma's types
      // require it even though the runtime extension also stamps it).
      const { createScoped } = await import("../../lib/tenant-db");
      const created = await asA(() =>
        createScoped(prisma.membership, {
          clerkUserId: "user_1",
          email: "one@a.test",
        }),
      );
      assert.equal(created.tenantId, a.id);

      // 2. caller-supplied foreign tenantId on create is overridden.
      const stamped = await asA(() =>
        prisma.membership.create({
          data: { clerkUserId: "user_2", email: "two@a.test", tenantId: b.id },
        }),
      );
      assert.equal(stamped.tenantId, a.id);

      // 3. scope B cannot read A's rows.
      const seenFromB = await asB(() => prisma.membership.findMany());
      assert.equal(seenFromB.length, 0);

      // 4. count is scoped.
      assert.equal(await asB(() => prisma.membership.count()), 0);
      assert.equal(await asA(() => prisma.membership.count()), 2);

      // 5. updateMany/deleteMany from B cannot touch A's rows.
      const upd = await asB(() =>
        prisma.membership.updateMany({ data: { role: "ADMIN" } }),
      );
      assert.equal(upd.count, 0);
      const del = await asB(() => prisma.membership.deleteMany({}));
      assert.equal(del.count, 0);
      assert.equal(await base.membership.count(), 2);

      // 6. scoped ops outside any tenant context fail closed.
      await assert.rejects(async () => await prisma.membership.findMany());

      // 7. platform models are exempt, no context required.
      await prisma.planTier.upsert({
        where: { key: "STUDIO" },
        create: {
          key: "STUDIO",
          name: "Studio",
          priceMonthlyCents: 9900,
          priceYearlyCents: 99000,
          seatLimit: 2,
        },
        update: {},
      });
      const tiers = await prisma.planTier.findMany();
      assert.ok(tiers.length >= 1);
      await prisma.stripeEvent.create({
        data: { id: `evt_${Date.now()}`, type: "test", payload: {} },
      });

      // 8. tenant-db wrappers: cross-tenant fetch by id returns null.
      const { findByIdScoped, updateByIdScoped, deleteByIdScoped } =
        await import("../../lib/tenant-db");
      const fromA = await asA(() =>
        findByIdScoped(prisma.membership, created.id),
      );
      assert.ok(fromA, "owner tenant can fetch by id");
      const fromB = await asB(() =>
        findByIdScoped(prisma.membership, created.id),
      );
      assert.equal(fromB, null, "foreign tenant must not fetch by id");

      // updateByIdScoped/deleteByIdScoped respect tenancy the same way.
      assert.equal(
        await asB(() =>
          updateByIdScoped(prisma.membership, created.id, { role: "ADMIN" }),
        ),
        0,
      );
      assert.equal(
        await asB(() => deleteByIdScoped(prisma.membership, created.id)),
        0,
      );
      assert.equal(
        await asA(() =>
          updateByIdScoped(prisma.membership, created.id, { role: "ADMIN" }),
        ),
        1,
      );

      // 9. findUnique through the extension: allowed with tenant-carrying
      // composite where, refused when the context doesn't match.
      const viaComposite = await asA(() =>
        prisma.membership.findUnique({
          where: {
            tenantId_clerkUserId: { tenantId: a.id, clerkUserId: "user_1" },
          },
        }),
      );
      assert.ok(viaComposite);
      await assert.rejects(
        asB(() =>
          prisma.membership.findUnique({
            where: {
              tenantId_clerkUserId: { tenantId: a.id, clerkUserId: "user_1" },
            },
          }),
        ),
      );
    } finally {
      await base.$disconnect();
      await db.stop();
    }
  });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { startDatabase } from "./helpers/ephemeral-db";

test("billing capacity uses add-on seats and active-production limits", async (t) => {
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
    const {
      assertActiveProjectAvailable,
      assertSeatAvailableForWorkspace,
      seatCapacity,
    } = await import("../../lib/billing/capacity");
    const { PlanLimitError } = await import("../../lib/billing/plan-tiers");

    await prismaUnsafe.planTier.create({
      data: {
        key: "STUDIO",
        name: "Producer",
        priceMonthlyCents: 14_900,
        priceYearlyCents: 149_000,
        seatLimit: 1,
        activeProjectLimit: 2,
      },
    });
    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "capacity", name: "Capacity Films", extraSeatCount: 2 },
    });

    await withTenant({ tenantId: tenant.id }, async () => {
      await prisma.membership.createMany({
        data: [
          { tenantId: tenant.id, clerkUserId: "u1", email: "one@example.com" },
          { tenantId: tenant.id, clerkUserId: "u2", email: "two@example.com" },
        ],
      });
      await prisma.membershipInvite.create({
        data: {
          tenantId: tenant.id,
          email: "three@example.com",
          tokenHash: "capacity-token-hash",
          expiresAt: new Date(Date.now() + 60_000),
          invitedByUserId: "u1",
        },
      });
      const seats = await seatCapacity(tenant.id);
      assert.deepEqual(
        { used: seats.used, included: seats.included, extra: seats.extra, limit: seats.limit },
        { used: 3, included: 1, extra: 2, limit: 3 },
      );
      /* The tier's key is STUDIO and its name is Producer, and Studio is the
         name of the LARGER tier above it. The workspace-access page derived
         its label by title-casing the key, so a workspace on the 1-seat
         Producer plan was told it was on Studio while being refused the 5
         seats Studio includes. The name has to come from the row. */
      assert.equal(seats.planName, "Producer");
      assert.equal(seats.planTier, "STUDIO");
      await assert.rejects(
        assertSeatAvailableForWorkspace(tenant.id),
        PlanLimitError,
      );

      const client = await prisma.client.create({
        data: { tenantId: tenant.id, name: "Unassigned" },
      });
      await prisma.project.createMany({
        data: [
          { tenantId: tenant.id, name: "One", clientId: client.id, status: "ACTIVE" },
          { tenantId: tenant.id, name: "Two", clientId: client.id, status: "production" },
        ],
      });
      await assert.rejects(assertActiveProjectAvailable(tenant.id), PlanLimitError);
      await prisma.project.updateMany({ where: { name: "One" }, data: { status: "COMPLETE" } });
      await assert.doesNotReject(assertActiveProjectAvailable(tenant.id));
    });

    await prismaUnsafe.$disconnect();
  } finally {
    await db.stop();
  }
});

test("Free and the plan take their live-production limits from the plan rows, and a missing row is never unlimited", async (t) => {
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
    const { assertActiveProjectAvailable } = await import("../../lib/billing/capacity");
    const { PlanLimitError } = await import("../../lib/billing/plan-tiers");

    // The migration, not the hand-run seed, puts these rows in every database.
    const rows = await prismaUnsafe.planTier.findMany({
      where: { key: { in: ["FREE", "SOLO"] } },
      orderBy: { key: "asc" },
      select: { key: true, activeProjectLimit: true, seatLimit: true },
    });
    assert.deepEqual(rows, [
      { key: "FREE", activeProjectLimit: 1, seatLimit: 1 },
      // The one plan sold: unlimited live jobs and seats (20261207000000_one_plan_49).
      { key: "SOLO", activeProjectLimit: null, seatLimit: 10_000 },
    ]);

    const free = await prismaUnsafe.tenant.create({
      data: { slug: "free-plan", name: "Free Films", planTier: "FREE" },
    });
    await withTenant({ tenantId: free.id }, async () => {
      await assert.doesNotReject(assertActiveProjectAvailable(free.id));
      const client = await prisma.client.create({ data: { tenantId: free.id, name: "Unassigned" } });
      await prisma.project.create({
        data: { tenantId: free.id, name: "Only job", clientId: client.id, status: "ACTIVE" },
      });
      await assert.rejects(assertActiveProjectAvailable(free.id), PlanLimitError);
    });

    /* With the Free row gone, the limit comes from the catalog. It used to read
       a missing row as unlimited, which on Free would have handed a workspace
       that pays nothing an open-ended number of live jobs. */
    await prismaUnsafe.planTier.delete({ where: { key: "FREE" } });
    await withTenant({ tenantId: free.id }, async () => {
      await assert.rejects(assertActiveProjectAvailable(free.id), PlanLimitError);
    });

    /* The plan has no live-job cap, from its row or, with the row gone, from
       the catalog. */
    const paid = await prismaUnsafe.tenant.create({
      data: { slug: "one-plan", name: "Plan Films", planTier: "SOLO" },
    });
    await withTenant({ tenantId: paid.id }, async () => {
      const client = await prisma.client.create({ data: { tenantId: paid.id, name: "Unassigned" } });
      await prisma.project.createMany({
        data: ["One", "Two", "Three", "Four", "Five", "Six"].map((name) => ({
          tenantId: paid.id,
          name,
          clientId: client.id,
          status: "ACTIVE",
        })),
      });
      await assert.doesNotReject(assertActiveProjectAvailable(paid.id));
      await prismaUnsafe.planTier.delete({ where: { key: "SOLO" } });
      await assert.doesNotReject(assertActiveProjectAvailable(paid.id));
    });

    await prismaUnsafe.$disconnect();
  } finally {
    await db.stop();
  }
});

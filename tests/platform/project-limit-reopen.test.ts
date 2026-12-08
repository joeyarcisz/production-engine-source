/**
 * Reopening or restoring a job holds the live-job limit.
 *
 * Creating a job checks the plan cap, but a closed job PATCHed back to a live
 * status, or a deleted job restored, made a job live with no check. Close,
 * create, reopen walked a Free workspace past its limit without bound.
 *
 * The status PATCH is driven through `updateProject`, the shared write the
 * route calls. The restore route needs a signed-in session, so it is covered
 * through `assertProjectMayGoLive`, the one function it calls, plus a source
 * check that the route calls it before clearing `deletedAt`.
 */
import { test } from "node:test";
import type { ProjectStatus } from "@prisma/client";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startDatabase } from "./helpers/ephemeral-db";

test("reopening or restoring a job meets the live-job limit", async (t) => {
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
    const { assertProjectMayGoLive, isLiveProjectStatus } = await import(
      "../../lib/billing/capacity"
    );
    const { PlanLimitError } = await import("../../lib/billing/plan-tiers");
    const { updateProject } = await import("../../lib/services/projects");
    const { EXAMPLE_PROJECT_ID } = await import("../../lib/example-project");

    // The migrations seed the plan rows; pin Free to one live job.
    await prismaUnsafe.planTier.upsert({
      where: { key: "FREE" },
      update: { activeProjectLimit: 1 },
      create: {
        key: "FREE",
        name: "Free",
        priceMonthlyCents: 0,
        priceYearlyCents: 0,
        seatLimit: 1,
        activeProjectLimit: 1,
      },
    });
    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "reopen-limit", name: "Reopen Limit Films", planTier: "FREE" },
    });

    assert.equal(isLiveProjectStatus("production"), true);
    assert.equal(isLiveProjectStatus("closed"), false);
    assert.equal(isLiveProjectStatus("COMPLETE"), false);

    await withTenant({ tenantId: tenant.id }, async () => {
      const client = await prisma.client.create({
        data: { tenantId: tenant.id, name: "Northgate Brands" },
      });
      const make = (name: string, status: ProjectStatus, deletedAt: Date | null = null) =>
        prisma.project.create({
          data: { tenantId: tenant.id, name, clientId: client.id, status, deletedAt },
        });
      const patch = (projectId: string, status: ProjectStatus) =>
        updateProject({ projectId, buildData: async () => ({ status }) });
      const statusOf = async (id: string) =>
        (await prisma.project.findFirst({ where: { id }, select: { status: true } }))?.status;

      const closed = await make("Closed Job", "closed");

      // (b) No live jobs: the closed job may come back.
      await assert.doesNotReject(patch(closed.id, "production"));
      assert.equal(await statusOf(closed.id), "production");

      // (c) Live to live is never blocked, nor is closing.
      await assert.doesNotReject(patch(closed.id, "post_production"));
      await assert.doesNotReject(patch(closed.id, "closed"));

      // (a) One live job fills Free; the closed job cannot come back.
      const live = await make("Live Job", "production");
      await assert.rejects(patch(closed.id, "production"), PlanLimitError);
      assert.equal(await statusOf(closed.id), "closed");
      // Moving to another inactive status stays allowed.
      await assert.doesNotReject(patch(closed.id, "archived"));

      // (c) At the limit, the live job moves between live statuses freely.
      await assert.doesNotReject(patch(live.id, "pre_production"));

      // (d) A deleted live job cannot be restored at the limit.
      const deletedLive = await make("Deleted Live", "production", new Date());
      await assert.rejects(
        assertProjectMayGoLive(tenant.id, deletedLive, { restore: true }),
        PlanLimitError,
      );
      // (e) A deleted closed job can.
      const deletedClosed = await make("Deleted Closed", "closed", new Date());
      await assert.doesNotReject(
        assertProjectMayGoLive(tenant.id, deletedClosed, { restore: true }),
      );

      // The wrap reopen writes status "wrap" and clears deletedAt: same limit.
      await assert.rejects(
        assertProjectMayGoLive(tenant.id, deletedClosed, { status: "wrap", restore: true }),
        PlanLimitError,
      );

      // The guided example is exempt, as it is from the count.
      await assert.doesNotReject(
        assertProjectMayGoLive(
          tenant.id,
          { id: EXAMPLE_PROJECT_ID, status: "pre_production", deletedAt: new Date() },
          { restore: true },
        ),
      );
    });

    await prismaUnsafe.$disconnect();
  } finally {
    await db.stop();
  }
});

test("the restore route checks the limit before it clears deletedAt", () => {
  const source = readFileSync("app/api/production/projects/[id]/restore/route.ts", "utf8");
  const check = source.indexOf("assertProjectMayGoLive(");
  const write = source.indexOf("deletedAt: null");
  assert.notEqual(check, -1);
  assert.ok(check < write, "the limit check must come before the restore write");
  assert.match(source, /error instanceof PlanLimitError/);
});

test("the wrap reopen route checks the limit before it writes status wrap", () => {
  const source = readFileSync("app/api/wrap/projects/[id]/reopen/route.ts", "utf8");
  const check = source.indexOf("assertProjectMayGoLive(");
  const write = source.indexOf('status: "wrap",\n          closedAt');
  assert.notEqual(check, -1);
  assert.notEqual(write, -1);
  assert.ok(check < write, "the limit check must come before the reopen write");
  assert.match(source, /error instanceof PlanLimitError/);
});

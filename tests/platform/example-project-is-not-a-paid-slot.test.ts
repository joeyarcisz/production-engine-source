/**
 * The guided example must not spend a production the plan sells.
 *
 * Every new workspace is seeded with a guided example project, and the seeder
 * gives it status `pre_production`, which is not one of the inactive
 * statuses the plan cap ignores. So the cap counted it, and a Producer
 * workspace that paid for five active productions could open four until it
 * deleted a demo it never created.
 *
 * The sharp edge is not the arithmetic. `assertActiveProjectAvailable` also
 * runs inside the client approval transaction (lib/estimate-response.ts), so
 * the slot the demo was holding could be the one that stopped a real client's
 * approval from ever becoming a project.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startDatabase } from "./helpers/ephemeral-db";

test("the guided example does not consume a paid production slot", async (t) => {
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
    const { assertActiveProjectAvailable } = await import(
      "../../lib/billing/capacity"
    );
    const { PlanLimitError } = await import("../../lib/billing/plan-tiers");
    const { EXAMPLE_PROJECT_ID } = await import("../../lib/example-project");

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
      data: { slug: "example-slot", name: "Example Slot Films" },
    });

    await withTenant({ tenantId: tenant.id }, async () => {
      const client = await prisma.client.create({
        data: { tenantId: tenant.id, name: "Northgate Brands" },
      });

      // Exactly what a brand-new workspace looks like: the seeded example,
      // in the status the seeder writes.
      await prisma.project.create({
        data: {
          id: EXAMPLE_PROJECT_ID,
          tenantId: tenant.id,
          name: "Example: Beverage Launch Film",
          clientId: client.id,
          status: "pre_production",
        },
      });

      // The producer opens their first two real jobs. Both must be allowed:
      // the plan sold two, and the demo is not one of them.
      await assert.doesNotReject(assertActiveProjectAvailable(tenant.id));
      await prisma.project.create({
        data: { tenantId: tenant.id, name: "Real One", clientId: client.id, status: "ACTIVE" },
      });
      await assert.doesNotReject(assertActiveProjectAvailable(tenant.id));
      await prisma.project.create({
        data: { tenantId: tenant.id, name: "Real Two", clientId: client.id, status: "production" },
      });

      // Two of their own is the limit, and now the cap is real.
      await assert.rejects(assertActiveProjectAvailable(tenant.id), PlanLimitError);

      // And the demo is still there, excluded from the count, not deleted.
      const stillSeeded = await prisma.project.findUnique({
        where: { id: EXAMPLE_PROJECT_ID },
        select: { id: true, status: true },
      });
      assert.equal(stillSeeded?.status, "pre_production");
    });

    await prismaUnsafe.$disconnect();
  } finally {
    await db.stop();
  }
});

/**
 * A plan limit reached during a client's approval is not a server error.
 *
 * `PlanLimitError` is not an `EstimateResponseError`, so before this it fell
 * through to each route's generic branch, and both of those tell the client to
 * try again. A retry cannot succeed: the workspace is still at its limit.
 */
test("the public approve routes classify a plan limit before their generic branch", () => {
  const routes = [
    "app/api/estimates/public/[token]/respond/route.ts",
    "app/estimate/options/[token]/respond/route.ts",
  ];

  for (const route of routes) {
    const source = readFileSync(route, "utf8");

    const planLimit = source.indexOf("error instanceof PlanLimitError");
    assert.notEqual(
      planLimit,
      -1,
      `${route} does not classify PlanLimitError, so a workspace at its production limit answers a client's approval with a generic error.`,
    );

    // The generic branch is whatever this route falls through to. It must come
    // after the PlanLimitError check, or the check is unreachable in practice.
    const generic = source.indexOf('logError({ route: "POST ');
    assert.notEqual(generic, -1, `${route} lost its generic logError branch`);
    assert.ok(
      planLimit < generic,
      `${route} checks PlanLimitError after its generic branch, so the generic message wins.`,
    );

    // The producer's plan name and limit live in PlanLimitError.message
    // ("Producer supports 5 active productions"). That is the studio's
    // billing, and this response goes to their client.
    const branch = source.slice(planLimit, generic);
    assert.doesNotMatch(
      branch,
      /error\.message/,
      `${route} passes the plan-limit message through to the client, which names the studio's plan and limit.`,
    );
  }
});

/** The message the options page prints for that code must not invite a retry. */
test("the options page has a message for the capacity code", () => {
  const page = readFileSync("app/estimate/options/[token]/page.tsx", "utf8");
  const respond = readFileSync("app/estimate/options/[token]/respond/route.ts", "utf8");

  assert.match(
    respond,
    /error: "capacity"/,
    "the respond route no longer redirects with the capacity code",
  );
  assert.match(
    page,
    /case "capacity":/,
    'the options page has no case for "capacity", so it prints nothing when an approval is blocked by the plan limit',
  );
});

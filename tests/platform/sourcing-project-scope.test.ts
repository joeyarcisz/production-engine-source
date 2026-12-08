/**
 * Sourcing opened from a project (?project=<id>) reads that job's quotes only.
 * Opened on its own it reads the workspace: unattached quotes and live
 * projects' quotes, never a deleted project's. The Budget tab's quote links
 * carry the project so the filtered page is where they land.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { startDatabase } from "./helpers/ephemeral-db";
import { sourcingHref } from "../../lib/sourcing-scope";

test("sourcingHref carries the project, and the Budget tab uses it", () => {
  assert.equal(sourcingHref(), "/app/vendors/quotes");
  assert.equal(sourcingHref("p 1"), "/app/vendors/quotes?project=p%201");

  const budget = readFileSync(
    "app/app/production/projects/[id]/tabs/BudgetTab.tsx",
    "utf8",
  );
  assert.ok(!budget.includes('href="/app/vendors/quotes"'), "no unscoped Sourcing link is left in the Budget tab");
  assert.equal(budget.match(/sourcingHref\(projectId\)/g)?.length, 2);
});

test("the quote scope is one project when given, the live workspace otherwise", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error("the sourcing-scope proof could not start a database; do not skip it in CI.");
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe, prisma } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { sourcingQuoteWhere } = await import("../../lib/sourcing-scope");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "sourcing-scope", name: "Sourcing scope" } });
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Client" } });
    const project = (name: string, deletedAt: Date | null = null) =>
      prismaUnsafe.project.create({ data: { tenantId: tenant.id, clientId: client.id, name, deletedAt } });
    const spot = await project("Spot");
    const other = await project("Other");
    const gone = await project("Gone", new Date());
    const vendor = await prismaUnsafe.vendor.create({ data: { tenantId: tenant.id, name: "Grip house" } });
    const quote = (projectId: string | null) =>
      prismaUnsafe.vendorQuote.create({ data: { tenantId: tenant.id, vendorId: vendor.id, projectId } });
    await quote(spot.id);
    await quote(spot.id);
    await quote(other.id);
    await quote(gone.id);
    await quote(null);

    const count = (projectId: string | null) =>
      withTenant({ tenantId: tenant.id }, () =>
        prisma.vendorQuote.count({ where: sourcingQuoteWhere(projectId) }),
      );

    assert.equal(await count(spot.id), 2, "one project's quotes only");
    assert.equal(await count(null), 4, "unattached plus live projects; the deleted project's quote is out");
    assert.equal(await count(gone.id), 0, "a deleted project scopes to nothing");
  } finally {
    await db.stop();
  }
});

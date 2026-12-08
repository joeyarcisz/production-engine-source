/**
 * The project list carries a badge on each project with client requests
 * still waiting on the producer. It counts exactly the rows the Client
 * Requests tab lists, only within the workspace, and only for a member who
 * can open that tab.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("open client requests are counted per project, per workspace, for members who can read them", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error("the request-badge proof could not start a database; do not skip it in CI.");
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { openClientRequestCounts } = await import("../../lib/client-request-counts");

    const seed = async (slug: string) => {
      const tenant = await prismaUnsafe.tenant.create({ data: { slug, name: slug } });
      const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: `${slug} client` } });
      const project = await prismaUnsafe.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: `${slug} spot` } });
      const quiet = await prismaUnsafe.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: `${slug} quiet` } });
      return { tenant, project, quiet };
    };
    const a = await seed("badges-a");
    const b = await seed("badges-b");

    const task = (tenantId: string, projectId: string, assignedTo: string, status: string) =>
      prismaUnsafe.portalTask.create({
        data: { tenantId, projectId, title: "Swap the end card", createdBy: "client", createdByName: "Client", assignedTo, status },
      });
    await task(a.tenant.id, a.project.id, "producer", "todo");
    await task(a.tenant.id, a.project.id, "producer", "in_progress");
    await task(a.tenant.id, a.project.id, "producer", "done");
    await task(a.tenant.id, a.project.id, "client", "todo");
    await task(b.tenant.id, b.project.id, "producer", "todo");

    const asA = <T,>(fn: () => Promise<T>) => withTenant({ tenantId: a.tenant.id }, fn);

    const owner = await asA(() => openClientRequestCounts({ role: "OWNER", sections: null }));
    assert.ok(owner, "an owner can open Client Requests, so the counts are read");
    assert.equal(owner.get(a.project.id), 2, "open producer requests only: not done ones, not the client's own");
    assert.equal(owner.get(a.quiet.id), undefined, "a project with nothing waiting has no count");
    assert.equal(owner.get(b.project.id), undefined, "another workspace's requests never appear");

    const noPortal = await asA(() => openClientRequestCounts({ role: "MEMBER", sections: ["production"] }));
    assert.equal(noPortal, null, "a member who cannot open Client Requests is served no count");

    const withPortal = await asA(() => openClientRequestCounts({ role: "MEMBER", sections: ["production", "portal"] }));
    assert.equal(withPortal?.get(a.project.id), 2);
  } finally {
    await db.stop();
  }
});

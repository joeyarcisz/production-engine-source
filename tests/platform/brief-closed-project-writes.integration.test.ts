/**
 * A closed job's brief reads; a live bid's brief still writes.
 *
 * A closed job's Scope page redirects to its Bids brief, and the brief routes
 * checked the tenant and nothing else, so the job that Wrap had closed could
 * still have its brief edited, its scope regenerated and its estimate re-run.
 * Promote was worse: it took the closed job's `deletedAt` for a deleted job and
 * re-created, leaving the brief pointing at a second, new project.
 *
 * tests/platform/closed-project-writes-refused.test.ts holds every brief write
 * route to the guard by source. This runs the real routes against a real
 * database, so the guard's line between closed, deleted and open is exercised:
 * only a closed job refuses. A deleted job's brief is a live bid again, and a
 * brief with no job, or an open one, writes as before.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { startDatabase } from "./helpers/ephemeral-db";

/**
 * The session boundary and the side effects a refused write never reaches.
 * The database, its tenant extension and the guard itself stay real.
 */
const FIXTURE = `
export const authorizeRequest = async () => null;
export const requireAdminUser = async () => ({ id: "producer", tenantId: globalThis.__briefClosedTenantId });
export const withTenantRoute = (handler) => handler;
export const withAppTenant = async (fn) => fn();
export const requireSection = async () => null;
export class NoSessionError extends Error {}
export class TenantNotWritableError extends Error {}
export class PlanLimitError extends Error {}
export const logActivity = async () => {};
export const logError = () => {};
export const enqueueWebhookEvent = async () => {};
export const projectCreatedEvent = () => ({});
export const seedProjectBudgetFromEstimate = async () => {};
export const buildProjectRiskSeeds = () => [];
export const assertActiveProjectAvailable = async () => {};
export const scopeReadHref = (id) => "/app/intake/" + id;
`;
const STUBBED =
  /^@\/lib\/(admin-auth|route-tenant|app-auth|section-access|billing\/enforcement|billing\/plan-tiers|billing\/capacity|activity|logger|webhooks|estimate-budget|project-engine\/promote-handoff|intake\/pipeline)$/;

async function loadRoute(directory: string, route: string) {
  const compiled = await build({
    entryPoints: [resolve(route)],
    bundle: true, platform: "node", format: "esm", write: false,
    plugins: [{ name: "brief-route-fixture", setup(builder) {
      builder.onResolve({ filter: STUBBED }, (args) => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: FIXTURE }));
      // One Prisma client for the routes, the guard and this test, so the
      // tenant scope the test enters is the one the routes query under.
      builder.onResolve({ filter: /^(@\/lib\/prisma|\.\/prisma)$/ }, () => ({ path: resolve("lib/prisma.ts"), external: true }));
      builder.onResolve({ filter: /^@prisma\/client$/ }, () => ({ path: resolve("node_modules/@prisma/client/default.js"), external: true }));
      builder.onResolve({ filter: /^next\/server$/ }, () => ({ path: "response", namespace: "response" }));
      builder.onLoad({ filter: /.*/, namespace: "response" }, () => ({ contents: "export const NextResponse = Response;" }));
    } }],
  });
  const modulePath = join(directory, `${route.replace(/[^\w]+/g, "-")}.mjs`);
  await writeFile(modulePath, compiled.outputFiles[0].text);
  return import(pathToFileURL(modulePath).href);
}

test("a closed job's brief refuses writes; an open, deleted or unlinked one accepts them", async () => {
  delete process.env.TEST_DATABASE_URL;
  const db = await startDatabase();
  assert.ok(db, "requires isolated local database");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const directory = await mkdtemp(join(tmpdir(), "brief-closed-project-"));
  try {
    const briefRoute = await loadRoute(directory, "app/api/scope-engine/briefs/[id]/route.ts");
    const correctRoute = await loadRoute(directory, "app/api/app/intake/[briefId]/correct/route.ts");
    const promoteRoute = await loadRoute(directory, "app/api/scope-engine/briefs/[id]/promote/route.ts");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "brief-closed", name: "Synthetic studio" } });
    const other = await prismaUnsafe.tenant.create({ data: { slug: "brief-closed-other", name: "Other studio" } });
    (globalThis as { __briefClosedTenantId?: string }).__briefClosedTenantId = tenant.id;

    await withTenant({ tenantId: tenant.id }, async () => {
      const client = await prisma.client.create({ data: { tenantId: tenant.id, name: "Synthetic client" } });
      const closedAt = new Date("2026-09-20T00:00:00Z");
      const project = (name: string, data: object = {}) =>
        prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name, phase: "pre_pro", ...data } });
      const openJob = await project("Open job");
      // What POST /api/wrap/projects/[id]/close writes.
      const closedJob = await project("Closed job", { phase: "closed", status: "closed", closedAt, deletedAt: closedAt });
      // What DELETE /api/production/projects/[id] writes: deletedAt, phase kept.
      const deletedJob = await project("Deleted job", { deletedAt: new Date() });
      const brief = (title: string, projectId: string | null) =>
        prisma.brief.create({ data: { tenantId: tenant.id, clientId: client.id, title, rawText: "One interview",
          market: "Austin", projectId, status: projectId ? "promoted" : "draft" } });
      const unlinked = await brief("No job", null);
      const ofOpen = await brief("Open job brief", openJob.id);
      const ofClosed = await brief("Closed job brief", closedJob.id);
      const ofDeleted = await brief("Deleted job brief", deletedJob.id);

      const params = (id: string) => ({ params: Promise.resolve({ id, briefId: id }) });
      const patch = (id: string, market: string) => briefRoute.PATCH(
        new Request(`http://localhost/api/scope-engine/briefs/${id}`, { method: "PATCH", body: JSON.stringify({ market }) }),
        params(id));
      const read = (id: string) => prisma.brief.findFirstOrThrow({ where: { id } });

      // The refusal: 409, the way out in the message, nothing written.
      const refused = await patch(ofClosed.id, "Dallas");
      assert.equal(refused.status, 409);
      assert.deepEqual(await refused.json(), { error: "Project is closed. Reopen it to edit its brief." });
      assert.equal((await read(ofClosed.id)).market, "Austin");
      assert.equal((await read(ofClosed.id)).inputsChangedAt, null);

      const archive = await briefRoute.DELETE(new Request("http://localhost", { method: "DELETE" }), params(ofClosed.id));
      assert.equal(archive.status, 409);
      assert.equal((await read(ofClosed.id)).status, "promoted");

      const correct = (id: string) => correctRoute.POST(
        new Request(`http://localhost/api/app/intake/${id}/correct`, { method: "POST", body: JSON.stringify({ text: "Two interviews" }) }),
        params(id));
      const correction = await correct(ofClosed.id);
      assert.equal(correction.status, 409);
      assert.deepEqual(await correction.json(), { error: "Project is closed. Reopen it to correct its brief." });
      assert.equal((await read(ofClosed.id)).rawText, "One interview");

      // Everything that is not a closed job writes as before.
      for (const live of [unlinked, ofOpen, ofDeleted]) {
        assert.equal((await patch(live.id, "Dallas")).status, 200, `${live.title} accepts an edit`);
        assert.equal((await read(live.id)).market, "Dallas");
        assert.equal((await correct(live.id)).status, 200, `${live.title} accepts a correction`);
        assert.equal((await read(live.id)).rawText, "Two interviews");
      }

      // A foreign workspace learns nothing: the brief is not found, not closed.
      await withTenant({ tenantId: other.id }, async () => {
        assert.equal((await patch(ofClosed.id, "Forbidden")).status, 404);
      });

      // Promote read the closed job's deletedAt as a deleted job and re-created
      // it. It is the same job, so it answers Already promoted and opens its
      // Book, the page that renders a closed job.
      const projectsBefore = await prisma.project.count();
      const promote = await promoteRoute.POST(new Request("http://localhost", { method: "POST" }), params(ofClosed.id));
      assert.equal(promote.status, 409);
      assert.deepEqual(await promote.json(), {
        error: "Already promoted",
        projectId: closedJob.id,
        href: `/app/production/projects/${closedJob.id}/book`,
      });
      assert.equal(await prisma.project.count(), projectsBefore, "no second project");
      assert.equal((await read(ofClosed.id)).projectId, closedJob.id, "the brief stays with its job");
      const openPromote = await promoteRoute.POST(new Request("http://localhost", { method: "POST" }), params(ofOpen.id));
      assert.equal(openPromote.status, 409);
      assert.equal((await openPromote.json()).href, `/app/production/projects/${openJob.id}?tab=overview`);

      // Reopening is the way out, so the same edit then goes through.
      await prisma.project.update({ where: { id: closedJob.id },
        data: { phase: "wrap", status: "wrap", closedAt: null, deletedAt: null } });
      assert.equal((await patch(ofClosed.id, "Dallas")).status, 200);
      assert.equal((await read(ofClosed.id)).market, "Dallas");
    });
  } finally {
    delete (globalThis as { __briefClosedTenantId?: string }).__briefClosedTenantId;
    await prismaUnsafe.$disconnect();
    await db.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

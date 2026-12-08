/**
 * Four more share-link routes hold the same closed-job line as the routes
 * tests/platform/share-link-closed-project.integration.test.ts already proves:
 * a job Wrap had closed refuses a new public link with 409, and revoking one
 * stays open.
 *
 * The production book link lives on the Project row itself. The budget link
 * lives on ProjectBudget, found by projectId. The cinematography plan link
 * lives on CinematographyPlan, gated by requireAdminUser and
 * assertProjectTenant rather than the standard authorizeRequest. The estimate
 * view-token route is a bid: minting refuses on a closed job, but an existing
 * token comes back unchanged (idempotent, no write), and a job moved to
 * Deleted does not refuse, because a bid outlives a deleted job the same way
 * the brief and estimate share routes already do.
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
 * The session boundary and the side effects a share route never needs. The
 * database, its tenant extension and the guard stay real.
 * requireAdminUser and assertProjectTenant back the cinematography plan
 * route's own auth path, so the test sets globalThis.__testTenantId to the
 * real tenant before calling it.
 */
const FIXTURE = `
export const authorizeRequest = async () => null;
export const requireAdminUser = async () => ({ tenantId: globalThis.__testTenantId });
export const assertProjectTenant = async () => null;
export const withTenantRoute = (handler) => handler;
export const logActivity = async () => {};
export const logError = () => {};
`;
const STUBBED = /^(@\/lib\/|\.\/)(admin-auth|route-tenant|activity|logger)$/;

async function loadRoute(directory: string, route: string) {
  const compiled = await build({
    entryPoints: [resolve(route)],
    bundle: true, platform: "node", format: "esm", write: false,
    plugins: [{ name: "link-route-fixture", setup(builder) {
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

const REFUSAL = { error: "Project is closed. Reopen it to issue a new share link." };

test("a closed job refuses a new link on the book, budget, plan and estimate routes, and still revokes one", async () => {
  delete process.env.TEST_DATABASE_URL;
  const db = await startDatabase();
  assert.ok(db, "requires isolated local database");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const directory = await mkdtemp(join(tmpdir(), "link-routes-closed-project-"));
  try {
    const bookShare = await loadRoute(directory, "app/api/production/projects/[id]/book/share/route.ts");
    const budgetShare = await loadRoute(directory, "app/api/production/projects/[id]/budget/share/route.ts");
    const planShare = await loadRoute(
      directory, "app/api/production/projects/[id]/cinematography/plans/[planId]/share/route.ts");
    const estimateViewToken = await loadRoute(directory, "app/api/estimates/[id]/view-token/route.ts");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "link-routes-closed", name: "Synthetic studio" } });
    const other = await prismaUnsafe.tenant.create({ data: { slug: "link-routes-closed-other", name: "Other studio" } });
    (globalThis as Record<string, unknown>).__testTenantId = tenant.id;

    await withTenant({ tenantId: tenant.id }, async () => {
      const client = await prisma.client.create({ data: { tenantId: tenant.id, name: "Synthetic client" } });
      const closedAt = new Date("2026-09-20T00:00:00Z");
      const liveLink = { shareToken: "a".repeat(64), shareExpiresAt: new Date("2027-01-01T00:00:00Z") };
      const project = (name: string, data: object = {}) =>
        prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name, phase: "shoot", ...data } });
      const openJob = await project("Open job");
      // What POST /api/wrap/projects/[id]/close writes.
      const closedJob = await project("Closed job", { phase: "closed", status: "closed", closedAt, deletedAt: closedAt });
      // What DELETE /api/production/projects/[id] writes: deletedAt, phase kept.
      const deletedJob = await project("Deleted job", { deletedAt: new Date() });

      const params = (id: string) => ({ params: Promise.resolve({ id }) });
      const post = (route: { POST: (r: Request, c: unknown) => Promise<Response> }, id: string) => route.POST(
        new Request(`http://localhost/api/share/${id}`, { method: "POST", body: JSON.stringify({ expiry: "7d" }) }),
        params(id));
      const del = (route: { DELETE: (r: Request, c: unknown) => Promise<Response> }, id: string) => route.DELETE(
        new Request(`http://localhost/api/share/${id}`, { method: "DELETE" }), params(id));
      const get = (route: { GET: (r: Request, c: unknown) => Promise<Response> }, id: string) => route.GET(
        new Request(`http://localhost/api/share/${id}`), params(id));

      // The Book's link lives on the Project row itself.
      await prisma.project.update({ where: { id: closedJob.id }, data: liveLink });
      const bookRefused = await post(bookShare, closedJob.id);
      assert.equal(bookRefused.status, 409);
      assert.deepEqual(await bookRefused.json(), REFUSAL);
      assert.equal((await prisma.project.findFirstOrThrow({ where: { id: closedJob.id } })).shareToken,
        liveLink.shareToken, "a refused POST does not rotate the live link");
      assert.equal((await post(bookShare, deletedJob.id)).status, 409);
      const bookIssued = await post(bookShare, openJob.id);
      assert.equal(bookIssued.status, 200);
      assert.equal((await bookIssued.json()).enabled, true);
      const bookRead = await get(bookShare, closedJob.id);
      assert.equal(bookRead.status, 200);
      const bookRevoked = await del(bookShare, closedJob.id);
      assert.equal(bookRevoked.status, 200);
      assert.equal((await bookRevoked.json()).enabled, false);
      const bookCut = await prisma.project.findFirstOrThrow({ where: { id: closedJob.id } });
      assert.equal(bookCut.shareToken, null);
      assert.equal(bookCut.shareExpiresAt, null);

      // Foreign tenant learns nothing: the record is not found, not closed.
      await withTenant({ tenantId: other.id }, async () => {
        assert.equal((await post(bookShare, closedJob.id)).status, 404);
        assert.equal((await del(bookShare, openJob.id)).status, 404);
      });
      assert.ok((await prisma.project.findFirstOrThrow({ where: { id: openJob.id } })).shareToken,
        "a foreign revoke leaves the link alone");

      // The budget's link lives on its ProjectBudget, found by projectId.
      const budgetOfClosed = await prisma.projectBudget.create({
        data: { tenantId: tenant.id, projectId: closedJob.id, ...liveLink } });
      const budgetOfOpen = await prisma.projectBudget.create({
        data: { tenantId: tenant.id, projectId: openJob.id } });
      const budgetRefused = await post(budgetShare, closedJob.id);
      assert.equal(budgetRefused.status, 409);
      assert.deepEqual(await budgetRefused.json(), REFUSAL);
      assert.equal((await prisma.projectBudget.findFirstOrThrow({ where: { id: budgetOfClosed.id } })).shareToken,
        liveLink.shareToken, "a refused POST does not rotate the live link");
      const budgetIssued = await post(budgetShare, openJob.id);
      assert.equal(budgetIssued.status, 200);
      assert.equal((await budgetIssued.json()).enabled, true);
      assert.ok((await prisma.projectBudget.findFirstOrThrow({ where: { id: budgetOfOpen.id } })).shareToken);
      const budgetRevoked = await del(budgetShare, closedJob.id);
      assert.equal(budgetRevoked.status, 200);
      assert.equal((await budgetRevoked.json()).enabled, false);
      assert.equal((await prisma.projectBudget.findFirstOrThrow({ where: { id: budgetOfClosed.id } })).shareToken, null);

      // A shot plan's link, behind requireAdminUser and assertProjectTenant.
      const planOfClosed = await prisma.cinematographyPlan.create({
        data: { tenantId: tenant.id, projectId: closedJob.id, title: "Closed job plan", ...liveLink } });
      const planOfOpen = await prisma.cinematographyPlan.create({
        data: { tenantId: tenant.id, projectId: openJob.id, title: "Open job plan" } });
      const planParams = (id: string, planId: string) => ({ params: Promise.resolve({ id, planId }) });
      const planPost = (id: string, planId: string) => planShare.POST(
        new Request("http://localhost/api/share", { method: "POST", body: JSON.stringify({ expiry: "7d" }) }),
        planParams(id, planId));
      const planDelete = (id: string, planId: string) => planShare.DELETE(
        new Request("http://localhost/api/share", { method: "DELETE" }), planParams(id, planId));
      const planRefused = await planPost(closedJob.id, planOfClosed.id);
      assert.equal(planRefused.status, 409);
      assert.deepEqual(await planRefused.json(), REFUSAL);
      assert.equal((await prisma.cinematographyPlan.findFirstOrThrow({ where: { id: planOfClosed.id } })).shareToken,
        liveLink.shareToken, "a refused POST does not rotate the live link");
      const planIssued = await planPost(openJob.id, planOfOpen.id);
      assert.equal(planIssued.status, 200);
      const planRevoked = await planDelete(closedJob.id, planOfClosed.id);
      assert.equal(planRevoked.status, 200);
      assert.ok((await prisma.cinematographyPlan.findFirstOrThrow({ where: { id: planOfClosed.id } })).shareRevokedAt);

      // The estimate's client link: only minting refuses, an existing token
      // comes back unchanged, and a deleted job's bid still mints.
      const estimate = (title: string, projectId: string | null, data: object = {}) => prisma.estimate.create({
        data: { tenantId: tenant.id, clientId: client.id, title, projectId, ...data } });
      const estimateNoToken = await estimate("Closed job estimate, no token", closedJob.id);
      const estimateWithToken = await estimate("Closed job estimate, has token", closedJob.id,
        { viewToken: "e".repeat(64) });
      const estimateOfDeleted = await estimate("Deleted job estimate, no token", deletedJob.id);
      const estimateForDelete = await estimate("Closed job estimate, to revoke", closedJob.id,
        { viewToken: "f".repeat(64) });

      const mintRefused = await estimateViewToken.POST(new Request("http://localhost", { method: "POST" }),
        params(estimateNoToken.id));
      assert.equal(mintRefused.status, 409);
      assert.deepEqual(await mintRefused.json(), REFUSAL);
      assert.equal((await prisma.estimate.findFirstOrThrow({ where: { id: estimateNoToken.id } })).viewToken, null);

      const mintIdempotent = await estimateViewToken.POST(new Request("http://localhost", { method: "POST" }),
        params(estimateWithToken.id));
      assert.equal(mintIdempotent.status, 200);
      assert.equal((await mintIdempotent.json()).viewToken, "e".repeat(64));

      const mintDeletedJob = await estimateViewToken.POST(new Request("http://localhost", { method: "POST" }),
        params(estimateOfDeleted.id));
      assert.equal(mintDeletedJob.status, 200);
      const mintedToken = (await mintDeletedJob.json()).viewToken;
      assert.ok(mintedToken, "a bid on a deleted job still mints");
      assert.equal((await prisma.estimate.findFirstOrThrow({ where: { id: estimateOfDeleted.id } })).viewToken, mintedToken);

      const estimateRevoked = await estimateViewToken.DELETE(new Request("http://localhost", { method: "DELETE" }),
        params(estimateForDelete.id));
      assert.equal(estimateRevoked.status, 200);
      assert.deepEqual(await estimateRevoked.json(), { revoked: true });
      assert.equal((await prisma.estimate.findFirstOrThrow({ where: { id: estimateForDelete.id } })).viewToken, null);

      // Reopening is the way out, so the book link then issues.
      await prisma.project.update({ where: { id: closedJob.id },
        data: { phase: "wrap", status: "wrap", closedAt: null, deletedAt: null } });
      assert.equal((await post(bookShare, closedJob.id)).status, 200);
    });
  } finally {
    delete (globalThis as Record<string, unknown>).__testTenantId;
    await prismaUnsafe.$disconnect();
    await db.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

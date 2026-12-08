/**
 * A closed job issues no new share link, and every link it has can still be
 * revoked.
 *
 * The share routes are built by one factory (lib/share-route-handler.ts), and
 * it checked the tenant and nothing else, so a job Wrap had closed could still
 * mint a fresh public link to its call sheet, schedule, brief or estimate. The
 * factory's POST now refuses a closed job with the 409 every other write
 * returns. Its DELETE does not: cutting a client off after close is the safety
 * action. The treatment link's revoke refused a closed job, which left a live
 * link its producer could not take back, so it follows the same line now.
 *
 * tests/platform/closed-project-writes-refused.test.ts holds the brief share
 * route to the factory's guard by source. This runs the real routes against a
 * real database, so the line between a production record and a bid is
 * exercised: a call sheet refuses a closed or a deleted job, while a brief or
 * an estimate refuses only a closed one, because a bid outlives a deleted job.
 *
 * The refusal body is also fed through the share panel's message helper, so
 * this proves the producer reads the reason rather than the generic
 * line.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { startDatabase } from "./helpers/ephemeral-db";
import { shareLinkCreateFailure } from "../../lib/share-link-failure";

/**
 * The session boundary and the side effects a share route never needs. The
 * database, its tenant extension, the factory and the guard stay real.
 */
const FIXTURE = `
export const authorizeRequest = async () => null;
export const withTenantRoute = (handler) => handler;
export const logActivity = async () => {};
export const logError = () => {};
`;
const STUBBED = /^(@\/lib\/|\.\/)(admin-auth|route-tenant|activity|logger)$/;

async function loadRoute(directory: string, route: string) {
  const compiled = await build({
    entryPoints: [resolve(route)],
    bundle: true, platform: "node", format: "esm", write: false,
    plugins: [{ name: "share-route-fixture", setup(builder) {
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

test("a closed job refuses a new share link and still revokes one", async () => {
  delete process.env.TEST_DATABASE_URL;
  const db = await startDatabase();
  assert.ok(db, "requires isolated local database");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const directory = await mkdtemp(join(tmpdir(), "share-link-closed-project-"));
  try {
    const callSheetShare = await loadRoute(directory, "app/api/production/callsheets/[id]/share/route.ts");
    const briefShare = await loadRoute(directory, "app/api/scope-engine/briefs/[id]/share/route.ts");
    const estimateShare = await loadRoute(directory, "app/api/estimates/[id]/share/route.ts");
    const treatmentRevoke = await loadRoute(
      directory, "app/api/production/projects/[id]/treatment/[treatmentId]/view-token/route.ts");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "share-closed", name: "Synthetic studio" } });
    const other = await prismaUnsafe.tenant.create({ data: { slug: "share-closed-other", name: "Other studio" } });

    await withTenant({ tenantId: tenant.id }, async () => {
      const client = await prisma.client.create({ data: { tenantId: tenant.id, name: "Synthetic client" } });
      const closedAt = new Date("2026-09-20T00:00:00Z");
      const project = (name: string, data: object = {}) =>
        prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name, phase: "shoot", ...data } });
      const openJob = await project("Open job");
      // What POST /api/wrap/projects/[id]/close writes.
      const closedJob = await project("Closed job", { phase: "closed", status: "closed", closedAt, deletedAt: closedAt });
      // What DELETE /api/production/projects/[id] writes: deletedAt, phase kept.
      const deletedJob = await project("Deleted job", { deletedAt: new Date() });

      // A link issued while the job was open, still live after close.
      const liveLink = { shareToken: "a".repeat(64), shareExpiresAt: new Date("2027-01-01T00:00:00Z") };
      const callSheet = (projectId: string, data: object = {}) => prisma.callSheet.create({
        data: { tenantId: tenant.id, projectId, shootDate: new Date("2026-09-10T00:00:00Z"), callTime: "07:00", ...data } });
      const sheetOfOpen = await callSheet(openJob.id);
      const sheetOfClosed = await callSheet(closedJob.id, liveLink);
      const sheetOfDeleted = await callSheet(deletedJob.id);
      const brief = (title: string, projectId: string | null) => prisma.brief.create({
        data: { tenantId: tenant.id, clientId: client.id, title, rawText: "One interview", market: "Austin", projectId } });
      const briefOfClosed = await brief("Closed job brief", closedJob.id);
      const briefOfDeleted = await brief("Deleted job brief", deletedJob.id);
      const briefUnlinked = await brief("No job", null);
      const estimate = (title: string, projectId: string | null) => prisma.estimate.create({
        data: { tenantId: tenant.id, clientId: client.id, title, projectId } });
      const estimateOfClosed = await estimate("Closed job estimate", closedJob.id);
      const estimateOfDeleted = await estimate("Deleted job estimate", deletedJob.id);
      const estimateUnlinked = await estimate("No job", null);

      type ShareRoute = { POST: typeof callSheetShare.POST; DELETE: typeof callSheetShare.DELETE };
      const params = (id: string) => ({ params: Promise.resolve({ id }) });
      const issue = (route: ShareRoute, id: string) => route.POST(
        new Request(`http://localhost/api/share/${id}`, { method: "POST", body: JSON.stringify({ expiry: "7d" }) }),
        params(id));
      const revoke = (route: ShareRoute, id: string) => route.DELETE(
        new Request(`http://localhost/api/share/${id}`, { method: "DELETE" }), params(id));

      // The refusal: 409, the way out in the message, the live link untouched.
      const refused = await issue(callSheetShare, sheetOfClosed.id);
      assert.equal(refused.status, 409);
      // What the share panel shows the producer for this answer: the server's
      // reason, not the generic line.
      assert.equal(await shareLinkCreateFailure(refused.clone()), REFUSAL.error);
      assert.deepEqual(await refused.json(), REFUSAL);
      assert.equal((await prisma.callSheet.findFirstOrThrow({ where: { id: sheetOfClosed.id } })).shareToken,
        liveLink.shareToken, "a refused POST does not rotate the live link");

      // A call sheet is the job's own record, so a deleted job refuses too, as
      // every other call sheet write does. An open job issues.
      assert.equal((await issue(callSheetShare, sheetOfDeleted.id)).status, 409);
      const issued = await issue(callSheetShare, sheetOfOpen.id);
      assert.equal(issued.status, 200);
      assert.equal((await issued.json()).enabled, true);
      assert.ok((await prisma.callSheet.findFirstOrThrow({ where: { id: sheetOfOpen.id } })).shareToken);

      // A bid refuses only a closed job. A deleted job's bid is live again, and
      // one with no job never had a job to close.
      for (const [route, closed, live] of [
        [briefShare, briefOfClosed, [briefOfDeleted, briefUnlinked]],
        [estimateShare, estimateOfClosed, [estimateOfDeleted, estimateUnlinked]],
      ] as const) {
        const bidRefused = await issue(route, closed.id);
        assert.equal(bidRefused.status, 409, `${closed.title} refuses`);
        assert.deepEqual(await bidRefused.json(), REFUSAL);
        for (const record of live) {
          assert.equal((await issue(route, record.id)).status, 200, `${record.title} issues a link`);
        }
      }
      assert.equal((await prisma.brief.findFirstOrThrow({ where: { id: briefOfClosed.id } })).shareToken, null);
      assert.equal((await prisma.estimate.findFirstOrThrow({ where: { id: estimateOfClosed.id } })).shareToken, null);

      // Revoking stays open on a closed job: the live link goes dark.
      const revoked = await revoke(callSheetShare, sheetOfClosed.id);
      assert.equal(revoked.status, 200);
      assert.equal((await revoked.json()).enabled, false);
      const cut = await prisma.callSheet.findFirstOrThrow({ where: { id: sheetOfClosed.id } });
      assert.equal(cut.shareToken, null);
      assert.equal(cut.shareExpiresAt, null);

      // The treatment link follows the same line: its revoke opens on a closed
      // job (its mint, the send route, refuses).
      const treatment = await prisma.treatment.create({ data: { tenantId: tenant.id, projectId: closedJob.id,
        version: 1, title: "Closed job treatment", createdBy: "producer", viewToken: "b".repeat(64),
        viewTokenExpiresAt: new Date("2027-01-01T00:00:00Z") } });
      const treatmentRevoked = await treatmentRevoke.DELETE(new Request("http://localhost", { method: "DELETE" }),
        { params: Promise.resolve({ id: closedJob.id, treatmentId: treatment.id }) });
      assert.equal(treatmentRevoked.status, 200);
      assert.deepEqual(await treatmentRevoked.json(), { revoked: true });
      assert.equal((await prisma.treatment.findFirstOrThrow({ where: { id: treatment.id } })).viewToken, null);

      // A foreign workspace learns nothing: the record is not found, not closed.
      await withTenant({ tenantId: other.id }, async () => {
        assert.equal((await issue(callSheetShare, sheetOfClosed.id)).status, 404);
        assert.equal((await revoke(callSheetShare, sheetOfOpen.id)).status, 404);
      });
      assert.ok((await prisma.callSheet.findFirstOrThrow({ where: { id: sheetOfOpen.id } })).shareToken,
        "a foreign revoke leaves the link alone");

      // Reopening is the way out, so the same link then issues.
      await prisma.project.update({ where: { id: closedJob.id },
        data: { phase: "wrap", status: "wrap", closedAt: null, deletedAt: null } });
      assert.equal((await issue(callSheetShare, sheetOfClosed.id)).status, 200);
      assert.equal((await issue(briefShare, briefOfClosed.id)).status, 200);
    });
  } finally {
    await prismaUnsafe.$disconnect();
    await db.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

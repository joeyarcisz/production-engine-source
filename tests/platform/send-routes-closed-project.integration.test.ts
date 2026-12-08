/**
 * A closed job's production records go out to no one. Four send routes each
 * mint a share or view token and (for the two per-recipient sheets) sync a
 * recipient ledger before an email is ever attempted, so refusing late, after
 * that write, would still leave a live link or a ledger row behind even
 * though no message left the building. Each route calls its closed-job guard
 * right after its own record lookup, before any of that.
 *
 * A call sheet, a day schedule and a talent call sheet are the job's own
 * record: they refuse a closed job and a job moved to Deleted, the same as
 * every other write to them. An estimate is a bid: only a job closed through Wrap refuses
 * it (lib/wrap-access.ts refuseIfLinkedProjectClosed, outlivesDeletedJob),
 * because a bid outlives a job moved to Deleted, and one with no job never
 * had a job to close.
 *
 * This runs the real routes against a real database, so what is proven is the
 * absence of a write: no minted token, no recipient ledger row, not merely a
 * 409 status code.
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
 * The session boundary and the side effects a send route never needs for this
 * test: auth, rate limiting, the activity log and the logger. The database,
 * its tenant extension, the closed-job guard and the recipient-ledger sync
 * stay real, because what this test proves is that those never run.
 */
const FIXTURE = `
export const authorizeRequest = async () => null;
export const withTenantRoute = (handler) => handler;
export const logActivity = async () => {};
export const logError = () => {};
export const logWarn = () => {};
export const rateLimitGuard = async () => ({ blocked: false });
export const RATE_LIMITS = { bulkEmail: {}, emailSend: {} };
export const requireAdminUser = async () => ({
  id: "test-user",
  email: "producer@example.com",
  name: "Producer",
  role: "admin",
  permissions: [],
  dashboardVariant: null,
  producerOsEnabled: false,
  tenantId: globalThis.__testTenantId,
  accessibleProjectIds: null,
});
`;
const STUBBED = /^(@\/lib\/|\.\/)(admin-auth|route-tenant|activity|logger|rate-limit)$/;

async function loadRoute(directory: string, route: string) {
  const compiled = await build({
    entryPoints: [resolve(route)],
    bundle: true, platform: "node", format: "esm", write: false,
    plugins: [{ name: "send-route-fixture", setup(builder) {
      builder.onResolve({ filter: STUBBED }, (args) => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: FIXTURE }));
      // One Prisma client for the routes, the guard and this test, so the
      // tenant scope the test enters is the one the routes query under.
      builder.onResolve({ filter: /^(@\/lib\/prisma|\.\/prisma)$/ }, () => ({ path: resolve("lib/prisma.ts"), external: true }));
      builder.onResolve({ filter: /^@prisma\/client$/ }, () => ({ path: resolve("node_modules/@prisma/client/default.js"), external: true }));
      builder.onResolve({ filter: /^next\/server$/ }, () => ({ path: "response", namespace: "response" }));
      builder.onLoad({ filter: /.*/, namespace: "response" }, () => ({
        contents: "export const NextResponse = Response; export const after = (fn) => fn();",
      }));
    } }],
  });
  const modulePath = join(directory, `${route.replace(/[^\w]+/g, "-")}.mjs`);
  await writeFile(modulePath, compiled.outputFiles[0].text);
  return import(pathToFileURL(modulePath).href);
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (route: { POST: (req: Request, ctx: unknown) => Promise<Response> }, id: string, body: object = {}) =>
  route.POST(new Request(`http://localhost/api/send/${id}`, { method: "POST", body: JSON.stringify(body) }), params(id));

test("a closed or deleted job's production records send to no one, and a closed job's estimate refuses", async () => {
  delete process.env.TEST_DATABASE_URL;
  const db = await startDatabase();
  assert.ok(db, "requires isolated local database");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const directory = await mkdtemp(join(tmpdir(), "send-routes-closed-project-"));
  try {
    const callSheetSend = await loadRoute(directory, "app/api/production/callsheets/[id]/send/route.ts");
    const scheduleSend = await loadRoute(directory, "app/api/production/shoot-day-schedules/[id]/send/route.ts");
    const talentSend = await loadRoute(directory, "app/api/production/talent-callsheets/[id]/send/route.ts");
    const estimateSend = await loadRoute(directory, "app/api/estimates/[id]/send/route.ts");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "send-closed", name: "Synthetic studio" } });
    const other = await prismaUnsafe.tenant.create({ data: { slug: "send-closed-other", name: "Other studio" } });

    await withTenant({ tenantId: tenant.id }, async () => {
      (globalThis as { __testTenantId?: string }).__testTenantId = tenant.id;
      const client = await prisma.client.create({ data: { tenantId: tenant.id, name: "Synthetic client" } });
      const closedAt = new Date("2026-09-20T00:00:00Z");
      const project = (name: string, data: object = {}) =>
        prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name, phase: "shoot", ...data } });
      // What POST /api/wrap/projects/[id]/close writes.
      const closedJob = await project("Closed job", { phase: "closed", status: "closed", closedAt, deletedAt: closedAt });
      // What DELETE /api/production/projects/[id] writes: deletedAt, phase kept.
      const deletedJob = await project("Deleted job", { deletedAt: new Date() });

      const shootDate = new Date("2026-09-10T00:00:00Z");
      const callSheet = (projectId: string) => prisma.callSheet.create({
        data: { tenantId: tenant.id, projectId, shootDate, callTime: "07:00" } });
      const sheetOfClosed = await callSheet(closedJob.id);
      const sheetOfDeleted = await callSheet(deletedJob.id);
      // Someone the sheet would email, so an unguarded send would write a
      // ledger row for them.
      await prisma.callSheetKeyContact.create({ data: { tenantId: tenant.id, callSheetId: sheetOfClosed.id,
        role: "Producer", name: "Synthetic producer", email: "producer@example.com" } });

      const scheduleDay = (projectId: string) => prisma.scheduleDay.create({
        data: { tenantId: tenant.id, projectId, date: shootDate, startTime: "07:00" } });
      const dayOfClosed = await scheduleDay(closedJob.id);
      const dayOfDeleted = await scheduleDay(deletedJob.id);
      const schedule = (projectId: string, scheduleDayId: string) => prisma.shootDaySchedule.create({
        data: { tenantId: tenant.id, projectId, scheduleDayId, title: "Day 1" } });
      const scheduleOfClosed = await schedule(closedJob.id, dayOfClosed.id);
      const scheduleOfDeleted = await schedule(deletedJob.id, dayOfDeleted.id);

      const talentCallSheet = (projectId: string) => prisma.talentCallSheet.create({
        data: { tenantId: tenant.id, projectId, shootDate, generalCallTime: "07:00" } });
      const talentOfClosed = await talentCallSheet(closedJob.id);
      const talentOfDeleted = await talentCallSheet(deletedJob.id);
      const castMember = await prisma.castMember.create({
        data: { tenantId: tenant.id, name: "Synthetic talent", email: "talent@example.com" } });
      await prisma.talentCall.create({ data: { tenantId: tenant.id, talentCallSheetId: talentOfClosed.id,
        castMemberId: castMember.id, name: "Synthetic talent", callTime: "08:00" } });

      const estimate = (title: string, projectId: string | null) => prisma.estimate.create({
        data: { tenantId: tenant.id, clientId: client.id, title, projectId } });
      const estimateOfClosed = await estimate("Closed job estimate", closedJob.id);
      const estimateOfDeleted = await estimate("Deleted job estimate", deletedJob.id);
      const estimateUnlinked = await estimate("No job", null);

      // Call sheet: refuses a closed job with the exact refusal, mints no
      // token and syncs no recipient row.
      const csClosed = await post(callSheetSend, sheetOfClosed.id, { confirm: true });
      assert.equal(csClosed.status, 409);
      assert.deepEqual(await csClosed.json(),
        { error: "Project is closed. Reopen it to send this call sheet." });
      assert.equal((await prisma.callSheet.findFirstOrThrow({ where: { id: sheetOfClosed.id } })).shareToken, null);
      assert.equal(await prisma.callSheetRecipient.count({ where: { callSheetId: sheetOfClosed.id } }), 0);
      // A deleted job's call sheet is the job's own record: it refuses too.
      assert.equal((await post(callSheetSend, sheetOfDeleted.id, { confirm: true })).status, 409);

      // Day schedule: same shape, no { confirm } required by this route.
      const sdsClosed = await post(scheduleSend, scheduleOfClosed.id);
      assert.equal(sdsClosed.status, 409);
      assert.deepEqual(await sdsClosed.json(),
        { error: "Project is closed. Reopen it to send the day schedule." });
      assert.equal((await prisma.shootDaySchedule.findFirstOrThrow({ where: { id: scheduleOfClosed.id } })).shareToken, null);
      assert.equal((await post(scheduleSend, scheduleOfDeleted.id)).status, 409);

      // Talent call sheet: its own recipient ledger, same refusal shape.
      const tcsClosed = await post(talentSend, talentOfClosed.id, { confirm: true });
      assert.equal(tcsClosed.status, 409);
      assert.deepEqual(await tcsClosed.json(),
        { error: "Project is closed. Reopen it to send this talent call sheet." });
      assert.equal((await prisma.talentCallSheet.findFirstOrThrow({ where: { id: talentOfClosed.id } })).shareToken, null);
      assert.equal(await prisma.talentCallSheetRecipient.count({ where: { talentCallSheetId: talentOfClosed.id } }), 0);
      assert.equal((await post(talentSend, talentOfDeleted.id, { confirm: true })).status, 409);

      // Estimate: a bid, so only the job closed through Wrap refuses.
      const estClosed = await estimateSend.POST(
        new Request(`http://localhost/api/estimates/${estimateOfClosed.id}/send`, { method: "POST" }),
        params(estimateOfClosed.id));
      assert.equal(estClosed.status, 409);
      assert.deepEqual(await estClosed.json(),
        { error: "Project is closed. Reopen it to send this estimate." });
      assert.equal((await prisma.estimate.findFirstOrThrow({ where: { id: estimateOfClosed.id } })).viewToken, null);

      // A deleted job's estimate passes the guard (a bid outlives Deleted),
      // and reaches the next check: no contact linked.
      const estDeleted = await estimateSend.POST(
        new Request(`http://localhost/api/estimates/${estimateOfDeleted.id}/send`, { method: "POST" }),
        params(estimateOfDeleted.id));
      assert.equal(estDeleted.status, 400);
      assert.deepEqual(await estDeleted.json(), { error: "No contact linked to this estimate" });

      // An estimate with no job never had a job to close: same 400.
      const estUnlinked = await estimateSend.POST(
        new Request(`http://localhost/api/estimates/${estimateUnlinked.id}/send`, { method: "POST" }),
        params(estimateUnlinked.id));
      assert.equal(estUnlinked.status, 400);
      assert.deepEqual(await estUnlinked.json(), { error: "No contact linked to this estimate" });

      // A foreign workspace learns nothing: the sheet is not found, not closed.
      await withTenant({ tenantId: other.id }, async () => {
        (globalThis as { __testTenantId?: string }).__testTenantId = other.id;
        assert.equal((await post(callSheetSend, sheetOfClosed.id, { confirm: true })).status, 404);
      });
      (globalThis as { __testTenantId?: string }).__testTenantId = tenant.id;
    });
  } finally {
    await prismaUnsafe.$disconnect();
    await db.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

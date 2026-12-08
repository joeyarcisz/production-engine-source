/**
 * DELETE /api/production/projects/[id]/deliverables/[delId]/review/versions/[versionId]
 * removes the newest version while nobody has decided on it. The rules live in
 * removeNewestVersion (lib/review-space-server.ts); this test proves the route
 * around it: the file is deleted from Blob storage after the row is gone, an
 * older or decided version is refused, a hand-set deliverable status is left
 * alone, a link cut needs no file removal, a closed job refuses, and a version
 * under the wrong deliverable in the URL 404s.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { startDatabase } from "./helpers/ephemeral-db";

// The route value-imports @prisma/client (through lib/review-space-server.ts).
// require.resolve finds the package wherever node would load it from, which a
// literal node_modules path does not when a worktree has no node_modules of
// its own.
const requireHere = createRequire(import.meta.url);

/**
 * The session boundary and the side effects this route never needs. The
 * database, its tenant extension, review-space-server and the closed-job
 * guard stay real.
 */
const FIXTURE = `
export const authorizeRequest = async () => null;
export const getSessionUserFromRequest = async () => globalThis.__testSignedOut ? null : ({ id: globalThis.__testUserId ?? null, tenantId: globalThis.__testTenantId, name: "Test Producer" });
export const assertProjectTenant = async () => null;
export const withTenantRoute = (handler) => handler;
export const logError = () => {};
export const logWarn = () => {};
`;
const STUBBED = /^(@\/lib\/|\.\/)(admin-auth|route-tenant|logger)$/;

/** Records every delete attempt so a test can assert on it, and can be made
 * to throw the way a real Blob delete can fail. */
const BLOB_FIXTURE = `
export async function del(url, opts) {
  globalThis.__testDelCalls.push({ url, opts });
  if (globalThis.__testDelShouldThrow) throw new Error("blob delete failed");
}
`;
const PRIVATE_BLOB_FIXTURE = `
export async function privateBlobAuth() { return { storeId: "test-store", oidcToken: "test-token" }; }
export async function privateBlobExists() { return globalThis.__testBlobExists ?? false; }
`;

async function loadRoute(directory: string, route: string) {
  const compiled = await build({
    entryPoints: [resolve(route)],
    bundle: true, platform: "node", format: "esm", write: false,
    plugins: [{ name: "version-delete-route-fixture", setup(builder) {
      builder.onResolve({ filter: STUBBED }, (args) => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: FIXTURE }));
      builder.onResolve({ filter: /^@vercel\/blob$/ }, () => ({ path: "vercel-blob", namespace: "blob-fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "blob-fixture" }, () => ({ contents: BLOB_FIXTURE }));
      builder.onResolve({ filter: /^@\/lib\/private-blob$/ }, () => ({ path: "private-blob", namespace: "private-blob-fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "private-blob-fixture" }, () => ({ contents: PRIVATE_BLOB_FIXTURE }));
      // One Prisma client for the route, the guard and this test, so the
      // tenant scope the test enters is the one the route queries under.
      builder.onResolve({ filter: /^(@\/lib\/prisma|\.\/prisma)$/ }, () => ({ path: resolve("lib/prisma.ts"), external: true }));
      builder.onResolve({ filter: /^@prisma\/client$/ }, () => ({ path: requireHere.resolve("@prisma/client"), external: true }));
      builder.onResolve({ filter: /^next\/server$/ }, () => ({ path: "response", namespace: "response" }));
      builder.onLoad({ filter: /.*/, namespace: "response" }, () => ({ contents: "export const NextResponse = Response;" }));
    } }],
  });
  const modulePath = join(directory, `${route.replace(/[^\w]+/g, "-")}.mjs`);
  await writeFile(modulePath, compiled.outputFiles[0].text);
  return import(pathToFileURL(modulePath).href);
}

test("removing the newest version, its status rollback, its refusals, and its file cleanup", async (t) => {
  delete process.env.TEST_DATABASE_URL;
  const db = await startDatabase();
  assert.ok(db, "requires isolated local database");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const directory = await mkdtemp(join(tmpdir(), "review-version-delete-"));
  (globalThis as Record<string, unknown>).__testDelCalls = [];
  (globalThis as Record<string, unknown>).__testDelShouldThrow = false;
  (globalThis as Record<string, unknown>).__testSignedOut = false;
  try {
    const route = await loadRoute(directory,
      "app/api/production/projects/[id]/deliverables/[delId]/review/versions/[versionId]/route.ts");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "review-version-delete", name: "Synthetic studio" } });
    (globalThis as Record<string, unknown>).__testTenantId = tenant.id;

    await withTenant({ tenantId: tenant.id }, async () => {
      const client = await prisma.client.create({ data: { tenantId: tenant.id, name: "Synthetic client" } });
      const project = (name: string, data: object = {}) =>
        prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name, phase: "shoot", ...data } });
      const deliverable = (projectId: string, title: string, data: object = {}) =>
        prisma.deliverable.create({ data: { tenantId: tenant.id, projectId, title, ...data } });
      let versionSeq = 0;
      // An uploaded cut lives at an uploads/ pathname this workspace reserved
      // when its upload was signed; only those are deleted from the store.
      const storedCut = async (name: string, reserved = true) => {
        const pathname = `uploads/${randomUUID()}/${name}`;
        if (reserved) await prisma.storageReservation.create({ data: { tenantId: tenant.id, pathname, kib: 1 } });
        return { pathname, url: `https://test-store.private.blob.vercel-storage.com/${pathname}` };
      };
      const version = async (deliverableId: string, versionNumber: number, data: object = {}) => {
        versionSeq += 1;
        const cut = await storedCut(`cut-${versionSeq}.mp4`);
        return prisma.deliverableVersion.create({
          data: {
            tenantId: tenant.id,
            deliverableId,
            versionNumber,
            fileName: `cut-${versionSeq}.mp4`,
            blobUrl: cut.url,
            contentType: "video/mp4",
            uploadedByName: "Test Producer",
            ...data,
          },
        });
      };

      const params = (id: string, delId: string, versionId: string) => ({ params: Promise.resolve({ id, delId, versionId }) });
      const del = (ctx: unknown) => route.DELETE(new Request("http://localhost/api/review", { method: "DELETE" }), ctx);
      const callCount = () => (globalThis as unknown as { __testDelCalls: unknown[] }).__testDelCalls.length;

      // 1. Newest PENDING upload version removed.
      await t.test("case 1: newest PENDING upload version removed", async () => {
        const job = await project("Job 1");
        const del1 = await deliverable(job.id, "Cut 1");
        const cut = await storedCut("v1.mp4");
        const v1 = await version(del1.id, 1, { blobUrl: cut.url });
        const note = await prisma.reviewNote.create({
          data: { tenantId: tenant.id, deliverableVersionId: v1.id, body: "Fix the color.", authorKind: "TEAM", authorName: "Producer" },
        });
        const before = callCount();
        const res = await del(params(job.id, del1.id, v1.id));
        assert.equal(res.status, 200);
        assert.deepEqual(await res.json(), { success: true, versionNumber: 1, fileRemoved: true });
        assert.equal(await prisma.deliverableVersion.findUnique({ where: { id: v1.id } }), null, "the version row is gone");
        assert.equal(await prisma.reviewNote.findUnique({ where: { id: note.id } }), null, "its notes cascade away");
        const calls = (globalThis as unknown as { __testDelCalls: Array<{ url: string }> }).__testDelCalls;
        assert.equal(calls.length - before, 1, "del is called exactly once");
        assert.equal(calls[calls.length - 1].url, cut.pathname, "the delete names the pathname, never the row's URL");
        assert.equal(await prisma.storageReservation.count({ where: { pathname: cut.pathname } }), 0, "its storage is given back");
      });

      // 1b. A cut this workspace never reserved stays in the store.
      await t.test("case 1b: a cut with no reservation here is removed from the list but kept in the store", async () => {
        const job = await project("Job 1b");
        const d = await deliverable(job.id, "Not ours");
        const cut = await storedCut("someone-elses.mp4", false);
        const v1 = await version(d.id, 1, { blobUrl: cut.url });
        const before = callCount();
        const res = await del(params(job.id, d.id, v1.id));
        assert.equal(res.status, 200);
        assert.deepEqual(await res.json(), { success: true, versionNumber: 1, fileRemoved: false });
        assert.equal(await prisma.deliverableVersion.findUnique({ where: { id: v1.id } }), null, "the row is gone");
        assert.equal(callCount(), before, "del is not called for a file this workspace did not reserve");
      });

      // 2. Status rollback to the version before, or to IN_EDIT when none is left.
      await t.test("case 2a: rollback to APPROVED when the version before was decided APPROVED", async () => {
        const job = await project("Job 2");
        const d = await deliverable(job.id, "Rollback to APPROVED", { status: "IN_REVIEW" });
        await version(d.id, 1, { decision: "APPROVED", decidedByName: "Client", decidedAt: new Date() });
        const v2 = await version(d.id, 2);
        const res = await del(params(job.id, d.id, v2.id));
        assert.equal(res.status, 200);
        assert.equal((await prisma.deliverable.findUniqueOrThrow({ where: { id: d.id } })).status, "APPROVED");
      });
      await t.test("case 2b: rollback to REVISION when the version before was REVISION_REQUESTED", async () => {
        const job = await project("Job 2b");
        const d = await deliverable(job.id, "Rollback to REVISION", { status: "IN_REVIEW" });
        await version(d.id, 1, { decision: "REVISION_REQUESTED", decidedByName: "Client", decidedAt: new Date() });
        const v2 = await version(d.id, 2);
        await del(params(job.id, d.id, v2.id));
        assert.equal((await prisma.deliverable.findUniqueOrThrow({ where: { id: d.id } })).status, "REVISION");
      });
      await t.test("case 2c: rollback to IN_REVIEW when the version before is still PENDING", async () => {
        const job = await project("Job 2c");
        const d = await deliverable(job.id, "Rollback to IN_REVIEW", { status: "IN_REVIEW" });
        await version(d.id, 1, { decision: "PENDING" });
        const v2 = await version(d.id, 2);
        await del(params(job.id, d.id, v2.id));
        assert.equal((await prisma.deliverable.findUniqueOrThrow({ where: { id: d.id } })).status, "IN_REVIEW");
      });
      await t.test("case 2d: rollback to IN_EDIT when no version is left", async () => {
        const job = await project("Job 2d");
        const d = await deliverable(job.id, "Rollback to IN_EDIT", { status: "IN_REVIEW" });
        const v1 = await version(d.id, 1);
        await del(params(job.id, d.id, v1.id));
        assert.equal((await prisma.deliverable.findUniqueOrThrow({ where: { id: d.id } })).status, "IN_EDIT");
      });

      // 3. A status set by hand since the upload is left alone.
      await t.test("case 3: a hand-set DELIVERED status is kept after the delete", async () => {
        const job = await project("Job 3");
        const d = await deliverable(job.id, "Hand-set DELIVERED", { status: "DELIVERED" });
        const v1 = await version(d.id, 1);
        const res = await del(params(job.id, d.id, v1.id));
        assert.equal(res.status, 200);
        assert.equal((await prisma.deliverable.findUniqueOrThrow({ where: { id: d.id } })).status, "DELIVERED");
      });

      // 4. An older version is refused while a newer one exists.
      await t.test("case 4: an older version is refused while a newer one exists", async () => {
        const job = await project("Job 4");
        const d = await deliverable(job.id, "Older refused");
        const v1 = await version(d.id, 1);
        const v2 = await version(d.id, 2);
        const before = callCount();
        const res = await del(params(job.id, d.id, v1.id));
        assert.equal(res.status, 409);
        assert.ok(await prisma.deliverableVersion.findUnique({ where: { id: v1.id } }));
        assert.ok(await prisma.deliverableVersion.findUnique({ where: { id: v2.id } }));
        assert.equal(callCount(), before, "del is not called");
      });

      // 5. A newest version that already has a decision is refused.
      await t.test("case 5: a decided newest version is refused", async () => {
        const job = await project("Job 5");
        const d = await deliverable(job.id, "Decided refused");
        const v1 = await version(d.id, 1, { decision: "APPROVED", decidedByName: "Client", decidedAt: new Date() });
        const before = callCount();
        const res = await del(params(job.id, d.id, v1.id));
        assert.equal(res.status, 409);
        assert.ok(await prisma.deliverableVersion.findUnique({ where: { id: v1.id } }));
        assert.equal(callCount(), before, "del is not called");
      });

      // 6. A link cut needs no file removal and del is never called for it.
      await t.test("case 6: a link cut is removed without a file delete", async () => {
        const job = await project("Job 6");
        const d = await deliverable(job.id, "Link cut");
        const v1 = await version(d.id, 1, {
          contentType: "text/x-review-link",
          blobUrl: "https://vimeo.com/123456789",
          fileName: "vimeo.com",
        });
        const before = callCount();
        const res = await del(params(job.id, d.id, v1.id));
        assert.equal(res.status, 200);
        assert.deepEqual(await res.json(), { success: true, versionNumber: 1, fileRemoved: true });
        assert.equal(callCount(), before, "del is not called for a link cut");
      });

      // 7. A failed file removal still removes the row, and says so.
      await t.test("case 7: a failed file removal still removes the row and reports fileRemoved false", async () => {
        const job = await project("Job 7");
        const d = await deliverable(job.id, "Del throws");
        const v1 = await version(d.id, 1);
        (globalThis as Record<string, unknown>).__testDelShouldThrow = true;
        try {
          const res = await del(params(job.id, d.id, v1.id));
          assert.equal(res.status, 200);
          assert.deepEqual(await res.json(), { success: true, versionNumber: 1, fileRemoved: false });
        } finally {
          (globalThis as Record<string, unknown>).__testDelShouldThrow = false;
        }
        assert.equal(await prisma.deliverableVersion.findUnique({ where: { id: v1.id } }), null, "the row is still deleted");
      });

      // 8. A closed job refuses, and the version stays.
      await t.test("case 8: a closed job refuses and the version stays", async () => {
        const closedAt = new Date("2026-09-20T00:00:00Z");
        const job = await project("Job 8", { phase: "closed", status: "closed", closedAt, deletedAt: closedAt });
        const d = await deliverable(job.id, "Closed job");
        const v1 = await version(d.id, 1);
        const before = callCount();
        const res = await del(params(job.id, d.id, v1.id));
        assert.equal(res.status, 409);
        assert.deepEqual(await res.json(), { error: "Project is closed. Reopen it to remove a version." });
        assert.ok(await prisma.deliverableVersion.findUnique({ where: { id: v1.id } }));
        assert.equal(callCount(), before, "del is not called");
      });

      // 9. A version whose deliverable does not match the URL's deliverable 404s.
      await t.test("case 9: a version under a different deliverable in the URL 404s", async () => {
        const job = await project("Job 9");
        const d1 = await deliverable(job.id, "Deliverable A");
        const d2 = await deliverable(job.id, "Deliverable B");
        const v1 = await version(d1.id, 1);
        const res = await del(params(job.id, d2.id, v1.id));
        assert.equal(res.status, 404);
        assert.ok(await prisma.deliverableVersion.findUnique({ where: { id: v1.id } }));
      });

      // 10. Signed out is unauthorized.
      await t.test("case 10: a signed-out request is unauthorized", async () => {
        const job = await project("Job 10");
        const d = await deliverable(job.id, "Signed out");
        const v1 = await version(d.id, 1);
        (globalThis as Record<string, unknown>).__testSignedOut = true;
        try {
          const res = await del(params(job.id, d.id, v1.id));
          assert.equal(res.status, 401);
        } finally {
          (globalThis as Record<string, unknown>).__testSignedOut = false;
        }
      });
    });
  } finally {
    delete (globalThis as Record<string, unknown>).__testTenantId;
    delete (globalThis as Record<string, unknown>).__testDelCalls;
    delete (globalThis as Record<string, unknown>).__testDelShouldThrow;
    delete (globalThis as Record<string, unknown>).__testSignedOut;
    await prismaUnsafe.$disconnect();
    await db.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

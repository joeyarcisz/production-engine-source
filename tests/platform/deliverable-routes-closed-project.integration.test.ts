/**
 * The deliverable review space holds the same closed-job line as the share
 * link routes tests/platform/link-routes-closed-project.integration.test.ts
 * already proves: a job Wrap had closed refuses a new review link, a new
 * upload, a new note, a decision, a new review round and an edit, all with
 * the same 409, and the record each write would have touched is left alone.
 *
 * Revoking a review link is the one write that stays open on a closed job,
 * the same way a share link's revoke does: cutting a client off after close
 * is the safety action. A revoke-only PATCH on a closed job drops every other
 * field in the same body, so a relabel riding along with a revoke never
 * lands. Reopening the job is the way out, proved on the links route the
 * same way the model test proves it on the book link.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { startDatabase } from "./helpers/ephemeral-db";

// The decision route value-imports @prisma/client (through
// lib/scheduled-milestone-invoice.ts). require.resolve finds the package
// wherever node would load it from, which a literal node_modules path does
// not when a worktree has no node_modules of its own.
const requireHere = createRequire(import.meta.url);

/**
 * The session boundary and the side effects a review route never needs. The
 * database, its tenant extension and the guard stay real.
 */
const FIXTURE = `
export const authorizeRequest = async () => null;
export const getSessionUserFromRequest = async () => ({ id: globalThis.__testUserId ?? null, tenantId: globalThis.__testTenantId, name: "Test Producer" });
export const assertProjectTenant = async () => null;
export const assertRelationTenant = async () => null;
export const withTenantRoute = (handler) => handler;
export const logActivity = async () => {};
export const logError = () => {};
export const logWarn = () => {};
`;
const STUBBED = /^(@\/lib\/|\.\/)(admin-auth|route-tenant|activity|logger)$/;

/** The versions route's only network dependency: the private-store upload
 * handshake (lib/private-blob-upload.ts). `onBeforeGenerateToken` is where the
 * route's own guard runs, so the stub calls it and surfaces whatever it throws. */
const BLOB_FIXTURE = `
export async function handlePrivateUpload({ body, onBeforeGenerateToken }) {
  await onBeforeGenerateToken(body.payload.pathname, body.payload.clientPayload);
  return { type: "blob.generate-presigned-url", presignedUrlPayload: "stub" };
}
`;

async function loadRoute(directory: string, route: string) {
  const compiled = await build({
    entryPoints: [resolve(route)],
    bundle: true, platform: "node", format: "esm", write: false,
    plugins: [{ name: "deliverable-route-fixture", setup(builder) {
      builder.onResolve({ filter: STUBBED }, (args) => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: FIXTURE }));
      builder.onResolve({ filter: /^@\/lib\/private-blob-upload$/ }, () => ({ path: "private-blob-upload", namespace: "blob-fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "blob-fixture" }, () => ({ contents: BLOB_FIXTURE }));
      // One Prisma client for the routes, the guard and this test, so the
      // tenant scope the test enters is the one the routes query under.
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

const refusal = (action: string) => ({ error: `Project is closed. Reopen it to ${action}.` });

test("a closed job refuses a new review link, upload, note, decision, review round and edit, and still revokes a link", async () => {
  delete process.env.TEST_DATABASE_URL;
  const db = await startDatabase();
  assert.ok(db, "requires isolated local database");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const directory = await mkdtemp(join(tmpdir(), "deliverable-routes-closed-project-"));
  try {
    const linksRoute = await loadRoute(directory,
      "app/api/production/projects/[id]/deliverables/[delId]/review/links/route.ts");
    const linkRoute = await loadRoute(directory,
      "app/api/production/projects/[id]/deliverables/[delId]/review/links/[linkId]/route.ts");
    const versionsRoute = await loadRoute(directory,
      "app/api/production/projects/[id]/deliverables/[delId]/review/versions/route.ts");
    const notesRoute = await loadRoute(directory,
      "app/api/production/projects/[id]/deliverables/[delId]/review/versions/[versionId]/notes/route.ts");
    const decisionRoute = await loadRoute(directory,
      "app/api/production/projects/[id]/deliverables/[delId]/review/versions/[versionId]/decision/route.ts");
    const deliverableRoute = await loadRoute(directory,
      "app/api/production/projects/[id]/deliverables/[delId]/route.ts");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "deliverable-routes-closed", name: "Synthetic studio" } });
    (globalThis as Record<string, unknown>).__testTenantId = tenant.id;

    await withTenant({ tenantId: tenant.id }, async () => {
      const client = await prisma.client.create({ data: { tenantId: tenant.id, name: "Synthetic client" } });
      const closedAt = new Date("2026-09-20T00:00:00Z");
      const project = (name: string, data: object = {}) =>
        prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name, phase: "shoot", ...data } });
      const openJob = await project("Open job");
      // What POST /api/wrap/projects/[id]/close writes.
      const closedJob = await project("Closed job", { phase: "closed", status: "closed", closedAt, deletedAt: closedAt });

      const deliverable = (projectId: string, title: string) =>
        prisma.deliverable.create({ data: { tenantId: tenant.id, projectId, title } });
      const openDel = await deliverable(openJob.id, "Open deliverable");
      const closedDel = await deliverable(closedJob.id, "Closed deliverable");

      const params = (id: string, delId: string) => ({ params: Promise.resolve({ id, delId }) });
      const versionParams = (id: string, delId: string, versionId: string) =>
        ({ params: Promise.resolve({ id, delId, versionId }) });
      const linkParams = (id: string, delId: string, linkId: string) =>
        ({ params: Promise.resolve({ id, delId, linkId }) });
      const post = (route: { POST: (r: Request, c: unknown) => Promise<Response> }, ctx: unknown, body: object) =>
        route.POST(new Request("http://localhost/api/review", { method: "POST", body: JSON.stringify(body) }), ctx);

      // Review links: issuing refuses on the closed job and succeeds on the open one.
      const linksRefused = await post(linksRoute, params(closedJob.id, closedDel.id), {});
      assert.equal(linksRefused.status, 409);
      assert.deepEqual(await linksRefused.json(), refusal("issue a new review link"));
      const linksIssued = await post(linksRoute, params(openJob.id, openDel.id), {});
      assert.equal(linksIssued.status, 201);

      // Review links: patching. Revoking is the one write that stays open, and
      // it drops any other field riding along in the same body.
      const closedLink = await prisma.reviewLink.create({
        data: { tenantId: tenant.id, deliverableId: closedDel.id, token: "a".repeat(64), label: "Original" } });
      const openLink = await prisma.reviewLink.create({
        data: { tenantId: tenant.id, deliverableId: openDel.id, token: "b".repeat(64) } });

      const patch = (route: { PATCH: (r: Request, c: unknown) => Promise<Response> }, ctx: unknown, body: object) =>
        route.PATCH(new Request("http://localhost/api/review", { method: "PATCH", body: JSON.stringify(body) }), ctx);

      const publishRefused = await patch(linkRoute, linkParams(closedJob.id, closedDel.id, closedLink.id), { publish: true });
      assert.equal(publishRefused.status, 409);
      assert.deepEqual(await publishRefused.json(), refusal("publish or change a review link"));
      assert.equal(
        (await prisma.reviewLink.findUniqueOrThrow({ where: { id: closedLink.id } })).publishedAt, null,
        "a refused publish does not publish");

      const revokedWithLabel = await patch(linkRoute, linkParams(closedJob.id, closedDel.id, closedLink.id),
        { revoke: true, label: "Renamed" });
      assert.equal(revokedWithLabel.status, 200);
      const revokedBody = await revokedWithLabel.json();
      assert.ok(revokedBody.revokedAt, "a closed job still revokes its link");
      const revokedRow = await prisma.reviewLink.findUniqueOrThrow({ where: { id: closedLink.id } });
      assert.ok(revokedRow.revokedAt);
      assert.equal(revokedRow.label, "Original", "the relabel riding with the revoke does not land");

      const publishOnOpen = await patch(linkRoute, linkParams(openJob.id, openDel.id, openLink.id), { publish: true });
      assert.equal(publishOnOpen.status, 200);
      assert.ok((await publishOnOpen.json()).publishedAt);

      // Versions: the private-store upload handshake refuses on a closed job
      // and signs on an open one.
      const uploadBody = {
        type: "blob.generate-presigned-url",
        payload: {
          pathname: "uploads/00000000-0000-4000-8000-000000000000/cut.mp4",
          clientPayload: JSON.stringify({ fileName: "cut.mp4", contentType: "video/mp4", frameRate: 24 }),
        },
      };
      const versionsRefused = await post(versionsRoute, params(closedJob.id, closedDel.id), uploadBody);
      assert.equal(versionsRefused.status, 409);
      assert.deepEqual(await versionsRefused.json(), refusal("upload a new version"));
      const versionsIssued = await post(versionsRoute, params(openJob.id, openDel.id), uploadBody);
      assert.equal(versionsIssued.status, 200);
      assert.equal((await versionsIssued.json()).presignedUrlPayload, "stub");

      // Notes: a closed job refuses without creating a row.
      const closedVersion = await prisma.deliverableVersion.create({
        data: {
          tenantId: tenant.id, deliverableId: closedDel.id, versionNumber: 1, fileName: "cut.mp4",
          blobUrl: "https://example.com/cut.mp4", contentType: "video/mp4", frameRate: 24,
          uploadedByName: "Test Producer",
        } });
      const notesRefused = await post(notesRoute, versionParams(closedJob.id, closedDel.id, closedVersion.id),
        { body: "Fix the color in the wide." });
      assert.equal(notesRefused.status, 409);
      assert.deepEqual(await notesRefused.json(), refusal("add a review note"));
      assert.equal(await prisma.reviewNote.count({ where: { deliverableVersionId: closedVersion.id } }), 0);

      // Decisions: a closed job refuses and leaves the version's decision alone.
      const decisionRefused = await post(decisionRoute, versionParams(closedJob.id, closedDel.id, closedVersion.id),
        { decision: "APPROVED" });
      assert.equal(decisionRefused.status, 409);
      assert.deepEqual(await decisionRefused.json(), refusal("record a decision"));
      assert.equal(
        (await prisma.deliverableVersion.findUniqueOrThrow({ where: { id: closedVersion.id } })).decision, "PENDING");

      // The deliverable itself: editing it refuses on a closed job and leaves
      // its title alone.
      const deliverablePatchRefused = await deliverableRoute.PATCH(
        new Request("http://localhost/api/review", { method: "PATCH", body: JSON.stringify({ title: "New title" }) }),
        params(closedJob.id, closedDel.id));
      assert.equal(deliverablePatchRefused.status, 409);
      assert.deepEqual(await deliverablePatchRefused.json(), refusal("edit a deliverable"));
      assert.equal(
        (await prisma.deliverable.findUniqueOrThrow({ where: { id: closedDel.id } })).title, "Closed deliverable");

      // Reopening is the way out, so a new review link then issues.
      await prisma.project.update({ where: { id: closedJob.id },
        data: { phase: "wrap", status: "wrap", closedAt: null, deletedAt: null } });
      const reopened = await post(linksRoute, params(closedJob.id, closedDel.id), {});
      assert.equal(reopened.status, 201);
    });
  } finally {
    delete (globalThis as Record<string, unknown>).__testTenantId;
    await prismaUnsafe.$disconnect();
    await db.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

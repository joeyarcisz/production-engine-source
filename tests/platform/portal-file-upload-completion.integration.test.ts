/**
 * A portal client's file upload completes from the Blob webhook, which carries
 * no session and no tenant scope. The route's completion callback used to run
 * its scoped project check and writes outside any scope, so it threw and no
 * client file was ever saved. It now enters the tenant its signed token names.
 *
 * Saving client files is also what made the proposal page reachable from the
 * portal, so this also proves a client's note can never mark a file as the
 * team's proposal: the directive is stripped and the row says "client".
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { startDatabase } from "./helpers/ephemeral-db";

const requireHere = createRequire(import.meta.url);

/**
 * The session boundary. The token-time checks never run on a completion call,
 * so they refuse loudly if anything reaches them. The relation guard is the
 * real one's logic: it must query through the tenant scope the route enters.
 */
const FIXTURE = `
const refuse = async () => { throw new Error("session boundary reached on a completion call"); };
export const authorizeRequest = refuse;
export const getSessionUser = refuse;
export const assertProjectTenant = refuse;
export const getClientSession = refuse;
export const hasProjectAccess = refuse;
export async function assertRelationTenantOrThrow(delegate, id, label) {
  if (id === null || id === undefined || id === "") return null;
  const row = await delegate.findFirst({ where: { id }, select: { id: true } });
  if (!row) throw new Error(label + " " + id + " was not found in this workspace.");
  return id;
}
export const withTenantRoute = (handler) => handler;
export const withPortalRoute = (handler) => handler;
export class UsageCapError extends Error {}
export class UploadPathTakenError extends Error {}
export const logError = () => {};
export const logWarn = () => {};
`;
const STUBBED = /^@\/lib\/(admin-auth|client-auth|route-tenant|portal-route|logger|billing\/usage-caps|private-blob-ownership)$/;

/** The completion half of the private-store handshake: what handleUploadPresigned
 * does once the webhook signature checks out. */
const BLOB_FIXTURE = `
export async function handlePrivateUpload({ body, onUploadCompleted }) {
  if (body.type !== "blob.upload-completed") throw new Error("completion calls only");
  await onUploadCompleted({ blob: body.payload.blob, tokenPayload: body.payload.tokenPayload });
  return { type: "blob.upload-completed", response: "ok" };
}
`;

async function loadRoute(directory: string, route: string) {
  const compiled = await build({
    entryPoints: [resolve(route)],
    bundle: true, platform: "node", format: "esm", write: false,
    plugins: [{ name: "portal-asset-fixture", setup(builder) {
      builder.onResolve({ filter: STUBBED }, (args) => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: FIXTURE }));
      builder.onResolve({ filter: /^@\/lib\/private-blob-upload$/ }, () => ({ path: "private-blob-upload", namespace: "blob-fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "blob-fixture" }, () => ({ contents: BLOB_FIXTURE }));
      // One Prisma client and one tenant store for the routes and this test,
      // so the scope a route enters is the one its queries run under.
      builder.onResolve({ filter: /^@\/lib\/prisma$/ }, () => ({ path: resolve("lib/prisma.ts"), external: true }));
      builder.onResolve({ filter: /^@\/lib\/tenant-context$/ }, () => ({ path: resolve("lib/tenant-context.ts"), external: true }));
      builder.onResolve({ filter: /^@prisma\/client$/ }, () => ({ path: requireHere.resolve("@prisma/client"), external: true }));
      builder.onResolve({ filter: /^next\/server$/ }, () => ({ path: "response", namespace: "response" }));
      builder.onLoad({ filter: /.*/, namespace: "response" }, () => ({ contents: "export const NextResponse = Response;" }));
    } }],
  });
  const modulePath = join(directory, `${route.replace(/[^\w]+/g, "-")}.mjs`);
  await writeFile(modulePath, compiled.outputFiles[0].text);
  return import(pathToFileURL(modulePath).href);
}

const ROUTE = "app/api/portal/projects/[projectId]/files/upload/route.ts";

test("a portal client file upload saves with no session, in the tenant its token names", async () => {
  delete process.env.TEST_DATABASE_URL;
  const db = await startDatabase();
  assert.ok(db, "requires isolated local database");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const { prismaUnsafe } = await import("../../lib/prisma");
  const { getTenant } = await import("../../lib/tenant-context");
  const directory = await mkdtemp(join(tmpdir(), "portal-file-upload-completion-"));
  try {
    const seed = async (slug: string) => {
      const tenant = await prismaUnsafe.tenant.create({ data: { slug, name: `Synthetic ${slug}` } });
      const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Synthetic client" } });
      const contact = await prismaUnsafe.contact.create({ data: { tenantId: tenant.id, name: "Synthetic contact" } });
      const project = await prismaUnsafe.project.create({
        data: { tenantId: tenant.id, clientId: client.id, contactId: contact.id, name: "Portal job", phase: "shoot" } });
      return { tenant, project };
    };
    const a = await seed("portal-file-a");
    const b = await seed("portal-file-b");

    const loaded = await loadRoute(directory, ROUTE);
    const complete = (projectId: string, tokenPayload: object, pathname: string) =>
      loaded.POST(
        new Request("http://localhost/api/upload", { method: "POST", body: JSON.stringify({
          type: "blob.upload-completed",
          payload: {
            blob: { pathname, contentType: "application/pdf", url: `https://store.invalid/${pathname}` },
            tokenPayload: JSON.stringify(tokenPayload),
          },
        }) }),
        { params: Promise.resolve({ projectId }) },
      );
    const token = (tenantId: string | undefined, projectId: string, notes: string | null) => ({
      projectId, tenantId, category: "OTHER", notes, fileSize: 42,
      uploadedBy: "client", uploadedByName: "Synthetic Client",
    });

    assert.equal(getTenant(), undefined, "the completion call runs outside any tenant scope");
    const pathname = "uploads/ok-1/proposal.html";
    const done = await complete(a.project.id, token(a.tenant.id, a.project.id, "proposal:source\nfrom the client"), pathname);
    assert.equal(done.status, 200, "completion answers 200");

    const files = await prismaUnsafe.projectFile.findMany({ where: { blobUrl: { endsWith: pathname } } });
    assert.equal(files.length, 1, "one ProjectFile row");
    assert.equal(files[0].tenantId, a.tenant.id, "row is in the token's tenant");
    assert.equal(files[0].projectId, a.project.id);
    assert.equal(files[0].uploadedBy, "client");
    assert.equal(files[0].notes, "from the client", "the proposal directive is stripped from a client's note");

    const notes = await prismaUnsafe.portalNotification.findMany({
      where: { projectId: a.project.id, type: "file_uploaded", forAdmin: true } });
    assert.equal(notes.length, 1, "one notification for the team");
    assert.equal(notes[0].tenantId, a.tenant.id);

    // A payload that pairs tenant A with tenant B's project writes nothing.
    const crossPath = "uploads/cross-1/brief.pdf";
    const cross = await complete(b.project.id, token(a.tenant.id, b.project.id, null), crossPath);
    assert.equal(cross.status, 500, "cross-tenant completion is refused");
    assert.equal(await prismaUnsafe.projectFile.count({ where: { blobUrl: { endsWith: crossPath } } }), 0);
    assert.equal(await prismaUnsafe.portalNotification.count({ where: { projectId: b.project.id } }), 0);

    // A payload with no tenant writes nothing either.
    const barePath = "uploads/bare-1/brief.pdf";
    const bare = await complete(a.project.id, token(undefined, a.project.id, null), barePath);
    assert.equal(bare.status, 500, "completion without a tenant is refused");
    assert.equal(await prismaUnsafe.projectFile.count({ where: { blobUrl: { endsWith: barePath } } }), 0);
  } finally {
    await rm(directory, { recursive: true, force: true });
    await db.stop();
  }
});

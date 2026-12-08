/**
 * A portal asset's completion callback runs from the Blob webhook, which
 * carries no session and no tenant scope. Both portal asset upload routes
 * used to read the tenant with requireTenant() inside that callback, so the
 * PortalAsset row, its notification and the contact activity all threw in
 * production. They now carry the tenant in the signed token payload and enter
 * it themselves.
 *
 * This drives each route's completion branch with no tenant scope around the
 * call and proves the row lands in the payload's tenant, and that a payload
 * naming another tenant's project writes nothing.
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
export const logError = () => {};
export const logWarn = () => {};
`;
const STUBBED = /^@\/lib\/(admin-auth|client-auth|route-tenant|portal-route|logger)$/;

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

const ROUTES = [
  { name: "client portal", path: "app/api/portal/projects/[projectId]/assets/upload/route.ts", uploadedBy: "client", forAdmin: true },
  { name: "producer portal", path: "app/api/admin/portal/[projectId]/assets/upload/route.ts", uploadedBy: "producer", forAdmin: false },
];

test("a portal asset upload completes with no session, in the tenant its token names", async () => {
  delete process.env.TEST_DATABASE_URL;
  const db = await startDatabase();
  assert.ok(db, "requires isolated local database");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const { prismaUnsafe } = await import("../../lib/prisma");
  const { getTenant } = await import("../../lib/tenant-context");
  const directory = await mkdtemp(join(tmpdir(), "portal-asset-upload-completion-"));
  try {
    const seed = async (slug: string) => {
      const tenant = await prismaUnsafe.tenant.create({ data: { slug, name: `Synthetic ${slug}` } });
      const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Synthetic client" } });
      const contact = await prismaUnsafe.contact.create({ data: { tenantId: tenant.id, name: "Synthetic contact" } });
      const project = await prismaUnsafe.project.create({
        data: { tenantId: tenant.id, clientId: client.id, contactId: contact.id, name: "Portal job", phase: "shoot" } });
      return { tenant, project };
    };
    const a = await seed("portal-asset-a");
    const b = await seed("portal-asset-b");

    for (const route of ROUTES) {
      const loaded = await loadRoute(directory, route.path);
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
      const token = (tenantId: string, projectId: string) => ({
        projectId, tenantId, stage: "delivery", fileSize: 42,
        uploadedBy: route.uploadedBy, uploadedByName: "Synthetic Uploader",
      });

      assert.equal(getTenant(), undefined, "the completion call runs outside any tenant scope");
      const pathname = `links/${route.uploadedBy}-ok/brief.pdf`;
      const done = await complete(a.project.id, token(a.tenant.id, a.project.id), pathname);
      assert.equal(done.status, 200, `${route.name}: completion answers 200`);

      const assets = await prismaUnsafe.portalAsset.findMany({ where: { blobUrl: { endsWith: pathname } } });
      assert.equal(assets.length, 1, `${route.name}: one PortalAsset row`);
      assert.equal(assets[0].tenantId, a.tenant.id, `${route.name}: row is in the token's tenant`);
      assert.equal(assets[0].projectId, a.project.id);
      assert.equal(assets[0].fileName, "brief.pdf");
      assert.equal(assets[0].uploadedBy, route.uploadedBy);

      const notes = await prismaUnsafe.portalNotification.findMany({
        where: { projectId: a.project.id, forAdmin: route.forAdmin, type: "asset_uploaded" } });
      assert.equal(notes.length, 1, `${route.name}: one notification`);
      assert.equal(notes[0].tenantId, a.tenant.id);

      const activities = await prismaUnsafe.activity.findMany({
        where: { projectId: a.project.id, description: { contains: "uploaded asset to delivery" } } });
      assert.equal(activities.length, ROUTES.indexOf(route) + 1, `${route.name}: contact activity logged`);
      assert.ok(activities.every((row) => row.tenantId === a.tenant.id));

      // A payload that pairs tenant A with tenant B's project writes nothing.
      const crossPath = `links/${route.uploadedBy}-cross/brief.pdf`;
      const cross = await complete(b.project.id, token(a.tenant.id, b.project.id), crossPath);
      assert.equal(cross.status, 500, `${route.name}: cross-tenant completion is refused`);
      assert.equal(await prismaUnsafe.portalAsset.count({ where: { blobUrl: { endsWith: crossPath } } }), 0);
      assert.equal(await prismaUnsafe.portalNotification.count({ where: { projectId: b.project.id } }), 0);

      // A payload with no tenant writes nothing either.
      const bare = await complete(a.project.id, { ...token(a.tenant.id, a.project.id), tenantId: undefined }, "links/bare/brief.pdf");
      assert.equal(bare.status, 500, `${route.name}: completion without a tenant is refused`);
      assert.equal(await prismaUnsafe.portalAsset.count({ where: { blobUrl: { endsWith: "links/bare/brief.pdf" } } }), 0);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
    await db.stop();
  }
});

/** Real route/database regression for the two-editor lost-update incident. */
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { NextResponse } from "next/server";
import sharp from "sharp";
import ts from "typescript";
import { withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";
import { startDatabase } from "./helpers/ephemeral-db";

type Identity = NonNullable<ResolvedRouteContext>;
type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

test("manual treatment routes reject stale bases before changing saved data or image references", { timeout: 120_000 }, async (t) => {
  const inherited = process.env.TEST_DATABASE_URL;
  delete process.env.TEST_DATABASE_URL;
  let db: Awaited<ReturnType<typeof startDatabase>>;
  try { db = await startDatabase(); }
  finally { if (inherited !== undefined) process.env.TEST_DATABASE_URL = inherited; }
  assert.ok(db, "a disposable database is required for stale-write acceptance");
  assert.equal(db.kind, "pglite-socket");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.VERCEL_ENV = "development";
  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenantRoute } = await import("../../lib/route-tenant");
  const { TREATMENT_INCLUDE, treatmentFingerprint } = await import("../../lib/treatment-versions");
  const { treatmentAssetUrl } = await import("../../lib/treatment-assets");
  const runtimeRequire = createRequire(import.meta.url);
  const identities = new AsyncLocalStorage<Identity | null>();
  const assets = new Map<string, Uint8Array>();
  const assetMutations: string[] = [];
  const blobStore = {
    get: async (key: string) => assets.get(key) ?? null,
    put: async (key: string, bytes: Uint8Array) => { assetMutations.push(`put:${key}`); assets.set(key, bytes); },
    delete: async (key: string) => { assetMutations.push(`delete:${key}`); assets.delete(key); },
  };
  const activities: unknown[] = [];
  function route(file: string): Record<string, Handler> {
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), { fileName: file,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } });
    const exports: Record<string, Handler> = {};
    new Function("require", "exports", outputText)((id: string) => {
      if (id === "@/lib/route-tenant") return { withTenantRoute: (handler: Handler) => withTenantRoute(handler, async () => identities.getStore() ?? null) };
      if (id === "@/lib/admin-auth") return { authorizeRequest: async () => identities.getStore() ? null : NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
      if (id === "@/lib/treatment-blob-store") return { getTreatmentBlobStore: () => blobStore };
      if (id === "@/lib/activity") return { logActivity: async (event: unknown) => { activities.push(event); } };
      if (id === "@/lib/logger") return { logError() {} };
      return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
    }, exports);
    return exports;
  }
  const slides = route("app/api/production/projects/[id]/treatment/[treatmentId]/slides/[slotKey]/route.ts");
  const metadata = route("app/api/production/projects/[id]/treatment/[treatmentId]/route.ts");
  try {
    const tenant = await prismaUnsafe.tenant.create({ data: { name: "Fictional Stale Treatment Edits", slug: `stale-treatment-${randomUUID()}`, status: "ACTIVE" } });
    const owner: Identity = { tenantId: tenant.id, role: "OWNER", status: "ACTIVE" };
    const scoped = <T>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id, writable: true }, fn);
    const client = await scoped(() => prisma.client.create({ data: { tenantId: tenant.id, name: "Fictional Client" } }));
    const bytes = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: "blue" } }).png().toBuffer());

    for (const action of ["page", "clear", "image", "credits"] as const) {
      for (const base of ["stale", "missing", "current"] as const) {
        await t.test(`${action}: ${base} saved base ${base === "current" ? "succeeds" : "rejects with 409 and changes nothing"}`, async () => {
          const project = await scoped(() => prisma.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: `Fictional ${action} ${base}` } }));
          const oldImage = { id: randomUUID(), name: "Original image.png", key: `tenants/${tenant.id}/treatment/${project.id}/${randomUUID()}.png` };
          const newImage = { id: randomUUID(), name: "New image.png", key: `tenants/${tenant.id}/treatment/${project.id}/${randomUUID()}.png` };
          assets.set(oldImage.key, bytes); assets.set(newImage.key, bytes);
          const originalContext = { direction: "Original project brief", sources: [{ id: "brief", name: "Brief.txt", text: "Complete private source text", warnings: ["Original warning"] }], images: [oldImage], reviewNotes: ["Retain this note"], requestId: randomUUID() };
          const saved = await scoped(() => prisma.treatment.create({ data: { tenantId: tenant.id, projectId: project.id, version: 1, title: "Authored treatment", createdBy: "Fictional Producer", status: "DRAFT", clientName: "Original client", directorName: "Original director", tagline: "Original credits tagline", agentContext: originalContext } }));
          const originalContent = { titleTop: "Original top", titleAccent: "Original accent", titleBottom: "Original last line", primaryTagline: "Original subtitle", secondaryTagline: "Keep the second subtitle" };
          const slide = await scoped(() => prisma.treatmentSlide.create({ data: { tenantId: tenant.id, treatmentId: saved.id, slotKey: "cover", layoutType: "COVER", sortOrder: 0, enabled: true, heading: "Original heading", content: originalContent, backgroundImageUrl: treatmentAssetUrl(project.id, oldImage.key) } }));
          const read = () => scoped(() => prisma.treatment.findFirstOrThrow({ where: { id: saved.id }, include: TREATMENT_INCLUDE }));
          const oldFingerprint = treatmentFingerprint(await read());
          await scoped(() => prisma.treatmentSlide.update({ where: { id: slide.id }, data: { content: { ...originalContent, primaryTagline: "SECOND EDITOR SUBTITLE MUST SURVIVE" } } }));
          await scoped(() => prisma.treatment.update({ where: { id: saved.id }, data: { tagline: "SECOND EDITOR CREDITS MUST SURVIVE" } }));
          const before = await read();
          const currentFingerprint = treatmentFingerprint(before);
          assert.notEqual(currentFingerprint, oldFingerprint);
          const imageBefore = [...assets].map(([key, data]) => [key, [...data]]);
          const activityCount = activities.length;
          const mutationCount = assetMutations.length;
          const knownBase = base === "missing" ? {} : { baseFingerprint: base === "stale" ? oldFingerprint : currentFingerprint };
          const content = base === "current" ? before.slides[0].content as Record<string, unknown> : originalContent;
          const body = action === "page" ? { ...knownBase, content: { ...content, titleBottom: "FIRST EDITOR NEW LAST LINE" } }
            : action === "image" ? { ...knownBase, backgroundImageUrl: treatmentAssetUrl(project.id, newImage.key), referenceImage: newImage }
              : action === "credits" ? { ...knownBase, directorName: "FIRST EDITOR NEW DIRECTOR", tagline: base === "current" ? before.tagline : "Original credits tagline" }
                : knownBase;
          const method = action === "credits" ? "PATCH" : action === "clear" ? "DELETE" : "PUT";
          const handler = action === "credits" ? metadata.PATCH : action === "clear" ? slides.DELETE : slides.PUT;
          const response = await identities.run(owner, () => handler(new Request(`https://workspace.example.invalid/api/production/projects/${project.id}/treatment/${saved.id}${action === "credits" ? "" : "/slides/cover"}`, {
            method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
          }), { params: Promise.resolve({ id: project.id, treatmentId: saved.id, slotKey: "cover" }) }));
          const after = await read();
          assert.equal(response.status, base === "current" ? 200 : 409);
          assert.deepEqual([...assets].map(([key, data]) => [key, [...data]]), imageBefore, "manual mutation must not alter stored asset bytes");
          assert.equal(assetMutations.length, mutationCount);
          if (base !== "current") {
            assert.deepEqual(after, before, "stale requests must not overwrite slides, credits, context, tokens, files or timestamps");
            assert.equal(activities.length, activityCount, "a refused write must not announce an edit");
          } else {
            assert.notEqual(treatmentFingerprint(after), currentFingerprint);
            if (action === "page") {
              assert.equal((after.slides[0].content as Record<string, unknown>).titleBottom, "FIRST EDITOR NEW LAST LINE");
              assert.equal((after.slides[0].content as Record<string, unknown>).primaryTagline, "SECOND EDITOR SUBTITLE MUST SURVIVE");
            }
            if (action === "credits") { assert.equal(after.directorName, "FIRST EDITOR NEW DIRECTOR"); assert.equal(after.tagline, "SECOND EDITOR CREDITS MUST SURVIVE"); }
            if (action === "clear") assert.equal(after.slides[0].backgroundImageUrl, null);
            if (action === "image") {
              assert.equal(after.slides[0].backgroundImageUrl, treatmentAssetUrl(project.id, newImage.key));
              assert.deepEqual((after.agentContext as { images: unknown[] }).images, [oldImage, newImage]);
            }
          }
        });
      }
    }
  } finally { await prismaUnsafe.$disconnect(); await db.stop(); }
});

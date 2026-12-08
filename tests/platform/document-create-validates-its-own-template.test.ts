/**
 * POST /api/documents and PATCH /api/documents/[id] must refuse a document
 * whose template's required producer-owned fields are blank, using the
 * template row's own fieldSchema.
 *
 * Production, 2026-09-29: `getProductionDocumentTemplate(template.slug)` only
 * matches "starter-*" slugs. The crew deal memo (slug "crew-deal-memo") is
 * not one, so create ran no field validation at all: a body carrying only
 * employingEntity, crewLegalName and role was accepted, shared and signed
 * with Rate and Work dates blank. The client-side check in
 * components/documents/DocumentCreator.tsx (`field.required &&
 * field.prefilledByAdmin`) is not a server guarantee; this file proves the
 * server enforces the same rule the template row itself declares, using the
 * same producerRequiredFieldErrors helper the share and sign routes already
 * trust.
 */
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { NextResponse } from "next/server";
import ts from "typescript";
import { withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";
import { DEFAULT_DOCUMENT_TEMPLATES } from "../../lib/document-templates";
import { startDatabase } from "./helpers/ephemeral-db";

type Identity = NonNullable<ResolvedRouteContext>;
type RouteHandler = (request: Request) => Promise<Response>;
type ParamHandler = (request: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
const root = process.cwd();

const asCreated = { employingEntity: "Harbor Light Media LLC", crewLegalName: "Rosa Delgado", role: "Gaffer" };
const filled = { ...asCreated, rate: "650", workDates: "2026-10-05|2026-10-06" };

test("create and edit refuse a document with blank producer-owned fields", { timeout: 120_000 }, async (t) => {
  const inherited = process.env.TEST_DATABASE_URL;
  delete process.env.TEST_DATABASE_URL;
  let db: Awaited<ReturnType<typeof startDatabase>>;
  try { db = await startDatabase(); }
  finally { if (inherited !== undefined) process.env.TEST_DATABASE_URL = inherited; }
  if (!db) {
    if (process.env.CI) throw new Error("startDatabase() returned null in CI; a real Postgres is required");
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.VERCEL_ENV = "development";
  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenantRoute } = await import("../../lib/route-tenant");
  const runtimeRequire = createRequire(import.meta.url);
  const identities = new AsyncLocalStorage<Identity | null>();

  function fakeRequire(id: string): unknown {
    if (id === "@/lib/route-tenant") {
      return {
        withTenantRoute: (handler: RouteHandler | ParamHandler) =>
          withTenantRoute(handler as RouteHandler, async () => identities.getStore() ?? null),
      };
    }
    if (id === "@/lib/admin-auth") {
      return { requireAdminUser: async () => identities.getStore() ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
    }
    return runtimeRequire(id.startsWith("@/") ? path.join(root, id.slice(2)) : id);
  }

  function loadRoute<T extends Record<string, unknown>>(file: string): T {
    const { outputText } = ts.transpileModule(readFileSync(path.join(root, file), "utf8"), {
      fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    const exports: Record<string, unknown> = {};
    new Function("require", "exports", outputText)(fakeRequire, exports);
    return exports as T;
  }

  const documents = loadRoute<{ POST: RouteHandler }>("app/api/documents/route.ts");
  const documentById = loadRoute<{ PATCH: ParamHandler }>("app/api/documents/[id]/route.ts");

  try {
    const tenant = await prismaUnsafe.tenant.create({ data: { name: "Fictional Memo Tenant", slug: `memo-schema-${randomUUID()}`, status: "ACTIVE" } });
    const owner: Identity = { tenantId: tenant.id, role: "OWNER", status: "ACTIVE" };
    const asTenant = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id, writable: true }, fn);

    const memoSeed = DEFAULT_DOCUMENT_TEMPLATES.find((seed) => seed.slug === "crew-deal-memo")!;
    const memoTemplate = await asTenant(() =>
      prisma.documentTemplate.create({
        data: {
          tenantId: tenant.id, name: memoSeed.name, slug: memoSeed.slug, category: memoSeed.category,
          description: memoSeed.description, requiresSignature: true, isExternal: true, fieldSchema: memoSeed.fieldSchema,
        },
      }),
    );

    const ndaSeed = DEFAULT_DOCUMENT_TEMPLATES.find((seed) => seed.slug === "nda")!;
    const ndaTemplate = await asTenant(() =>
      prisma.documentTemplate.create({
        data: {
          tenantId: tenant.id, name: ndaSeed.name, slug: ndaSeed.slug, category: ndaSeed.category,
          description: ndaSeed.description, requiresSignature: true, isExternal: true, fieldSchema: ndaSeed.fieldSchema,
        },
      }),
    );

    const post = (body: unknown) => identities.run(owner, () => documents.POST(new Request("https://workspace.example.invalid/api/documents", {
      method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
    })));
    const patch = (id: string, body: unknown) => identities.run(owner, () => documentById.PATCH(
      new Request(`https://workspace.example.invalid/api/documents/${id}`, {
        method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" },
      }),
      { params: Promise.resolve({ id }) },
    ));
    const counts = () => prismaUnsafe.document.count();

    await t.test("a) POST with the terms blank is refused and nothing is written", async () => {
      const before = await counts();
      const response = await post({ templateId: memoTemplate.id, formData: asCreated });
      assert.equal(response.status, 400);
      const body = await response.json();
      assert.match(body.error, /Rate and Work dates/);
      assert.match(body.error, /before saving this document\./);
      assert.deepEqual(Object.keys(body.fieldErrors).sort(), ["rate", "workDates"]);
      assert.equal(await counts(), before);
    });

    let createdId = "";
    await t.test("b) POST with the terms filled in is accepted and stored", async () => {
      const response = await post({ templateId: memoTemplate.id, formData: filled });
      assert.equal(response.status, 201);
      const created = await response.json();
      createdId = created.id;
      const stored = await prismaUnsafe.document.findUniqueOrThrow({ where: { id: created.id } });
      assert.equal((stored.formData as Record<string, unknown>).rate, "650");
    });

    await t.test("c) PATCH that blanks the rate is refused and the stored rate is unchanged", async () => {
      const response = await patch(createdId, { formData: { ...filled, rate: "" } });
      assert.equal(response.status, 400);
      const body = await response.json();
      assert.match(body.error, /Rate/);
      assert.match(body.error, /before saving this document\./);
      const stored = await prismaUnsafe.document.findUniqueOrThrow({ where: { id: createdId } });
      assert.equal((stored.formData as Record<string, unknown>).rate, "650");
    });

    await t.test("d) a template with no producer-owned fields still creates with empty formData", async () => {
      const response = await post({ templateId: ndaTemplate.id, formData: {} });
      assert.equal(response.status, 201);
      const created = await response.json();
      assert.equal(await prismaUnsafe.document.count({ where: { id: created.id } }), 1);
    });
  } finally {
    await db.stop();
  }
});

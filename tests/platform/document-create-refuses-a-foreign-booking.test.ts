/**
 * A crew document names the roster line it books with a client-supplied
 * `projectCrewId`. That id has to be looked up inside the caller's own tenant
 * and, when a project is also given, inside that project, before it is
 * trusted. An id that does not resolve there (missing, another project's
 * booking, or another tenant's booking) must be refused with 404 and nothing
 * written, exactly like a document whose templateId or crewMemberId does not
 * resolve. Only a booking that really is the caller's own may be stored.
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
import { startDatabase } from "./helpers/ephemeral-db";

type Identity = NonNullable<ResolvedRouteContext>;
type RouteHandler = (request: Request) => Promise<Response>;
const root = process.cwd();
const routeFile = "app/api/documents/route.ts";

test("POST /api/documents refuses a projectCrewId that is not the caller's own booking", { timeout: 120_000 }, async (t) => {
  const inherited = process.env.TEST_DATABASE_URL;
  delete process.env.TEST_DATABASE_URL;
  let db: Awaited<ReturnType<typeof startDatabase>>;
  try { db = await startDatabase(); }
  finally { if (inherited !== undefined) process.env.TEST_DATABASE_URL = inherited; }
  if (!db) {
    if (process.env.CI) throw new Error("startDatabase() returned null in CI; a real Postgres is required");
    t.skip("no local Postgres available for startDatabase()");
    return;
  }
  assert.equal(db.kind, "pglite-socket");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.VERCEL_ENV = "development";
  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const { withTenantRoute } = await import("../../lib/route-tenant");
  const runtimeRequire = createRequire(import.meta.url);
  const identities = new AsyncLocalStorage<Identity | null>();

  function loadRoute(file: string): Record<string, RouteHandler> {
    const { outputText } = ts.transpileModule(readFileSync(path.join(root, file), "utf8"), {
      fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    const exports: Record<string, RouteHandler> = {};
    new Function("require", "exports", outputText)((id: string): unknown => {
      if (id === "@/lib/route-tenant") return { withTenantRoute: (handler: RouteHandler) => withTenantRoute(handler, async () => identities.getStore() ?? null) };
      if (id === "@/lib/admin-auth") return { requireAdminUser: async () => identities.getStore() ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
      return runtimeRequire(id.startsWith("@/") ? path.join(root, id.slice(2)) : id);
    }, exports);
    return exports;
  }
  const documents = loadRoute(routeFile);

  try {
    const tenantA = await prismaUnsafe.tenant.create({ data: { name: "Fictional Booking Tenant A", slug: `booking-a-${randomUUID()}`, status: "ACTIVE" } });
    const tenantB = await prismaUnsafe.tenant.create({ data: { name: "Fictional Booking Tenant B", slug: `booking-b-${randomUUID()}`, status: "ACTIVE" } });
    const owner: Identity = { tenantId: tenantA.id, role: "OWNER", status: "ACTIVE" };
    const asTenant = <T>(tenantId: string, fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true }, fn);

    const clientA = await asTenant(tenantA.id, () => prisma.client.create({ data: { tenantId: tenantA.id, name: "Fictional Client A" } }));
    const projectA = await asTenant(tenantA.id, () => prisma.project.create({ data: { tenantId: tenantA.id, clientId: clientA.id, name: "Workshop film A" } }));
    const projectA2 = await asTenant(tenantA.id, () => prisma.project.create({ data: { tenantId: tenantA.id, clientId: clientA.id, name: "Second workshop film A" } }));
    const crewMemberA = await asTenant(tenantA.id, () => prisma.crewMember.create({ data: { tenantId: tenantA.id, name: "Fictional Gaffer", role: "Gaffer" } }));
    const bookingA = await asTenant(tenantA.id, () => prisma.projectCrew.create({ data: { tenantId: tenantA.id, projectId: projectA.id, crewMemberId: crewMemberA.id, name: "Fictional Gaffer", role: "Gaffer", dayRateCents: 85000 } }));
    const bookingA2 = await asTenant(tenantA.id, () => prisma.projectCrew.create({ data: { tenantId: tenantA.id, projectId: projectA2.id, name: "Booked on the other project", role: "Grip", dayRateCents: 85000 } }));
    const template = await asTenant(tenantA.id, () => prisma.documentTemplate.create({ data: { tenantId: tenantA.id, name: "Crew Invoice", slug: "crew-invoice", category: "FINANCIAL", description: "Fictional crew invoice template", fieldSchema: { sections: [] } } }));

    const clientB = await asTenant(tenantB.id, () => prisma.client.create({ data: { tenantId: tenantB.id, name: "Fictional Client B" } }));
    const projectB = await asTenant(tenantB.id, () => prisma.project.create({ data: { tenantId: tenantB.id, clientId: clientB.id, name: "Workshop film B" } }));
    const bookingB = await asTenant(tenantB.id, () => prisma.projectCrew.create({ data: { tenantId: tenantB.id, projectId: projectB.id, name: "Foreign booking", role: "Grip", dayRateCents: 85000 } }));

    const call = (body: unknown) => identities.run(owner, () => documents.POST(new Request("https://workspace.example.invalid/api/documents", {
      method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
    })));
    const totals = () => Promise.all([prismaUnsafe.document.count(), prismaUnsafe.crewInvoice.count()]);

    await t.test("a foreign tenant's booking id is refused even under the caller's own project", async () => {
      const [documentsBefore, invoicesBefore] = await totals();
      const response = await call({ templateId: template.id, projectId: projectA.id, projectCrewId: bookingB.id });
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error, "Crew roster line not found on this project");
      assert.deepEqual(await totals(), [documentsBefore, invoicesBefore]);
    });

    // The case above is also refused by the projectId filter alone. With no
    // project in the body the route narrows by id only, so this is the one
    // where tenant scoping is the only thing standing between the caller and
    // another workspace's booking.
    await t.test("a foreign tenant's booking id is refused with no project to narrow by", async () => {
      const [documentsBefore, invoicesBefore] = await totals();
      const response = await call({ templateId: template.id, projectCrewId: bookingB.id });
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error, "Crew roster line not found on this project");
      assert.deepEqual(await totals(), [documentsBefore, invoicesBefore]);
    });

    await t.test("a booking id that names no row is refused", async () => {
      const [documentsBefore, invoicesBefore] = await totals();
      const response = await call({ templateId: template.id, projectId: projectA.id, projectCrewId: "missing-booking" });
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error, "Crew roster line not found on this project");
      assert.deepEqual(await totals(), [documentsBefore, invoicesBefore]);
    });

    await t.test("a booking on a different project in the same tenant is refused", async () => {
      const [documentsBefore, invoicesBefore] = await totals();
      const response = await call({ templateId: template.id, projectId: projectA.id, projectCrewId: bookingA2.id });
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error, "Crew roster line not found on this project");
      assert.deepEqual(await totals(), [documentsBefore, invoicesBefore]);
    });

    await t.test("the caller's own booking on the caller's own project is accepted and stored", async () => {
      const response = await call({ templateId: template.id, projectId: projectA.id, projectCrewId: bookingA.id, crewMemberId: crewMemberA.id });
      assert.equal(response.status, 201);
      const created = await response.json();
      assert.equal(created.projectCrewId, bookingA.id);
      assert.equal(created.tenantId, tenantA.id);
      const invoices = await prismaUnsafe.crewInvoice.findMany({ where: { documentId: created.id } });
      assert.equal(invoices.length, 1);
      assert.equal(invoices[0].crewMemberId, crewMemberA.id);
    });
  } finally {
    await db.stop();
  }
});

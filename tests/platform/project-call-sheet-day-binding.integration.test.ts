import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { requireTenant, withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";
import { startDatabase } from "./helpers/ephemeral-db";

const routeFile = "app/api/production/callsheets/route.ts";
type Fixture = { projectId: string; dayId: string };
type RouteHandler = (request: Request) => Promise<Response>;

test("call sheet creation binds its optional shoot day to the selected project", async (t) => {
  assert.ok(!process.env.TEST_DATABASE_URL, "unset TEST_DATABASE_URL; this gate requires disposable PGlite");
  const db = await startDatabase();
  assert.ok(db, "a disposable database is required; this gate must not skip");
  const previousEnv = {
    POSTGRES_PRISMA_URL: process.env.POSTGRES_PRISMA_URL,
    POSTGRES_URL_NON_POOLING: process.env.POSTGRES_URL_NON_POOLING,
  };
  let disconnect: (() => Promise<void>) | undefined;

  try {
    assert.equal(db.kind, "pglite-socket");
    assert.equal(new URL(db.url).hostname, "127.0.0.1");
    process.env.POSTGRES_PRISMA_URL = db.url;
    process.env.POSTGRES_URL_NON_POOLING = db.url;
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    disconnect = () => prisma.$disconnect();
    const adminAuth = await import("../../lib/admin-auth");
    const { withTenantRoute } = await import("../../lib/route-tenant");
    const runtimeRequire = createRequire(import.meta.url);
    const { outputText } = ts.transpileModule(readFileSync(routeFile, "utf8"), {
      fileName: routeFile,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const exports: Record<string, unknown> = {};
    const scopedRequire = (id: string): unknown => {
      if (id === "@/lib/route-tenant") {
        return {
          withTenantRoute: (handler: RouteHandler) => withTenantRoute(handler, async () => ({
            tenantId: requireTenant().tenantId, userId: "synthetic-owner",
            role: "OWNER", status: "ACTIVE", accessibleProjectIds: null,
          }) as unknown as NonNullable<ResolvedRouteContext>),
        };
      }
      if (id === "@/lib/admin-auth") {
        return {
          ...adminAuth,
          requireAdminUser: async () => ({
            id: "synthetic-owner", tenantId: requireTenant().tenantId, role: "OWNER",
          }),
        };
      }
      // Keep analytics and optional hospital work outside this persistence
      // gate. Authentication is the only substituted application boundary.
      if (id === "@/lib/server-analytics") return { trackServerEvent: () => {} };
      if (id === "@/lib/run-after") return { runAfter: () => {} };
      if (id === "@/lib/places/hospital-lookup") {
        return { findNearestHospital: async () => ({ ok: false }) };
      }
      return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
    };
    // The actual handler, withTenantRoute, tenant/ref/closure guards, activity
    // writer and scoped Prisma all execute against the disposable database.
    new Function("require", "exports", outputText)(scopedRequire, exports);
    const post = exports.POST as RouteHandler;

    const tenantA = await prisma.tenant.create({ data: { slug: "call-sheet-day-a", name: "Call Sheet Day A" } });
    const tenantB = await prisma.tenant.create({ data: { slug: "call-sheet-day-b", name: "Call Sheet Day B" } });
    const asTenant = <T>(tenantId: string, fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true }, fn);
    let sequence = 0;

    async function fixture(tenantId = tenantA.id, state: "open" | "wrap" | "closed" = "open"): Promise<Fixture> {
      return asTenant(tenantId, async () => {
        const label = ++sequence;
        const client = await prisma.client.create({ data: { tenantId, name: "Synthetic client " + label } });
        const project = await prisma.project.create({
          data: {
            tenantId, clientId: client.id, name: "Synthetic call sheet project " + label,
            status: state === "wrap" ? "wrap" : "ACTIVE",
            deletedAt: state === "closed" ? new Date("2026-09-01T00:00:00Z") : null,
          },
        });
        const day = await prisma.scheduleDay.create({
          data: { tenantId, projectId: project.id, date: new Date("2026-09-09T12:00:00Z"), startTime: "09:00" },
        });
        return { projectId: project.id, dayId: day.id };
      });
    }

    async function snapshot() {
      const orderBy = { id: "asc" as const };
      return JSON.stringify(await Promise.all([
        prismaUnsafe.callSheet.findMany({ orderBy }),
        prismaUnsafe.scheduleDay.findMany({ orderBy }),
        prismaUnsafe.activity.findMany({ orderBy }),
      ]));
    }

    function invoke(projectId: string, scheduleDayId: string | null) {
      return asTenant(tenantA.id, () => post(new Request("http://localhost/api/production/callsheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, scheduleDayId, shootDate: "2026-09-09", callTime: "09:00" }),
      })));
    }

    async function assertCreated(f: Fixture, scheduleDayId: string | null) {
      const daysBefore = await prismaUnsafe.scheduleDay.findMany({ orderBy: { id: "asc" } });
      const activitiesBefore = await prismaUnsafe.activity.count();
      const response = await invoke(f.projectId, scheduleDayId);
      const payload = await response.json();
      assert.equal(response.status, 201, JSON.stringify(payload));
      const saved = await prismaUnsafe.callSheet.findUniqueOrThrow({ where: { id: payload.id } });
      assert.equal(saved.tenantId, tenantA.id);
      assert.equal(saved.projectId, f.projectId);
      assert.equal(saved.scheduleDayId, scheduleDayId);
      assert.equal(saved.callTime, "09:00");
      assert.equal(saved.shootDate.toISOString(), "2026-09-09T12:00:00.000Z");
      assert.equal(payload.project.id, f.projectId);
      assert.deepEqual(await prismaUnsafe.scheduleDay.findMany({ orderBy: { id: "asc" } }), daysBefore);
      assert.equal(await prismaUnsafe.activity.count(), activitiesBefore + 1);
    }

    async function assertRefused(projectId: string, dayId: string, status: number, message?: RegExp) {
      const before = await snapshot();
      const response = await invoke(projectId, dayId);
      const payload = await response.json();
      const after = await snapshot();
      assert.equal(response.status, status, JSON.stringify({ payload, rowsUnchanged: after === before }));
      assert.equal(typeof payload.error, "string");
      if (message) assert.match(payload.error, message);
      assert.equal(after, before, "a refusal must leave call sheets, shoot days and activities unchanged in both tenants");
    }

    await t.test("an open project accepts its own shoot day", async () => {
      const f = await fixture();
      await assertCreated(f, f.dayId);
    });
    await t.test("a call sheet can still be created without a linked shoot day", async () => {
      const f = await fixture();
      await assertCreated(f, null);
    });
    await t.test("a wrap-stage project accepts its own shoot day", async () => {
      const f = await fixture(tenantA.id, "wrap");
      await assertCreated(f, f.dayId);
    });
    await t.test("another project in the same tenant cannot supply the shoot day", async () => {
      const selected = await fixture();
      const other = await fixture();
      await assertRefused(selected.projectId, other.dayId, 409, /(?:shoot|schedule) day.*(?:this|selected) project/i);
    });
    await t.test("a missing shoot day returns 404 without writing", async () => {
      const f = await fixture();
      await assertRefused(f.projectId, "missing-shoot-day", 404);
    });
    await t.test("a foreign tenant's shoot day returns 404 without writing", async () => {
      const selected = await fixture();
      const foreign = await fixture(tenantB.id);
      await assertRefused(selected.projectId, foreign.dayId, 404);
    });
    await t.test("a foreign project returns 404 without writing", async () => {
      const foreign = await fixture(tenantB.id);
      await assertRefused(foreign.projectId, foreign.dayId, 404);
    });
    await t.test("a closed project still refuses creation before writing", async () => {
      const f = await fixture(tenantA.id, "closed");
      await assertRefused(f.projectId, f.dayId, 409, /Project is closed\. Reopen it to add a call sheet\./);
    });
  } finally {
    await disconnect?.();
    await db.stop();
    for (const key of Object.keys(previousEnv) as Array<keyof typeof previousEnv>) {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    }
  }
});

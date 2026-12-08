import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { requireTenant, withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";
import { startDatabase } from "./helpers/ephemeral-db";

const routeFile = "app/api/production/callsheets/[id]/route.ts";
const sourceRoot = process.env.PE_CALL_SHEET_WRITE_TEST_SOURCE_ROOT ?? process.cwd();
type RouteHandler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;
type Fixture = { projectId: string; callSheetId: string; dayId: string; scheduleId: string; locationId: string };
type Method = "GET" | "PATCH" | "DELETE";

test("call sheet writes preserve tenant boundaries and the existing deletedAt closure rule", async (t) => {
  assert.ok(!process.env.TEST_DATABASE_URL, "unset TEST_DATABASE_URL; this gate requires disposable PGlite");
  const db = await startDatabase();
  assert.ok(db, "the disposable database is required; this gate must not skip");
  assert.equal(db.kind, "pglite-socket");
  assert.equal(new URL(db.url).hostname, "127.0.0.1");
  const previousEnv = {
    POSTGRES_PRISMA_URL: process.env.POSTGRES_PRISMA_URL,
    POSTGRES_URL_NON_POOLING: process.env.POSTGRES_URL_NON_POOLING,
  };
  let disconnect: (() => Promise<void>) | undefined;

  try {
    process.env.POSTGRES_PRISMA_URL = db.url;
    process.env.POSTGRES_URL_NON_POOLING = db.url;
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    disconnect = () => prisma.$disconnect();
    const adminAuth = await import("../../lib/admin-auth");
    const { withTenantRoute } = await import("../../lib/route-tenant");
    const runtimeRequire = createRequire(import.meta.url);
    const pending: Array<() => Promise<void>> = [];
    const effects = { scheduled: 0, calendar: [] as Array<{ tenantId: string; scheduleDayId: string }> };
    const errors: string[] = [];
    const file = path.join(sourceRoot, routeFile);
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
      fileName: file,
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
        return { ...adminAuth, authorizeRequest: async () => { requireTenant(); return null; } };
      }
      if (id === "next/server") {
        return {
          ...runtimeRequire("next/server"),
          after: (callback: () => Promise<void>) => { effects.scheduled++; pending.push(callback); },
        };
      }
      if (id === "@/lib/schedule-calendar-sync") {
        return { syncScheduleDayToCalendar: async (tenantId: string, scheduleDayId: string) => {
          effects.calendar.push({ tenantId, scheduleDayId });
        } };
      }
      if (id === "@/lib/logger") {
        return { logError: (context: unknown, error: unknown) => errors.push(`${JSON.stringify(context)}: ${String(error)}`) };
      }
      return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
    };
    // The route, real tenant wrapper/scoped Prisma, wrap-access, shoot-day
    // propagation and activity writer execute. Only identity, Next's deferred
    // callback scheduling and provider dispatch are substituted. No live DB or
    // calendar can be reached; deferred callbacks are drained after each call.
    new Function("require", "exports", outputText)(scopedRequire, exports);

    const tenantA = await prisma.tenant.create({ data: { slug: "call-sheet-writes-a", name: "Call Sheet Writes A" } });
    const tenantB = await prisma.tenant.create({ data: { slug: "call-sheet-writes-b", name: "Call Sheet Writes B" } });
    const asTenant = <T>(tenantId: string, fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true }, fn);
    let sequence = 0;

    async function fixture(tenantId = tenantA.id, state: "open" | "wrap" | "closed" = "open", linked = true): Promise<Fixture> {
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
        const location = await prisma.location.create({ data: { tenantId, name: "Synthetic linked stage " + label } });
        await prisma.projectLocation.create({ data: { tenantId, projectId: project.id, locationId: location.id } });
        const day = await prisma.scheduleDay.create({
          data: {
            tenantId, projectId: project.id, date: new Date("2026-10-15T12:00:00Z"),
            startTime: "07:00", wrapTime: "18:00", locationName: "Original stage",
            locationAddress: "Original fixture address", notes: "Original day notes",
          },
        });
        const callSheet = await prisma.callSheet.create({
          data: {
            tenantId, projectId: project.id, scheduleDayId: linked ? day.id : null,
            shootDate: day.date, callTime: day.startTime, wrapTime: day.wrapTime,
            locationName: day.locationName, locationAddress: day.locationAddress,
            generalNotes: "Original manual notes", parkingNotes: "Original parking",
          },
        });
        const schedule = await prisma.shootDaySchedule.create({
          data: { tenantId, projectId: project.id, scheduleDayId: day.id, callSheetId: linked ? callSheet.id : null, title: "Synthetic schedule" },
        });
        await prisma.scheduleBlock.create({
          data: { tenantId, shootDayScheduleId: schedule.id, blockType: "CUSTOM", startTime: "09:00", endTime: "09:30", title: "Preserved setup" },
        });
        await prisma.crewCall.create({
          data: { tenantId, callSheetId: callSheet.id, name: "Synthetic crew", role: "Camera", callTime: "07:00" },
        });
        await prisma.callSheetNote.create({ data: { tenantId, callSheetId: callSheet.id, body: "Preserved production note" } });
        await prisma.activity.create({ data: { tenantId, projectId: project.id, type: "created", description: "Fixture activity" } });
        return { projectId: project.id, callSheetId: callSheet.id, dayId: day.id, scheduleId: schedule.id, locationId: location.id };
      });
    }

    function patch(f: Fixture) {
      return {
        generalNotes: "  Revised manual notes  ", parkingNotes: "  Revised parking  ",
        shootDate: "2026-10-16", callTime: "08:30", wrapTime: "17:45",
        locationName: "Revised linked stage", locationAddress: "Revised fixture address", locationId: f.locationId,
      };
    }

    async function snapshot() {
      const orderBy = { id: "asc" as const };
      return JSON.stringify(await Promise.all([
        prismaUnsafe.project.findMany({ orderBy }),
        prismaUnsafe.location.findMany({ orderBy }),
        prismaUnsafe.projectLocation.findMany({ orderBy }),
        prismaUnsafe.callSheet.findMany({ orderBy }),
        prismaUnsafe.scheduleDay.findMany({ orderBy }),
        prismaUnsafe.shootDaySchedule.findMany({ orderBy }),
        prismaUnsafe.scheduleBlock.findMany({ orderBy }),
        prismaUnsafe.crewCall.findMany({ orderBy }),
        prismaUnsafe.callSheetNote.findMany({ orderBy }),
        prismaUnsafe.activity.findMany({ orderBy }),
      ]));
    }

    async function invoke(method: Method, id: string, body?: unknown) {
      const request = new Request(`http://localhost/api/production/callsheets/${id}`, {
        method,
        ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      const handler = exports[method] as RouteHandler;
      const response = await asTenant(tenantA.id, () => handler(request, { params: Promise.resolve({ id }) }));
      for (const callback of pending.splice(0)) await asTenant(tenantA.id, callback);
      return response;
    }

    async function assertRefused(method: "PATCH" | "DELETE", id: string, status: number, f: Fixture) {
      const before = await snapshot();
      const effectsBefore = structuredClone(effects);
      const response = await invoke(method, id, method === "PATCH" ? patch(f) : undefined);
      const payload = await response.json();
      const after = await snapshot();
      assert.equal(response.status, status, JSON.stringify({ payload, rowsUnchanged: before === after, effects, effectsBefore, errors }));
      assert.equal(typeof payload.error, "string");
      if (status === 409) assert.match(payload.error, /^Project is closed\. Reopen it to .+\.$/);
      assert.equal(after, before, "refusal must preserve every call sheet, day, schedule link/block, child row and activity in both tenants");
      assert.deepEqual(effects, effectsBefore, "refusal must not schedule or dispatch a calendar side effect");
    }

    async function assertPatched(f: Fixture) {
      const activityCount = await prismaUnsafe.activity.count();
      const effectsBefore = structuredClone(effects);
      const scheduleBefore = await prismaUnsafe.shootDaySchedule.findUniqueOrThrow({ where: { id: f.scheduleId } });
      const blocksBefore = await prismaUnsafe.scheduleBlock.findMany({ where: { shootDayScheduleId: f.scheduleId } });
      const response = await invoke("PATCH", f.callSheetId, patch(f));
      const payload = await response.json();
      assert.equal(response.status, 200, JSON.stringify({ payload, errors }));
      const saved = await prismaUnsafe.callSheet.findUniqueOrThrow({ where: { id: f.callSheetId } });
      assert.equal(saved.tenantId, tenantA.id);
      assert.equal(saved.projectId, f.projectId);
      assert.equal(saved.generalNotes, "Revised manual notes");
      assert.equal(saved.parkingNotes, "Revised parking");
      assert.equal(saved.shootDate.toISOString(), "2026-10-16T12:00:00.000Z");
      assert.equal(saved.callTime, "08:30");
      assert.equal(saved.wrapTime, "17:45");
      assert.equal(saved.locationId, f.locationId);
      assert.equal(saved.locationName, "Revised linked stage");
      assert.equal(saved.locationAddress, "Revised fixture address");
      assert.equal(payload.generalNotes, saved.generalNotes);
      assert.equal(payload.project.id, f.projectId);
      const day = await prismaUnsafe.scheduleDay.findUniqueOrThrow({ where: { id: f.dayId } });
      assert.equal(day.date.toISOString(), saved.shootDate.toISOString());
      assert.equal(day.startTime, saved.callTime);
      assert.equal(day.wrapTime, saved.wrapTime);
      assert.equal(day.locationId, saved.locationId);
      assert.equal(day.locationName, saved.locationName);
      assert.equal(day.locationAddress, saved.locationAddress);
      assert.equal(day.notes, "Original day notes", "manual call-sheet notes must not overwrite day notes");
      assert.deepEqual(await prismaUnsafe.shootDaySchedule.findUniqueOrThrow({ where: { id: f.scheduleId } }), scheduleBefore);
      assert.deepEqual(await prismaUnsafe.scheduleBlock.findMany({ where: { shootDayScheduleId: f.scheduleId } }), blocksBefore);
      assert.equal(await prismaUnsafe.activity.count(), activityCount + 1);
      assert.equal(effects.scheduled, effectsBefore.scheduled + 1);
      assert.deepEqual(effects.calendar.slice(effectsBefore.calendar.length), [{ tenantId: tenantA.id, scheduleDayId: f.dayId }]);
      assert.deepEqual(errors, []);
    }

    async function assertDeleted(f: Fixture) {
      const dayBefore = await prismaUnsafe.scheduleDay.findUniqueOrThrow({ where: { id: f.dayId } });
      const blocksBefore = await prismaUnsafe.scheduleBlock.findMany({ where: { shootDayScheduleId: f.scheduleId } });
      const activityCount = await prismaUnsafe.activity.count();
      const effectsBefore = structuredClone(effects);
      const response = await invoke("DELETE", f.callSheetId);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { success: true });
      assert.equal(await prismaUnsafe.callSheet.findUnique({ where: { id: f.callSheetId } }), null);
      assert.equal(await prismaUnsafe.crewCall.count({ where: { callSheetId: f.callSheetId } }), 0);
      assert.equal(await prismaUnsafe.callSheetNote.count({ where: { callSheetId: f.callSheetId } }), 0);
      assert.deepEqual(await prismaUnsafe.scheduleDay.findUniqueOrThrow({ where: { id: f.dayId } }), dayBefore);
      const schedule = await prismaUnsafe.shootDaySchedule.findUniqueOrThrow({ where: { id: f.scheduleId } });
      assert.equal(schedule.scheduleDayId, f.dayId);
      assert.equal(schedule.callSheetId, null, "deleting the call sheet must detach, not delete, its schedule");
      assert.deepEqual(await prismaUnsafe.scheduleBlock.findMany({ where: { shootDayScheduleId: f.scheduleId } }), blocksBefore);
      assert.equal(await prismaUnsafe.activity.count(), activityCount + 1);
      assert.deepEqual(effects, effectsBefore);
      assert.deepEqual(errors, []);
    }

    for (const state of ["open", "wrap"] as const) {
      await t.test(`${state} project PATCH preserves manual fields and propagates its anchors`, async () => {
        await assertPatched(await fixture(tenantA.id, state));
      });
      await t.test(`${state} project DELETE remains allowed and preserves the shoot day`, async () => {
        await assertDeleted(await fixture(tenantA.id, state));
      });
    }
    for (const linked of [true, false]) {
      for (const method of ["PATCH", "DELETE"] as const) {
        await t.test(`closed ${linked ? "linked" : "unlinked"} call sheet ${method} refuses before rows or side effects change`, async () => {
          const f = await fixture(tenantA.id, "closed", linked);
          await assertRefused(method, f.callSheetId, 409, f);
        });
      }
    }
    for (const method of ["PATCH", "DELETE"] as const) {
      await t.test(`${method} of a missing call sheet returns 404 without changing either tenant`, async () => {
        await assertRefused(method, "missing-call-sheet", 404, await fixture());
      });
      await t.test(`${method} of a foreign closed call sheet returns 404 without disclosing its closure`, async () => {
        const foreign = await fixture(tenantB.id, "closed");
        await assertRefused(method, foreign.callSheetId, 404, foreign);
      });
    }
    await t.test("GET keeps a closed call sheet readable and still hides foreign or missing IDs", async () => {
      const own = await fixture(tenantA.id, "closed");
      const foreign = await fixture(tenantB.id, "closed");
      const before = await snapshot();
      const effectsBefore = structuredClone(effects);
      const response = await invoke("GET", own.callSheetId);
      const payload = await response.json();
      assert.equal(response.status, 200);
      assert.equal(payload.id, own.callSheetId);
      assert.equal(payload.project.id, own.projectId);
      assert.equal(payload.generalNotes, "Original manual notes");
      assert.equal(payload.crewCalls.length, 1);
      for (const id of [foreign.callSheetId, "missing-call-sheet"]) assert.equal((await invoke("GET", id)).status, 404);
      assert.equal(await snapshot(), before);
      assert.deepEqual(effects, effectsBefore);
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

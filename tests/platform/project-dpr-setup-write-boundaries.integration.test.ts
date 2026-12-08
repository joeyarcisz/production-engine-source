import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { requireTenant, withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";
import { startDatabase } from "./helpers/ephemeral-db";

type Action = "create" | "start" | "wrap" | "addSetup" | "patchSetup";
type ReportStatus = "draft" | "in_progress" | "wrapped";
type ProjectState = "open" | "wrap" | "closed";
type Params = { id: string; setupId: string };
type Handler = (request: Request, context: { params: Promise<Params> }) => Promise<Response>;
type Fixture = { tenantId: string; projectId: string; callSheetId: string; dprId: string; setupId: string };
const routeFiles: Record<Action, string> = {
  create: "app/api/shoot/dprs/route.ts",
  start: "app/api/shoot/dprs/[id]/start/route.ts",
  wrap: "app/api/shoot/dprs/[id]/wrap/route.ts",
  addSetup: "app/api/shoot/dprs/[id]/setups/route.ts",
  patchSetup: "app/api/shoot/dprs/[id]/setups/[setupId]/route.ts",
};
const sourceRoot = process.env.PE_DPR_SETUP_WRITE_TEST_SOURCE_ROOT ?? process.cwd();

test("DPR writes and setup updates preserve current project, tenant, closure and lifecycle contracts", async (t) => {
  assert.ok(!process.env.TEST_DATABASE_URL, "unset TEST_DATABASE_URL; this gate requires disposable PGlite");
  const db = await startDatabase();
  assert.ok(db, "the disposable database is required; do not skip this gate");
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
    const penalty = await import("../../lib/meal-penalty");
    const runtimeRequire = createRequire(import.meta.url);
    const modules = new Map<string, Record<string, unknown>>();
    const pending: Array<() => Promise<unknown>> = [];
    const effects = { mealReads: 0, mealComputations: 0, scheduled: 0, materializations: [] as string[] };
    const errors: string[] = [];
    const observedPrisma = new Proxy(prisma, {
      get(target, key) {
        if (key !== "mealEvent") return Reflect.get(target, key);
        return new Proxy(target.mealEvent, {
          get(delegate, operation) {
            const value: unknown = Reflect.get(delegate, operation);
            if (operation !== "findMany" || typeof value !== "function") return value;
            return (...args: unknown[]) => { effects.mealReads++; return Reflect.apply(value, delegate, args); };
          },
        });
      },
    });
    function load(relative: string, route = false): Record<string, unknown> {
      const file = path.join(route ? sourceRoot : process.cwd(), relative);
      const cached = modules.get(file); if (cached) return cached;
      // An absent PATCH is a separate intended assertion failure in each
      // scenario, not a top-level import failure hiding the existing controls.
      if (!existsSync(file)) return {};
      const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
        fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      });
      const exports: Record<string, unknown> = {};
      modules.set(file, exports);
      new Function("require", "exports", outputText)((id: string): unknown => {
        if (id === "@/lib/prisma" || id === "./prisma") return { prisma: observedPrisma };
        if (id === "@/lib/route-tenant") return {
          withTenantRoute: (handler: Handler) => withTenantRoute(handler, async () => ({
            tenantId: requireTenant().tenantId, userId: "synthetic-owner", role: "OWNER", status: "ACTIVE", accessibleProjectIds: null,
          }) as unknown as NonNullable<ResolvedRouteContext>),
        };
        if (id === "@/lib/admin-auth") return {
          ...adminAuth,
          authorizeRequest: async () => { requireTenant(); return null; },
          getSessionUserFromRequest: async () => ({ id: "synthetic-owner", tenantId: requireTenant().tenantId }),
        };
        if (id === "next/server") return {
          ...runtimeRequire(id),
          after: (callback: () => Promise<unknown>) => { effects.scheduled++; pending.push(callback); },
        };
        if (id === "@/lib/run-after") return load("lib/run-after.ts");
        if (id === "@/lib/meal-penalty") return {
          ...penalty,
          computeMealPenalty: (input: Parameters<typeof penalty.computeMealPenalty>[0]) => {
            effects.mealComputations++; return penalty.computeMealPenalty(input);
          },
        };
        if (id === "@/lib/dpr-actualization") return {
          materializeDprActualizations: async (dprId: string) => {
            effects.materializations.push(dprId);
            const fn = load("lib/dpr-actualization.ts").materializeDprActualizations as (id: string) => Promise<unknown>;
            return fn(dprId);
          },
        };
        if (id === "@/lib/logger" || id === "./logger") return { logError: (context: unknown, error: unknown) => errors.push(`${JSON.stringify(context)}: ${String(error)}`) };
        return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id.startsWith(".") ? path.resolve(path.dirname(file), id) : id);
      }, exports);
      return exports;
    }
    // Actual route bodies, tenant wrapper, scoped Prisma, ownership/closure/
    // lifecycle/date helpers, activity, meal computation and materialization
    // run. Only identity and Next's callback scheduling are seams.
    const routes = Object.fromEntries(Object.entries(routeFiles).map(([action, file]) => [action, load(file, true)])) as Record<Action, Record<string, unknown>>;
    const tenantA = await prisma.tenant.create({ data: { slug: "dpr-write-a", name: "DPR Writes A" } });
    const tenantB = await prisma.tenant.create({ data: { slug: "dpr-write-b", name: "DPR Writes B" } });
    const asTenant = <T>(tenantId: string, fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true }, fn);
    let sequence = 0;
    async function fixture(options: { tenantId?: string; projectState?: ProjectState; status?: ReportStatus; withReport?: boolean } = {}): Promise<Fixture> {
      const tenantId = options.tenantId ?? tenantA.id;
      return asTenant(tenantId, async () => {
        const n = ++sequence;
        const client = await prisma.client.create({ data: { tenantId, name: `Synthetic client ${n}` } });
        const project = await prisma.project.create({ data: {
          tenantId, clientId: client.id, name: `Synthetic DPR project ${n}`,
          status: options.projectState === "wrap" ? "wrap" : "ACTIVE",
          deletedAt: options.projectState === "closed" ? new Date("2026-09-01T00:00:00Z") : null,
        } });
        const callSheet = await prisma.callSheet.create({ data: { tenantId, projectId: project.id, shootDate: new Date("2026-10-20T12:00:00Z"), callTime: "07:00", generalNotes: "Preserved call-sheet notes" } });
        const f: Fixture = { tenantId, projectId: project.id, callSheetId: callSheet.id, dprId: "", setupId: "" };
        if (options.withReport === false) return f;
        const status = options.status ?? "draft";
        const dpr = await prisma.dailyProductionReport.create({ data: {
          tenantId, projectId: project.id, callSheetId: callSheet.id, shootDate: callSheet.shootDate, status,
          startedAt: status === "draft" ? null : new Date("2026-10-20T07:00:00Z"),
          wrappedAt: status === "wrapped" ? new Date("2026-10-21T00:00:00Z") : null,
          morningNotes: "Preserved morning", lunchCheckNotes: "Preserved lunch", wrapNotes: "Preserved wrap",
          setupsPlanned: 4, setupsCompleted: 1, pagesPlanned: 3, pagesCompleted: 1,
        } });
        const setup = await prisma.dPRSetup.create({ data: {
          tenantId, dprId: dpr.id, label: "Original camera setup", sortOrder: 7,
          plannedAt: new Date("2026-10-20T14:00:00Z"), actualStartAt: new Date("2026-10-20T14:10:00Z"), actualEndAt: new Date("2026-10-20T14:45:00Z"),
          completed: false, notes: "Preserved setup notes", shotIds: ["preserved-shot-reference"],
        } });
        await prisma.mealEvent.createMany({ data: [
          { tenantId, dprId: dpr.id, calledAt: new Date("2026-10-20T13:40:00Z"), penaltyUnits: 77, notes: "First meal" },
          { tenantId, dprId: dpr.id, calledAt: new Date("2026-10-20T20:20:00Z"), penaltyUnits: 88, notes: "Second meal" },
        ] });
        await prisma.hotCostEntry.create({ data: { tenantId, projectId: project.id, dprId: dpr.id, category: "other", label: "Approved synthetic hot cost", amountCents: 120050, approved: true } });
        await prisma.activity.create({ data: { tenantId, projectId: project.id, type: "created", description: "Fixture activity" } });
        return { ...f, dprId: dpr.id, setupId: setup.id };
      });
    }
    async function snapshot() {
      const orderBy = { id: "asc" as const };
      return JSON.stringify(await Promise.all([
        prismaUnsafe.project.findMany({ orderBy }), prismaUnsafe.callSheet.findMany({ orderBy }),
        prismaUnsafe.dailyProductionReport.findMany({ orderBy }), prismaUnsafe.dPRSetup.findMany({ orderBy }),
        prismaUnsafe.mealEvent.findMany({ orderBy }), prismaUnsafe.hotCostEntry.findMany({ orderBy }),
        prismaUnsafe.actualizationEntry.findMany({ orderBy }), prismaUnsafe.commitmentLedgerEntry.findMany({ orderBy }),
        prismaUnsafe.activity.findMany({ orderBy }),
      ]));
    }
    const creation = (f: Fixture) => ({ projectId: f.projectId, callSheetId: f.callSheetId, shootDate: "2026-11-05", morningNotes: "New report notes" });
    const addition = { label: "New camera setup", plannedAt: "2026-10-20T16:00:00Z", sortOrder: 8, notes: "New setup note" };
    const fullPatch = { label: "Corrected camera setup", plannedAt: "2026-10-21", actualStartAt: "2026-10-21T16:20:00Z", actualEndAt: "2026-10-21T15:40:00Z", completed: true };
    async function invoke(action: Action, f: Fixture, body?: unknown, overrides: Partial<Params> = {}) {
      const params = { id: f.dprId, setupId: f.setupId, ...overrides };
      const method = action === "patchSetup" ? "PATCH" : "POST";
      const handler = routes[action][method];
      assert.equal(typeof handler, "function", `${method} ${routeFiles[action]} must exist for this scenario`);
      const suffix = action === "create" ? "" : action === "patchSetup" ? `/${params.id}/setups/${params.setupId}` : `/${params.id}/${action === "addSetup" ? "setups" : action}`;
      const response = await asTenant(tenantA.id, () => (handler as Handler)(new Request(`http://localhost/api/shoot/dprs${suffix}`, {
        method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      }), { params: Promise.resolve(params) }));
      for (const callback of pending.splice(0)) await asTenant(tenantA.id, callback);
      return response;
    }
    // A disconnect/connect pair is not enough on the pglite socket: the server
    // drops its side asynchronously after a database error, and a connect
    // that lands first is dropped with it. Reconnect until a probe query
    // answers, so the request that follows runs on a live connection.
    async function freshConnection() {
      for (let attempt = 1; ; attempt++) {
        // The connect itself can be refused while the socket is settling
        // ("Can't reach database server"), so it is inside the retry too.
        try { await prisma.$disconnect(); await prisma.$connect(); await prisma.$queryRaw`SELECT 1`; return; } catch (error) {
          if (attempt >= 20) throw error;
          await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
        }
      }
    }
    async function refused(action: Action, f: Fixture, status: number, body?: unknown, errorPattern?: RegExp, params: Partial<Params> = {}, reconnectReadback = false) {
      const before = await snapshot(); const effectsBefore = structuredClone(effects);
      // The disposable socket closes its connection after a unique violation,
      // and under a loaded runner that close can still be settling when the
      // next request starts (CI unit shard 3, 2026-09-22: the create itself
      // saw "Server has closed the connection" and answered 500). So a
      // unique-violation scenario starts on a connection that has proven
      // itself, and reconnects only the readback afterwards, without
      // replaying the actual request.
      let response!: Response; let payload;
      for (let attempt = 1; ; attempt++) {
        if (reconnectReadback) await freshConnection();
        response = await invoke(action, f, body, params); payload = await response.json();
        if (!reconnectReadback) break;
        await freshConnection();
        // Even on a proven-live connection the socket can drop while it is
        // delivering the violation, and the route then reports the drop, not
        // the refusal. That, and only that, is retried: a wrong status, a
        // wrong message or a changed row still fails below.
        const dropped = response.status === 500 && errors.at(-1)?.includes("Server has closed the connection");
        if (!dropped || attempt >= 5) break;
        errors.pop();
      }
      const after = await snapshot();
      assert.equal(response.status, status, JSON.stringify({ payload, rowsUnchanged: before === after, effectsBefore, effects, errors }));
      assert.equal(typeof payload.error, "string");
      if (errorPattern) assert.match(payload.error, errorPattern);
      assert.equal(after, before, "refusal must preserve rows, timestamps, meals, ledger entries and activities in both tenants");
      assert.deepEqual(effects, effectsBefore, "refusal must not read/recompute meals, schedule deferred work, or materialize costs");
    }
    async function created(f: Fixture, attach = true) {
      const body = creation(f); if (!attach) delete (body as Partial<typeof body>).callSheetId;
      const sheetBefore = await prismaUnsafe.callSheet.findUniqueOrThrow({ where: { id: f.callSheetId } });
      const count = await prismaUnsafe.activity.count(); const effectsBefore = structuredClone(effects);
      const response = await invoke("create", f, body); const payload = await response.json();
      assert.equal(response.status, 201, JSON.stringify({ payload, errors }));
      const saved = await prismaUnsafe.dailyProductionReport.findUniqueOrThrow({ where: { id: payload.id } });
      assert.equal(saved.projectId, f.projectId); assert.equal(saved.tenantId, tenantA.id);
      assert.equal(saved.callSheetId, attach ? f.callSheetId : null);
      assert.equal(saved.shootDate.toISOString(), "2026-11-05T12:00:00.000Z", "do not impose a new call-sheet date binding");
      assert.equal(saved.status, "draft"); assert.equal(saved.startedAt, null); assert.equal(saved.wrappedAt, null);
      assert.equal(saved.morningNotes, body.morningNotes);
      assert.equal(payload.project.id, f.projectId); assert.equal(typeof payload.project.title, "string");
      assert.deepEqual(await prismaUnsafe.callSheet.findUniqueOrThrow({ where: { id: f.callSheetId } }), sheetBefore);
      assert.equal(await prismaUnsafe.activity.count(), count + 1); assert.deepEqual(effects, effectsBefore);
    }
    async function existingWrite(action: "start" | "wrap" | "addSetup", f: Fixture) {
      const before = await prismaUnsafe.dailyProductionReport.findUniqueOrThrow({ where: { id: f.dprId } });
      const setupsBefore = await prismaUnsafe.dPRSetup.findMany({ where: { dprId: f.dprId }, orderBy: { id: "asc" } });
      const count = await prismaUnsafe.activity.count(); const effectsBefore = structuredClone(effects);
      const response = await invoke(action, f, action === "addSetup" ? addition : undefined); const payload = await response.json();
      assert.equal(response.status, action === "addSetup" ? 201 : 200, JSON.stringify({ payload, errors }));
      const saved = await prismaUnsafe.dailyProductionReport.findUniqueOrThrow({ where: { id: f.dprId } });
      if (action === "addSetup") {
        assert.deepEqual(saved, before, "adding a setup does not start or wrap the report");
        const added = await prismaUnsafe.dPRSetup.findUniqueOrThrow({ where: { id: payload.id } });
        assert.equal(added.dprId, f.dprId); assert.equal(added.tenantId, tenantA.id); assert.equal(added.label, addition.label);
        assert.equal(added.plannedAt?.toISOString(), "2026-10-20T16:00:00.000Z");
        assert.equal(added.actualStartAt, null); assert.equal(added.actualEndAt, null); assert.equal(added.completed, false);
        assert.deepEqual(await prismaUnsafe.dPRSetup.findMany({ where: { id: { in: setupsBefore.map((s) => s.id) } }, orderBy: { id: "asc" } }), setupsBefore);
      } else {
        assert.equal(saved.status, action === "start" ? "in_progress" : "wrapped");
        assert.ok(action === "start" ? saved.startedAt : saved.wrappedAt);
        const normalize = (dpr: typeof saved) => ({ ...dpr, status: "draft", startedAt: null, wrappedAt: null, wrappedByUserId: null, updatedAt: null });
        assert.deepEqual(normalize(saved), normalize(before));
        assert.deepEqual(await prismaUnsafe.dPRSetup.findMany({ where: { dprId: f.dprId }, orderBy: { id: "asc" } }), setupsBefore);
        if (action === "start") { assert.equal(saved.wrappedAt, null); assert.equal(saved.wrappedByUserId, before.wrappedByUserId); }
        else {
          assert.deepEqual(saved.startedAt, before.startedAt); assert.equal(saved.wrappedByUserId, "synthetic-owner");
          const meals = await prismaUnsafe.mealEvent.findMany({ where: { dprId: f.dprId }, orderBy: { calledAt: "asc" } });
          const expected = penalty.computeMealPenalty({ callAt: new Date("2026-10-20T07:00:00Z"), firstMealCalledAt: meals[0].calledAt, secondMealCalledAt: meals[1].calledAt });
          assert.deepEqual(meals.map((m) => m.penaltyUnits), [expected.firstMealUnits, expected.secondMealUnits]);
          assert.equal(payload.mealPenaltyRollup.totalPenaltyUnits, expected.totalUnits);
          const ledger = await prismaUnsafe.actualizationEntry.findMany({ where: { projectId: f.projectId } });
          assert.equal(ledger.length, 1); assert.equal(ledger[0].actualCents, 120050);
          assert.equal(effects.mealReads, effectsBefore.mealReads + 1); assert.equal(effects.mealComputations, effectsBefore.mealComputations + 1);
          assert.equal(effects.scheduled, effectsBefore.scheduled + 1); assert.deepEqual(effects.materializations.slice(effectsBefore.materializations.length), [f.dprId]);
        }
      }
      assert.equal(await prismaUnsafe.activity.count(), count + 1);
      if (action !== "wrap") assert.deepEqual(effects, effectsBefore);
    }
    async function patched(f: Fixture, body: Record<string, unknown>, expected: Record<string, unknown>) {
      const before = await prismaUnsafe.dPRSetup.findUniqueOrThrow({ where: { id: f.setupId } });
      const dprsBefore = await prismaUnsafe.dailyProductionReport.findMany({ orderBy: { id: "asc" } });
      const otherSetups = await prismaUnsafe.dPRSetup.findMany({ where: { id: { not: f.setupId } }, orderBy: { id: "asc" } });
      const effectsBefore = structuredClone(effects);
      const response = await invoke("patchSetup", f, body); const payload = await response.json();
      assert.equal(response.status, 200, JSON.stringify({ payload, errors }));
      const saved = await prismaUnsafe.dPRSetup.findUniqueOrThrow({ where: { id: f.setupId } });
      assert.deepEqual(saved, { ...before, ...expected }, "only explicitly supplied allowed fields may change");
      assert.equal(payload.id, f.setupId); assert.equal(payload.dprId, f.dprId); assert.equal(payload.completed, saved.completed);
      assert.equal(payload.label, saved.label);
      for (const key of ["plannedAt", "actualStartAt", "actualEndAt"] as const) assert.equal(payload[key], saved[key]?.toISOString() ?? null);
      assert.deepEqual(await prismaUnsafe.dailyProductionReport.findMany({ orderBy: { id: "asc" } }), dprsBefore, "setup edits cannot change report lifecycle, timestamps, counts or notes");
      assert.deepEqual(await prismaUnsafe.dPRSetup.findMany({ where: { id: { not: f.setupId } }, orderBy: { id: "asc" } }), otherSetups);
      assert.deepEqual(effects, effectsBefore);
    }

    for (const projectState of ["open", "wrap"] as const) {
      await t.test(`create on ${projectState} project preserves draft and caller-supplied date`, async () => created(await fixture({ projectState, withReport: false })));
    }
    await t.test("create without a call sheet remains supported", async () => created(await fixture({ withReport: false }), false));
    await t.test("closed project refuses report creation before any write", async () => {
      const f = await fixture({ projectState: "closed", withReport: false });
      await refused("create", f, 409, creation(f), /^Project is closed\. Reopen it to .+\.$/);
    });
    for (const reference of ["missing-project", "foreign-project", "missing-call-sheet", "foreign-call-sheet", "other-project-call-sheet"] as const) {
      await t.test(`create refuses ${reference} without consuming a report/date binding`, async () => {
        const own = await fixture({ withReport: false }); const body = creation(own);
        if (reference === "missing-project") body.projectId = "missing-project";
        if (reference === "foreign-project") body.projectId = (await fixture({ tenantId: tenantB.id, withReport: false })).projectId;
        if (reference === "missing-call-sheet") body.callSheetId = "missing-call-sheet";
        if (reference === "foreign-call-sheet") body.callSheetId = (await fixture({ tenantId: tenantB.id, withReport: false })).callSheetId;
        if (reference === "other-project-call-sheet") body.callSheetId = (await fixture({ withReport: false })).callSheetId;
        await refused("create", own, reference === "other-project-call-sheet" ? 409 : 404, body, reference === "other-project-call-sheet" ? /project/i : undefined);
      });
    }
    for (const collision of ["date", "call-sheet"] as const) {
      await t.test(`create preserves the existing ${collision} unique refusal`, async () => {
        const f = await fixture();
        await refused("create", f, 409, collision === "date" ? { projectId: f.projectId, shootDate: "2026-10-20" } : creation(f),
          collision === "date" ? /project and shoot date already exists/ : /call sheet already has a DPR/, {}, true);
      });
    }
    for (const action of ["start", "wrap", "addSetup"] as const) {
      const status: ReportStatus = action === "wrap" ? "in_progress" : "draft";
      for (const projectState of ["open", "wrap"] as const) {
        await t.test(`${action} on ${projectState} project preserves existing behavior`, async () => existingWrite(action, await fixture({ projectState, status })));
      }
      await t.test(`closed project refuses ${action} before rows, meals, activities or deferred work`, async () => {
        const f = await fixture({ projectState: "closed", status });
        await refused(action, f, 409, action === "addSetup" ? addition : undefined, /^Project is closed\. Reopen it to .+\.$/);
      });
      for (const target of ["missing", "foreign"] as const) {
        await t.test(`${action} on ${target} DPR returns 404 without exposing status or closure`, async () => {
          const f = await fixture(target === "foreign" ? { tenantId: tenantB.id, projectState: "closed", status } : { status });
          await refused(action, f, 404, action === "addSetup" ? addition : undefined, undefined, target === "missing" ? { id: "missing-dpr" } : {});
        });
      }
    }
    for (const status of ["in_progress", "wrapped"] as const) {
      await t.test(`start preserves ${status} status refusal`, async () => refused("start", await fixture({ status }), 409, undefined, /Cannot start DPR/));
    }
    for (const status of ["draft", "wrapped"] as const) {
      await t.test(`wrap preserves ${status} status refusal without meal/materializer work`, async () => refused("wrap", await fixture({ status }), 409, undefined, /Cannot wrap DPR/));
    }
    await t.test("setup creation remains allowed while in progress", async () => existingWrite("addSetup", await fixture({ status: "in_progress" })));
    await t.test("setup creation preserves the wrapped refusal", async () => refused("addSetup", await fixture({ status: "wrapped" }), 409, addition, /Cannot modify a wrapped DPR/));

    for (const condition of [{ projectState: "open", status: "draft" }, { projectState: "open", status: "in_progress" }, { projectState: "wrap", status: "draft" }] as const) {
      await t.test(`PATCH ${condition.projectState}/${condition.status} persists entered setup fields without a new chronology rule`, async () => {
        const f = await fixture(condition);
        await patched(f, fullPatch, { ...fullPatch, plannedAt: new Date(fullPatch.plannedAt), actualStartAt: new Date(fullPatch.actualStartAt), actualEndAt: new Date(fullPatch.actualEndAt) });
      });
    }
    await t.test("PATCH explicit null clears all three times and a later completion toggle invents none", async () => {
      const f = await fixture();
      await patched(f, { plannedAt: null, actualStartAt: null, actualEndAt: null }, { plannedAt: null, actualStartAt: null, actualEndAt: null });
      await patched(f, { completed: true }, { completed: true });
      await patched(f, { completed: false }, { completed: false });
    });
    await t.test("PATCH an omitted field preserves its exact stored value", async () => patched(await fixture(), { label: "Only the label changes" }, { label: "Only the label changes" }));
    await t.test("PATCH refuses closed project before setup/activity changes", async () => refused("patchSetup", await fixture({ projectState: "closed" }), 409, fullPatch, /^Project is closed\. Reopen it to .+\.$/));
    await t.test("PATCH refuses a wrapped report before setup/activity changes", async () => refused("patchSetup", await fixture({ status: "wrapped" }), 409, fullPatch, /Cannot modify a wrapped DPR/));
    const invalid = [
      { label: "" }, { label: 7 }, { completed: "true" },
      { plannedAt: "invalid-date" }, { actualStartAt: "invalid-date" }, { actualEndAt: "invalid-date" },
    ];
    for (const body of invalid) {
      await t.test(`PATCH rejects invalid ${JSON.stringify(body)} without a write`, async () => refused("patchSetup", await fixture(), 400, body));
    }
    for (const target of ["missing-parent", "foreign-parent", "missing-child", "foreign-child", "other-dpr-same-project", "other-project-child"] as const) {
      await t.test(`PATCH binds its exact URL parent and hides ${target}`, async () => {
        const own = await fixture(); const params: Partial<Params> = {};
        if (target === "missing-parent") params.id = "missing-dpr";
        if (target === "missing-child") params.setupId = "missing-setup";
        if (target === "foreign-parent") params.id = (await fixture({ tenantId: tenantB.id, projectState: "closed" })).dprId;
        if (target === "foreign-child") params.setupId = (await fixture({ tenantId: tenantB.id })).setupId;
        if (target === "other-project-child") params.setupId = (await fixture()).setupId;
        if (target === "other-dpr-same-project") {
          await asTenant(tenantA.id, async () => {
            const otherDpr = await prisma.dailyProductionReport.create({ data: { tenantId: tenantA.id, projectId: own.projectId, shootDate: new Date("2026-10-21T12:00:00Z") } });
            const other = await prisma.dPRSetup.create({ data: { tenantId: tenantA.id, dprId: otherDpr.id, label: "Different DPR setup" } });
            params.setupId = other.id;
          });
        }
        await refused("patchSetup", own, 404, fullPatch, undefined, params);
      });
    }
    await t.test("PATCH cannot reparent or modify protected setup/report fields", async () => {
      const f = await fixture(); const other = await fixture();
      const before = await snapshot();
      const row = await prismaUnsafe.dPRSetup.findUniqueOrThrow({ where: { id: f.setupId } });
      const dpr = await prismaUnsafe.dailyProductionReport.findUniqueOrThrow({ where: { id: f.dprId } });
      const effectsBefore = structuredClone(effects);
      const response = await invoke("patchSetup", f, {
        label: "Allowed label", tenantId: tenantB.id, dprId: other.dprId, id: other.setupId,
        notes: "Do not replace notes", sortOrder: 99, shotIds: ["do-not-replace"],
        status: "wrapped", startedAt: "2026-10-20T18:00:00Z", wrappedAt: "2026-10-20T19:00:00Z",
      });
      assert.ok(response.status === 200 || response.status === 400, "extra fields must be stripped or explicitly rejected");
      if (response.status === 400) assert.equal(await snapshot(), before);
      else assert.deepEqual(await prismaUnsafe.dPRSetup.findUniqueOrThrow({ where: { id: f.setupId } }), { ...row, label: "Allowed label" });
      assert.deepEqual(await prismaUnsafe.dailyProductionReport.findUniqueOrThrow({ where: { id: f.dprId } }), dpr);
      assert.deepEqual(effects, effectsBefore);
    });
    assert.deepEqual(errors, [], "successful and intentionally refused requests must not produce server errors");
  } finally {
    await disconnect?.(); await db.stop();
    for (const key of Object.keys(previousEnv) as Array<keyof typeof previousEnv>) {
      if (previousEnv[key] === undefined) delete process.env[key]; else process.env[key] = previousEnv[key];
    }
  }
});

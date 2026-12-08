import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { requireTenant, withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";
import { startDatabase } from "./helpers/ephemeral-db";

type Action = "hotCost" | "issue" | "weather" | "meal" | "move" | "notes";
type ProjectState = "open" | "wrap" | "closed";
type ReportStatus = "draft" | "in_progress" | "wrapped";
type Fixture = { tenantId: string; projectId: string; dprId: string };
type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;
const routeFiles: Record<Action, string> = {
  hotCost: "app/api/shoot/hot-costs/route.ts",
  issue: "app/api/shoot/set-issues/route.ts",
  weather: "app/api/shoot/weather-events/route.ts",
  meal: "app/api/shoot/dprs/[id]/meal-events/route.ts",
  move: "app/api/shoot/dprs/[id]/company-moves/route.ts",
  notes: "app/api/shoot/dprs/[id]/route.ts",
};
const actions = Object.keys(routeFiles) as Action[];
const projectActions: Action[] = ["hotCost", "issue", "weather"];
const sourceRoot = process.env.PE_DPR_CAPTURE_TEST_SOURCE_ROOT ?? process.cwd();

test("DPR capture binds project/report references and refuses closed writes without side effects", async (t) => {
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
    const errors: string[] = [];
    const attemptedWrites: string[] = [];
    const mutations = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn", "upsert", "delete", "deleteMany"]);

    // Observe the real delegates before they execute. Transaction callbacks
    // receive the same observer, so rolled-back ledger/hold attempts count too.
    function observe<T extends object>(client: T): T {
      return new Proxy(client, {
        get(target, key) {
          const value: unknown = Reflect.get(target, key);
          if (typeof value === "function") {
            return (...args: unknown[]) => {
              if (key === "$executeRaw" || key === "$executeRawUnsafe") attemptedWrites.push(String(key));
              if (key === "$transaction" && typeof args[0] === "function") {
                const callback = args[0];
                return Reflect.apply(value, target, [(tx: object) => callback(observe(tx)), ...args.slice(1)]);
              }
              return Reflect.apply(value, target, args);
            };
          }
          if (!value || typeof value !== "object" || typeof key !== "string" || key.startsWith("$")) return value;
          return new Proxy(value, {
            get(delegate, operation) {
              const fn: unknown = Reflect.get(delegate, operation);
              if (typeof fn !== "function") return fn;
              return (...args: unknown[]) => {
                if (mutations.has(String(operation))) attemptedWrites.push(`${key}.${String(operation)}`);
                return Reflect.apply(fn, delegate, args);
              };
            },
          });
        },
      });
    }
    const observedPrisma = observe(prisma);
    const modules = new Map<string, Record<string, unknown>>();
    const observedModules: Record<string, string> = {
      "@/lib/activity": "lib/activity.ts",
      "@/lib/commitment-ledger": "lib/commitment-ledger.ts",
      "@/lib/dpr-lock": "lib/dpr-lock.ts",
      "@/lib/wrap-access": "lib/wrap-access.ts",
    };
    function load(relative: string, route = false): Record<string, unknown> {
      const file = path.join(route ? sourceRoot : process.cwd(), relative);
      const cached = modules.get(file);
      if (cached) return cached;
      const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
        fileName: file,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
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
        if (id === "@/lib/logger" || id === "./logger") return {
          logError: (context: unknown, error: unknown) => errors.push(`${JSON.stringify(context)}: ${String(error)}`),
        };
        if (observedModules[id]) return load(observedModules[id]);
        return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id.startsWith(".") ? path.resolve(path.dirname(file), id) : id);
      }, exports);
      return exports;
    }
    // Actual handlers, withTenantRoute, scoped Prisma, ownership/closure/lock
    // helpers, amount/date conversion, ledger, holds and activity all run.
    // Identity and external error logging are the only substituted boundaries.
    const routes = Object.fromEntries(Object.entries(routeFiles).map(([action, file]) => [action, load(file, true)])) as Record<Action, Record<string, unknown>>;
    const tenantA = await prisma.tenant.create({ data: { slug: "dpr-capture-a", name: "DPR Capture A" } });
    const tenantB = await prisma.tenant.create({ data: { slug: "dpr-capture-b", name: "DPR Capture B" } });
    const asTenant = <T>(tenantId: string, fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true }, fn);
    let sequence = 0;

    async function fixture(options: { tenantId?: string; projectState?: ProjectState; status?: ReportStatus } = {}): Promise<Fixture> {
      const tenantId = options.tenantId ?? tenantA.id;
      return asTenant(tenantId, async () => {
        const n = ++sequence;
        const client = await prisma.client.create({ data: { tenantId, name: `Synthetic capture client ${n}` } });
        const project = await prisma.project.create({ data: {
          tenantId, clientId: client.id, name: `Synthetic capture project ${n}`,
          status: options.projectState === "wrap" ? "wrap" : "ACTIVE",
          deletedAt: options.projectState === "closed" ? new Date("2026-09-01T00:00:00Z") : null,
        } });
        const status = options.status ?? "draft";
        const dpr = await prisma.dailyProductionReport.create({ data: {
          tenantId, projectId: project.id, shootDate: new Date("2026-10-20T12:00:00Z"), status,
          startedAt: status === "draft" ? null : new Date("2026-10-20T12:00:03.456Z"),
          wrappedAt: status === "wrapped" ? new Date("2026-10-21T01:00:06.789Z") : null,
          morningNotes: "Preserved morning", lunchCheckNotes: "Preserved lunch", wrapNotes: "Preserved wrap",
          setupsPlanned: 4, setupsCompleted: 1, pagesPlanned: 3, pagesCompleted: 1,
        } });
        return { tenantId, projectId: project.id, dprId: dpr.id };
      });
    }
    async function location(f: Fixture, linked = true) {
      return asTenant(f.tenantId, async () => {
        const row = await prisma.location.create({ data: { tenantId: f.tenantId, name: `Synthetic location ${++sequence}` } });
        if (linked) await prisma.projectLocation.create({ data: { tenantId: f.tenantId, projectId: f.projectId, locationId: row.id } });
        return row.id;
      });
    }
    const foreign = await fixture({ tenantId: tenantB.id, projectState: "closed", status: "wrapped" });
    const foreignLocation = await location(foreign);

    async function readState() {
      const orderBy = { id: "asc" as const };
      const [projects, reports, meals, moves, costs, issues, weather, ledger, holds, activities, locations, links, actualizations] = await Promise.all([
        prismaUnsafe.project.findMany({ orderBy }), prismaUnsafe.dailyProductionReport.findMany({ orderBy }),
        prismaUnsafe.mealEvent.findMany({ orderBy }), prismaUnsafe.companyMove.findMany({ orderBy }),
        prismaUnsafe.hotCostEntry.findMany({ orderBy }), prismaUnsafe.setIssue.findMany({ orderBy }),
        prismaUnsafe.weatherEvent.findMany({ orderBy }), prismaUnsafe.commitmentLedgerEntry.findMany({ orderBy }),
        prismaUnsafe.approvalHold.findMany({ orderBy }), prismaUnsafe.activity.findMany({ orderBy }),
        prismaUnsafe.location.findMany({ orderBy }), prismaUnsafe.projectLocation.findMany({ orderBy }),
        prismaUnsafe.actualizationEntry.findMany({ orderBy }),
      ]);
      return { projects, reports, meals, moves, costs, issues, weather, ledger, holds, activities, locations, links, actualizations };
    }
    type State = Awaited<ReturnType<typeof readState>>;
    const tableFor: Record<Action, keyof State> = { hotCost: "costs", issue: "issues", weather: "weather", meal: "meals", move: "moves", notes: "reports" };
    const modelFor: Record<Action, string> = { hotCost: "hotCostEntry", issue: "setIssue", weather: "weatherEvent", meal: "mealEvent", move: "companyMove", notes: "dailyProductionReport" };
    async function bodyFor(action: Action, f: Fixture): Promise<Record<string, unknown>> {
      if (action === "hotCost") return { projectId: f.projectId, dprId: f.dprId, category: "extra_gear", label: "Additional camera support", amount: 1234.56, department: "Camera", notes: "Entered expense" };
      if (action === "issue") return { projectId: f.projectId, dprId: f.dprId, severity: "safety_critical", title: "Synthetic wet-floor issue", description: "Entered mitigation", occurredAt: "2026-10-20T15:00:03.456Z" };
      if (action === "weather") return { projectId: f.projectId, dprId: f.dprId, condition: "Heavy rain", impact: "Exterior scene delayed", callChanged: true, notes: "Entered weather note", occurredAt: "2026-10-20T15:10:07.890Z" };
      if (action === "meal") return { calledAt: "2026-10-20T18:30:01.234Z", restartedAt: "2026-10-20T19:00:05.678Z", notes: "Entered meal note" };
      if (action === "move") return {
        fromLocationId: await location(f), toLocationId: await location(f),
        finishedAt: "2026-10-20T16:45:01.234Z", arrivedAt: "2026-10-20T16:30:05.678Z", restartedAt: "2026-10-20T17:00:09.012Z", notes: "Entered move note",
      };
      return { morningNotes: "Corrected morning", lunchCheckNotes: null };
    }
    async function invoke(action: Action, f: Fixture, body: Record<string, unknown>, dprId = f.dprId) {
      const method = action === "notes" ? "PATCH" : "POST";
      const handler = routes[action][method];
      assert.equal(typeof handler, "function", `${method} ${routeFiles[action]} must exist`);
      const suffix = action === "hotCost" ? "hot-costs" : action === "issue" ? "set-issues" : action === "weather" ? "weather-events" : `dprs/${dprId}${action === "meal" ? "/meal-events" : action === "move" ? "/company-moves" : ""}`;
      attemptedWrites.length = 0;
      const response = await asTenant(tenantA.id, () => (handler as Handler)(new Request(`http://localhost/api/shoot/${suffix}`, {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      }), { params: Promise.resolve({ id: dprId }) }));
      return { response, payload: await response.json() as Record<string, unknown>, attempts: [...attemptedWrites] };
    }
    async function refused(action: Action, f: Fixture, body: Record<string, unknown>, status: number, pattern?: RegExp, dprId = f.dprId) {
      const before = await readState();
      const result = await invoke(action, f, body, dprId);
      const after = await readState();
      const diagnostic = JSON.stringify({ status: result.response.status, payload: result.payload, attempts: result.attempts, persistedUnchanged: JSON.stringify(before) === JSON.stringify(after), errors });
      assert.deepEqual(result.attempts, [], `refusals must not attempt any model, ledger, hold or activity write: ${diagnostic}`);
      assert.deepEqual(after, before, "refusals must preserve both tenants' rows, timestamps, ledger, holds and activities");
      assert.equal(result.response.status, status, diagnostic);
      assert.equal(typeof result.payload.error, "string");
      if (pattern) assert.match(String(result.payload.error), pattern);
    }
    async function accepted(action: Action, f: Fixture, body: Record<string, unknown>) {
      const before = await readState();
      const { response, payload, attempts } = await invoke(action, f, body);
      assert.equal(response.status, action === "notes" ? 200 : 201, JSON.stringify({ payload, attempts, errors }));
      assert.equal(typeof payload.id, "string");
      const id = String(payload.id);
      const after = await readState();
      const changed: Partial<Record<keyof State, string[]>> = { [tableFor[action]]: [id] };
      assert.ok(attempts.some((operation) => operation.startsWith(`${modelFor[action]}.`)), "observer must see the real accepted capture write");
      assert.ok(attempts.includes("activity.create"), "observer must include the real activity helper");
      assert.equal(after.activities.length, before.activities.length + 1);
      const activity = after.activities.find((row) => !before.activities.some((old) => old.id === row.id));
      assert.ok(activity);
      assert.equal(activity.tenantId, tenantA.id); assert.equal(activity.projectId, f.projectId);
      changed.activities = [activity.id];

      if (action === "hotCost") {
        const saved = after.costs.find((row) => row.id === id); assert.ok(saved);
        assert.equal(saved.tenantId, tenantA.id); assert.equal(saved.projectId, f.projectId); assert.equal(saved.dprId, body.dprId ?? null);
        assert.equal(saved.label, body.label); assert.equal(saved.department, body.department); assert.equal(saved.notes, body.notes);
        assert.equal(saved.category, body.category); assert.equal(saved.amountCents, 123456); assert.equal(saved.currency, "USD");
        assert.equal(saved.approved, false); assert.equal(saved.approvedAt, null); assert.equal(saved.approvedByUserId, null);
        assert.equal(payload.amount, 1234.56); assert.equal(payload.amountCents, undefined);
        const entry = after.ledger.find((row) => row.id === saved.ledgerEntryId); assert.ok(entry);
        assert.equal(entry.tenantId, tenantA.id); assert.equal(entry.projectId, f.projectId); assert.equal(entry.sourceId, saved.id);
        assert.equal(entry.hotCostEntryId, saved.id); assert.equal(entry.sourceType, "hot_cost"); assert.equal(entry.lifecycleStage, "committed");
        assert.equal(entry.amountCents, 123456); assert.equal(entry.currency, "USD"); assert.deepEqual(entry.occurredAt, saved.occurredAt);
        assert.ok(attempts.some((operation) => operation.startsWith("commitmentLedgerEntry.")), "observer must see transaction ledger writes");
        changed.ledger = [entry.id];
      } else if (action === "issue") {
        const saved = after.issues.find((row) => row.id === id); assert.ok(saved);
        assert.equal(saved.tenantId, tenantA.id); assert.equal(saved.projectId, f.projectId); assert.equal(saved.dprId, body.dprId ?? null);
        assert.equal(saved.severity, body.severity); assert.equal(saved.title, body.title); assert.equal(saved.description, body.description);
        assert.equal(saved.occurredAt.toISOString(), body.occurredAt); assert.equal(saved.resolvedAt, null); assert.equal(saved.resolvedByUserId, null);
        if (body.severity === "safety_critical") {
          const hold = after.holds.find((row) => row.id === saved.approvalHoldId); assert.ok(hold);
          assert.equal(hold.tenantId, tenantA.id); assert.equal(hold.projectId, f.projectId); assert.equal(hold.reason, body.title); assert.equal(hold.resolvedAt, null);
          assert.ok(attempts.some((operation) => operation.startsWith("approvalHold.")), "observer must see transaction safety-hold writes");
          changed.holds = [hold.id];
        } else assert.equal(saved.approvalHoldId, null);
      } else if (action === "weather") {
        const saved = after.weather.find((row) => row.id === id); assert.ok(saved);
        assert.equal(saved.tenantId, tenantA.id); assert.equal(saved.projectId, f.projectId); assert.equal(saved.dprId, body.dprId ?? null);
        assert.equal(saved.condition, body.condition); assert.equal(saved.impact, body.impact); assert.equal(saved.notes, body.notes);
        assert.equal(saved.callChanged, body.callChanged); assert.equal(saved.occurredAt.toISOString(), body.occurredAt);
      } else if (action === "meal") {
        const saved = after.meals.find((row) => row.id === id); assert.ok(saved);
        assert.equal(saved.tenantId, tenantA.id); assert.equal(saved.dprId, f.dprId); assert.equal(saved.notes, body.notes);
        assert.equal(saved.calledAt.toISOString(), body.calledAt); assert.equal(saved.restartedAt?.toISOString() ?? null, body.restartedAt ?? null);
        assert.equal(saved.penaltyUnits, 0, "meal capture must not infer a penalty or run wrap actualization");
      } else if (action === "move") {
        const saved = after.moves.find((row) => row.id === id); assert.ok(saved);
        assert.equal(saved.tenantId, tenantA.id); assert.equal(saved.dprId, f.dprId); assert.equal(saved.notes, body.notes ?? null);
        assert.equal(saved.fromLocationId, body.fromLocationId ?? null); assert.equal(saved.toLocationId, body.toLocationId ?? null);
        for (const field of ["finishedAt", "arrivedAt", "restartedAt"] as const) assert.equal(saved[field]?.toISOString() ?? null, body[field] ?? null);
      } else {
        const saved = after.reports.find((row) => row.id === id); const original = before.reports.find((row) => row.id === f.dprId);
        assert.ok(saved); assert.ok(original); assert.equal(id, f.dprId);
        assert.deepEqual(saved, { ...original, ...body, updatedAt: saved.updatedAt }, "notes preserve omitted values and all report lifecycle fields");
        assert.equal(payload.morningNotes, body.morningNotes); assert.equal(payload.lunchCheckNotes, null); assert.equal(payload.wrapNotes, original.wrapNotes);
      }
      for (const table of Object.keys(before) as Array<keyof State>) {
        const ids = new Set(changed[table] ?? []);
        assert.deepEqual(after[table].filter((row) => !ids.has(row.id)), before[table].filter((row) => !ids.has(row.id)), `${action} must not alter unrelated ${table} rows`);
      }
    }

    for (const action of actions) {
      for (const control of [
        { projectState: "open", status: "draft" },
        { projectState: "open", status: "in_progress" },
        { projectState: "wrap", status: "draft" },
      ] as const) {
        await t.test(`${action}: ${control.projectState}/${control.status} preserves accepted capture and its real side effects`, async () => {
          const f = await fixture(control); await accepted(action, f, await bodyFor(action, f));
        });
      }
      await t.test(`${action}: closed project refuses before any attempted or persisted write`, async () => {
        const f = await fixture({ projectState: "closed" });
        await refused(action, f, await bodyFor(action, f), 409, /^Project is closed\. Reopen it to .+\.$/);
      });
      await t.test(`${action}: wrapped report keeps its existing zero-write refusal`, async () => {
        const f = await fixture({ status: "wrapped" }); await refused(action, f, await bodyFor(action, f), 409, /wrapped DPR/i);
      });
      for (const reference of ["missing", "foreign"] as const) {
        await t.test(`${action}: ${reference} report remains 404 without writes`, async () => {
          const f = await fixture(); const body = await bodyFor(action, f); const dprId = reference === "missing" ? "missing-capture-dpr" : foreign.dprId;
          if (projectActions.includes(action)) body.dprId = dprId;
          await refused(action, f, body, 404, undefined, dprId);
        });
      }
    }
    for (const action of projectActions) {
      await t.test(`${action}: omitted report still permits project-only capture`, async () => {
        const f = await fixture(); const body = await bodyFor(action, f); delete body.dprId;
        if (action === "issue") body.severity = "info";
        await accepted(action, f, body);
      });
      await t.test(`${action}: an omitted report cannot bypass a closed project`, async () => {
        const f = await fixture({ projectState: "closed" }); const body = await bodyFor(action, f); delete body.dprId;
        await refused(action, f, body, 409, /^Project is closed\. Reopen it to .+\.$/);
      });
      await t.test(`${action}: a visible report from another project is an actionable 409 with no writes`, async () => {
        const f = await fixture(); const other = await fixture(); const body = await bodyFor(action, f); body.dprId = other.dprId;
        await refused(action, f, body, 409, /(?:report|DPR).*(?:this|selected|same|different|another) project/i);
      });
      for (const reference of ["missing", "foreign"] as const) {
        await t.test(`${action}: ${reference} project remains 404 before capture or side effects`, async () => {
          const f = await fixture(); const body = await bodyFor(action, f); body.projectId = reference === "missing" ? "missing-capture-project" : foreign.projectId;
          await refused(action, f, body, 404);
        });
      }
    }
    await t.test("move: omitted locations and times remain optional", async () => {
      const f = await fixture(); await accepted("move", f, { notes: "No locations or times entered" });
    });
    await t.test("move: explicit null locations remain optional without inferred times", async () => {
      const f = await fixture(); await accepted("move", f, { fromLocationId: null, toLocationId: null });
    });
    await t.test("move: the same linked location may occupy both existing fields", async () => {
      const f = await fixture(); const body = await bodyFor("move", f); body.toLocationId = body.fromLocationId;
      await accepted("move", f, body);
    });
    for (const field of ["fromLocationId", "toLocationId"] as const) {
      for (const reference of ["missing", "foreign", "owned-unlinked"] as const) {
        await t.test(`move: ${reference} ${field} validates ownership before project linkage`, async () => {
          const f = await fixture(); const body = await bodyFor("move", f);
          body[field] = reference === "missing" ? "missing-capture-location" : reference === "foreign" ? foreignLocation : await location(f, false);
          await refused("move", f, body, reference === "owned-unlinked" ? 409 : 404, reference === "owned-unlinked" ? /Locations must be linked to this project/ : undefined);
        });
      }
    }
    assert.deepEqual(errors, [], "the gate must not hide unexpected handler or side-effect failures");
  } finally {
    await disconnect?.();
    await db.stop();
    for (const key of Object.keys(previousEnv) as Array<keyof typeof previousEnv>) {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    }
  }
});

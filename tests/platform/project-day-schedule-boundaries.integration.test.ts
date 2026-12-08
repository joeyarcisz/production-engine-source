import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { requireTenant, withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";

// Frozen checker gate for project-day-schedule-recovery-2026-09-03.md.
// Only signed-in identity is injected. Actual route source, tenant wrapper,
// Prisma scoping, project/relation guards, constraints and activity writes run.
const ROOT = path.resolve(import.meta.dirname, "../..");
const collectionRoute = "app/api/production/shoot-day-schedules/route.ts";
const detailRoute = "app/api/production/shoot-day-schedules/[id]/route.ts";
const apiPath = "/api/production/shoot-day-schedules";
type Method = "POST" | "PATCH" | "DELETE";
type State = "open" | "wrap" | "closed";
type RouteHandler = (
  request: Request,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;
type Fixture = {
  projectId: string;
  dayId: string;
  scheduledDayId: string;
  sheetDayId: string;
  scheduleId: string;
  blockId: string;
  callSheetId: string;
  talentCallSheetId: string;
};
const methods: Method[] = ["POST", "PATCH", "DELETE"];
const sheetFields = ["callSheetId", "talentCallSheetId"] as const;
const relationNames = {
  scheduleDayId: /day/i,
  callSheetId: /call\s*sheet/i,
  talentCallSheetId: /talent\s*call\s*sheet/i,
};

async function startCheckerDatabase() {
  // CI already provides a local Postgres service through this variable. It is
  // an ADMIN connection only: no inherited database's tables are read/written.
  // Every fixture and migration belongs to the generated database below.
  const adminUrl = process.env.TEST_CONCURRENCY_DATABASE_URL;
  assert.ok(adminUrl, "TEST_CONCURRENCY_DATABASE_URL must name a local Postgres service; this gate does not skip");
  const parsed = new URL(adminUrl);
  assert.ok(["postgres:", "postgresql:"].includes(parsed.protocol));
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname), "the checker refuses a non-loopback database service");
  const databaseName = "pe_day_schedule_gate_" + randomBytes(12).toString("hex");
  assert.match(databaseName, /^pe_day_schedule_gate_[a-f0-9]{24}$/);
  const { Client } = await import("pg");
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  let created = false;
  let migrationClient: InstanceType<typeof Client> | undefined;
  try {
    await admin.query('CREATE DATABASE "' + databaseName + '"');
    created = true;
    const databaseUrl = new URL(adminUrl);
    databaseUrl.pathname = "/" + databaseName;
    databaseUrl.searchParams.set("connection_limit", "4");
    migrationClient = new Client({ connectionString: databaseUrl.toString() });
    await migrationClient.connect();
    const migrations = path.join(ROOT, "prisma/migrations");
    for (const entry of readdirSync(migrations, { withFileTypes: true }).filter((entry) => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      await migrationClient.query(readFileSync(path.join(migrations, entry.name, "migration.sql"), "utf8"));
    }
    await migrationClient.end();
    migrationClient = undefined;
    return {
      kind: "temporary-postgres", databaseName, url: databaseUrl.toString(),
      stop: async () => {
        // The name is generated above, never taken from either inherited URL.
        try { await admin.query('DROP DATABASE "' + databaseName + '"'); } finally { await admin.end(); }
      },
    };
  } catch (error) {
    await migrationClient?.end();
    try {
      if (created) await admin.query('DROP DATABASE "' + databaseName + '"');
    } finally { await admin.end(); }
    throw error;
  }
}

test("day schedule handlers preserve lifecycle, project relations, and recovery", async (t) => {
  assert.equal(process.env.TEST_DATABASE_URL, undefined,
    "unset TEST_DATABASE_URL; this gate must create its own disposable local database");
  const db = await startCheckerDatabase();
  assert.ok(db, "the checker requires its own disposable database; this gate must not skip");
  let disconnect = async () => {};

  try {
    assert.equal(db.kind, "temporary-postgres");
    assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(db.url).hostname));
    assert.equal(new URL(db.url).pathname, "/" + db.databaseName);
    process.env.POSTGRES_PRISMA_URL = db.url;
    process.env.POSTGRES_URL_NON_POOLING = db.url;
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const adminAuth = await import("../../lib/admin-auth");
    const { withTenantRoute } = await import("../../lib/route-tenant");
    disconnect = () => prisma.$disconnect();
    const runtimeRequire = createRequire(import.meta.url);
    const routes = new Map<string, Record<string, RouteHandler>>();

    function loadRoute(file: string): Record<string, RouteHandler> {
      const cached = routes.get(file);
      if (cached) return cached;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      const { outputText } = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
        fileName: file,
      });
      const exports: Record<string, RouteHandler> = {};
      const scopedRequire = (id: string): unknown => {
        if (id === "@/lib/route-tenant") {
          return {
            withTenantRoute: (handler: RouteHandler) => withTenantRoute(handler, async () => ({
              tenantId: requireTenant().tenantId, role: "OWNER", status: "ACTIVE",
            }) as unknown as NonNullable<ResolvedRouteContext>),
          };
        }
        if (id === "@/lib/admin-auth") {
          return {
            ...adminAuth,
            authorizeRequest: async () => { requireTenant(); return null; },
            requireAdminUser: async () => ({ tenantId: requireTenant().tenantId }),
          };
        }
        return runtimeRequire(id.startsWith("@/") ? path.join(ROOT, id.slice(2)) : id);
      };
      new Function("require", "exports", outputText)(scopedRequire, exports);
      routes.set(file, exports);
      return exports;
    }

    const tenantA = await prisma.tenant.create({ data: { slug: "day-check-a", name: "Day checker A" } });
    const tenantB = await prisma.tenant.create({ data: { slug: "day-check-b", name: "Day checker B" } });
    const asTenant = <T>(tenantId: string, fn: () => T | Promise<T>) =>
      withTenant({ tenantId, writable: true }, fn);
    const clients = new Map<string, string>();
    for (const tenant of [tenantA, tenantB]) {
      const client = await asTenant(tenant.id, () => prisma.client.create({
        data: { tenantId: tenant.id, name: "Synthetic day-schedule client" },
      }));
      clients.set(tenant.id, client.id);
    }
    let fixtureSequence = 0;

    async function fixture(tenantId = tenantA.id, state: State = "open"): Promise<Fixture> {
      const label = ++fixtureSequence;
      return asTenant(tenantId, async () => {
        const project = await prisma.project.create({
          data: {
            tenantId, clientId: clients.get(tenantId)!, name: "Synthetic schedule project " + label,
            status: state === "wrap" ? "wrap" : "ACTIVE",
            phase: state === "wrap" ? "wrap" : "pre_pro",
            deletedAt: state === "closed" ? new Date("2026-09-01T00:00:00Z") : null,
          },
        });
        const projectId = project.id;
        const days = await Promise.all([3, 4, 10].map((date) => prisma.scheduleDay.create({
          data: { tenantId, projectId, date: new Date(Date.UTC(2026, 8, date, 12)), startTime: "09:00" },
        })));
        const [day, scheduledDay, sheetDay] = days;
        const callSheet = await prisma.callSheet.create({
          data: { tenantId, projectId, scheduleDayId: sheetDay.id, shootDate: sheetDay.date, callTime: "09:00" },
        });
        const talentCallSheet = await prisma.talentCallSheet.create({
          data: { tenantId, projectId, scheduleDayId: sheetDay.id, shootDate: sheetDay.date, generalCallTime: "09:00" },
        });
        const schedule = await prisma.shootDaySchedule.create({
          data: { tenantId, projectId, scheduleDayId: scheduledDay.id, title: "Original schedule", notes: "Original notes" },
        });
        const block = await prisma.scheduleBlock.create({
          data: { tenantId, shootDayScheduleId: schedule.id, blockType: "SHOT", title: "Original block", startTime: "09:00", endTime: "09:30" },
        });
        return {
          projectId, dayId: day.id, scheduledDayId: scheduledDay.id, sheetDayId: sheetDay.id,
          scheduleId: schedule.id, blockId: block.id, callSheetId: callSheet.id,
          talentCallSheetId: talentCallSheet.id,
        };
      });
    }

    async function snapshot() {
      const orderBy = { id: "asc" as const };
      const [schedules, blocks, activities] = await Promise.all([
        prismaUnsafe.shootDaySchedule.findMany({ orderBy }),
        prismaUnsafe.scheduleBlock.findMany({ orderBy }),
        prismaUnsafe.activity.findMany({ orderBy }),
      ]);
      return {
        schedules: JSON.stringify(schedules),
        blocks: JSON.stringify(blocks),
        activities: JSON.stringify(activities),
      };
    }

    function postBody(f: Fixture, fields: Record<string, unknown> = {}): Record<string, unknown> {
      return { projectId: f.projectId, scheduleDayId: f.dayId, title: "New schedule", ...fields };
    }
    function writeBody(method: Method, f: Fixture): unknown {
      return method === "POST" ? postBody(f)
        : method === "PATCH" ? { title: "Revised schedule", notes: "Revised notes" } : undefined;
    }
    async function invoke(
      method: Method | "GET", f: Fixture, body?: unknown,
      options: { tenantId?: string; id?: string; rawBody?: string; collection?: boolean; query?: string } = {},
    ) {
      const collection = method === "POST" || options.collection;
      const id = options.id ?? f.scheduleId;
      const payload = options.rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
      const request = new Request("http://localhost" + apiPath + (collection ? "" : "/" + id) + (options.query ?? ""), {
        method,
        ...(payload === undefined ? {} : { headers: { "content-type": "application/json" }, body: payload }),
      });
      return asTenant(options.tenantId ?? tenantA.id, () =>
        loadRoute(collection ? collectionRoute : detailRoute)[method](request, { params: Promise.resolve({ id }) }));
    }

    async function refused(action: () => Promise<Response>, status: number, patterns: RegExp[] = []) {
      const before = await snapshot();
      const response = await action();
      // Always read the after state, even when the status is unexpectedly 2xx.
      const after = await snapshot();
      const body = await response.json() as { error?: unknown };
      assert.deepEqual({
        status: response.status,
        schedulesUnchanged: after.schedules === before.schedules,
        blocksUnchanged: after.blocks === before.blocks,
        activitiesUnchanged: after.activities === before.activities,
      }, {
        status, schedulesUnchanged: true, blocksUnchanged: true, activitiesUnchanged: true,
      }, "refusal must not mutate schedule, block or activity rows; response: " + JSON.stringify(body));
      assert.equal(typeof body.error, "string");
      const error = body.error as string;
      assert.ok(error.trim(), "the response must explain the refusal");
      if (status < 500) assert.doesNotMatch(error, /Internal server error|Prisma|P2002|invocation/i);
      for (const pattern of patterns) assert.match(error, pattern);
      return error;
    }

    // Acceptance 1: closure is deletedAt, not the wrap status/phase.
    for (const method of methods) {
      await t.test("closed project refuses " + method + " without side effects", async () => {
        const f = await fixture(tenantA.id, "closed");
        await refused(() => invoke(method, f, writeBody(method, f)), 409, [/Project is closed\. Reopen it to /]);
      });
    }
    for (const state of ["open", "wrap"] as const) {
      for (const method of methods) {
        await t.test(state + " project permits " + method, async () => {
          const f = await fixture(tenantA.id, state);
          const response = await invoke(method, f, writeBody(method, f));
          assert.equal(response.status, method === "POST" ? 201 : 200, await response.clone().text());
          const schedule = await prismaUnsafe.shootDaySchedule.findFirst({
            where: method === "POST" ? { scheduleDayId: f.dayId } : { id: f.scheduleId },
          });
          if (method === "DELETE") {
            assert.equal(schedule, null);
            assert.equal(await prismaUnsafe.scheduleBlock.findFirst({ where: { id: f.blockId } }), null);
          } else {
            assert.ok(schedule);
            assert.equal(schedule.title, method === "POST" ? "New schedule" : "Revised schedule");
            assert.equal(schedule.projectId, f.projectId);
            assert.equal(schedule.status, "DRAFT");
            assert.ok(await prismaUnsafe.scheduleBlock.findFirst({ where: { id: f.blockId } }));
          }
          const activities = await prismaUnsafe.activity.findMany({ where: { projectId: f.projectId } });
          assert.equal(activities.length, method === "POST" ? 1 : 0);
          if (method === "POST") assert.equal(activities[0].type, "created");
        });
      }
    }
    for (const target of ["missing", "foreign"] as const) {
      for (const method of methods) {
        await t.test(target + " target refuses " + method + " without side effects", async () => {
          const f = await fixture(target === "foreign" ? tenantB.id : tenantA.id);
          const body = method === "POST"
            ? postBody(f, target === "missing" ? { projectId: "missing-project" } : {})
            : writeBody(method, f);
          await refused(() => invoke(method, f, body, target === "missing" ? { id: "missing-schedule" } : {}), 404);
        });
      }
    }
    for (const state of ["open", "wrap", "closed"] as const) {
      await t.test(state + " schedule remains readable by its tenant", async () => {
        const f = await fixture(tenantA.id, state);
        const before = await snapshot();
        const detail = await invoke("GET", f);
        assert.equal(detail.status, 200);
        const value = await detail.json() as { id: string; blocks: Array<{ id: string }> };
        assert.equal(value.id, f.scheduleId);
        assert.deepEqual(value.blocks.map((block) => block.id), [f.blockId]);
        const list = await invoke("GET", f, undefined, { collection: true, query: "?projectId=" + f.projectId });
        assert.equal(list.status, 200);
        assert.deepEqual((await list.json() as Array<{ id: string }>).map((row) => row.id), [f.scheduleId]);
        assert.deepEqual(await snapshot(), before);
      });
    }
    for (const target of ["missing", "foreign"] as const) {
      await t.test(target + " detail GET remains 404", async () => {
        const f = await fixture(target === "foreign" ? tenantB.id : tenantA.id);
        await refused(() => invoke("GET", f, undefined, target === "missing" ? { id: "missing-schedule" } : {}), 404);
      });
    }
    await t.test("collection GET keeps tenant filtering and empty foreign/missing filters", async () => {
      const foreign = await fixture(tenantB.id);
      const before = await snapshot();
      const response = await invoke("GET", foreign, undefined, { collection: true });
      assert.equal(response.status, 200);
      const rows = await response.json() as Array<{ id: string; tenantId: string }>;
      assert.ok(rows.length > 0);
      assert.ok(rows.every((row) => row.tenantId === tenantA.id));
      assert.ok(rows.every((row) => row.id !== foreign.scheduleId));
      for (const projectId of [foreign.projectId, "missing-project"]) {
        const filtered = await invoke("GET", foreign, undefined, { collection: true, query: "?projectId=" + projectId });
        assert.equal(filtered.status, 200);
        assert.deepEqual(await filtered.json(), []);
      }
      assert.deepEqual(await snapshot(), before);
    });

    // Acceptance 2: relations are both tenant-owned and project-consistent.
    for (const method of ["POST", "PATCH"] as const) {
      const fields = method === "POST" ? ["scheduleDayId", ...sheetFields] as const : sheetFields;
      for (const field of fields) {
        for (const target of ["missing", "foreign", "other-project"] as const) {
          await t.test(method + " refuses " + target + " " + field + " atomically", async () => {
            const f = await fixture();
            const other = target === "missing" ? null : await fixture(target === "foreign" ? tenantB.id : tenantA.id);
            const relationId = !other ? "missing-relation" : field === "scheduleDayId" ? other.dayId : other[field];
            const changed = { title: "Must not persist", notes: "Must not persist", [field]: relationId };
            const body = method === "POST" ? postBody(f, changed) : changed;
            await refused(() => invoke(method, f, body), target === "other-project" ? 409 : 404,
              target === "other-project" ? [relationNames[field], /project/i] : []);
          });
        }
      }
    }
    for (const method of ["POST", "PATCH"] as const) {
      await t.test(method + " accepts sheets linked to another date/day in the same project", async () => {
        const f = await fixture();
        assert.notEqual(f.sheetDayId, method === "POST" ? f.dayId : f.scheduledDayId);
        const links = { callSheetId: f.callSheetId, talentCallSheetId: f.talentCallSheetId };
        const response = await invoke(method, f, method === "POST" ? postBody(f, links) : links);
        assert.equal(response.status, method === "POST" ? 201 : 200, await response.clone().text());
        const saved = await prismaUnsafe.shootDaySchedule.findFirstOrThrow({
          where: method === "POST" ? { scheduleDayId: f.dayId } : { id: f.scheduleId },
        });
        assert.equal(saved.callSheetId, f.callSheetId);
        assert.equal(saved.talentCallSheetId, f.talentCallSheetId);
        assert.equal(saved.scheduleDayId, method === "POST" ? f.dayId : f.scheduledDayId);
      });
    }
    await t.test("POST optional omission preserves DRAFT and null defaults", async () => {
      const f = await fixture();
      const response = await invoke("POST", f, postBody(f, { title: "  Prepared day  " }));
      assert.equal(response.status, 201);
      const saved = await prismaUnsafe.shootDaySchedule.findFirstOrThrow({ where: { scheduleDayId: f.dayId } });
      assert.equal(saved.title, "Prepared day");
      assert.equal(saved.status, "DRAFT");
      assert.equal(saved.notes, null);
      assert.equal(saved.callSheetId, null);
      assert.equal(saved.talentCallSheetId, null);
    });
    await t.test("PATCH omission keeps existing links, notes, title and status", async () => {
      const f = await fixture();
      await asTenant(tenantA.id, () => prisma.shootDaySchedule.update({
        where: { id: f.scheduleId },
        data: { callSheetId: f.callSheetId, talentCallSheetId: f.talentCallSheetId, status: "LIVE" },
      }));
      const response = await invoke("PATCH", f, {});
      assert.equal(response.status, 200);
      const saved = await prismaUnsafe.shootDaySchedule.findFirstOrThrow({ where: { id: f.scheduleId } });
      assert.equal(saved.callSheetId, f.callSheetId);
      assert.equal(saved.talentCallSheetId, f.talentCallSheetId);
      assert.equal(saved.notes, "Original notes");
      assert.equal(saved.title, "Original schedule");
      assert.equal(saved.status, "LIVE");
    });
    for (const method of ["POST", "PATCH"] as const) {
      for (const clear of [null, ""] as const) {
        await t.test(method + " accepts optional clears " + JSON.stringify(clear), async () => {
          const f = await fixture();
          if (method === "PATCH") await asTenant(tenantA.id, () => prisma.shootDaySchedule.update({
            where: { id: f.scheduleId }, data: { callSheetId: f.callSheetId, talentCallSheetId: f.talentCallSheetId },
          }));
          const fields = { notes: clear, callSheetId: clear, talentCallSheetId: clear };
          const response = await invoke(method, f, method === "POST" ? postBody(f, fields) : fields);
          assert.equal(response.status, method === "POST" ? 201 : 200, await response.clone().text());
          const saved = await prismaUnsafe.shootDaySchedule.findFirstOrThrow({
            where: method === "POST" ? { scheduleDayId: f.dayId } : { id: f.scheduleId },
          });
          assert.equal(saved.notes, null);
          assert.equal(saved.callSheetId, null);
          assert.equal(saved.talentCallSheetId, null);
        });
      }
    }

    // Acceptance 3: JSON shape and field types fail as authored 400s.
    for (const method of ["POST", "PATCH"] as const) {
      for (const rawBody of ["{", "", "null", "[]", "\"text\"", "42", "false"]) {
        await t.test(method + " rejects malformed/non-object JSON " + JSON.stringify(rawBody), async () => {
          const f = await fixture();
          await refused(() => invoke(method, f, undefined, { rawBody }), 400);
        });
      }
    }
    const invalidRequired: unknown[] = [undefined, null, "", "   ", 42, false, {}, []];
    for (const field of ["projectId", "scheduleDayId", "title"] as const) {
      for (const value of invalidRequired) {
        await t.test("POST rejects invalid " + field + " " + JSON.stringify(value), async () => {
          const f = await fixture();
          await refused(() => invoke("POST", f, postBody(f, { [field]: value })), 400);
        });
      }
    }
    for (const value of invalidRequired.filter((value) => value !== undefined)) {
      await t.test("PATCH rejects invalid title " + JSON.stringify(value), async () => {
        const f = await fixture();
        await refused(() => invoke("PATCH", f, { title: value, notes: "Must not persist" }), 400);
      });
    }
    for (const method of ["POST", "PATCH"] as const) {
      for (const field of ["notes", ...sheetFields] as const) {
        for (const value of [42, false, {}, []]) {
          await t.test(method + " rejects invalid " + field + " " + JSON.stringify(value), async () => {
            const f = await fixture();
            const fields = { title: "Must not persist", [field]: value };
            await refused(() => invoke(method, f, method === "POST" ? postBody(f, fields) : fields), 400);
          });
        }
      }
      for (const notes of ["  Working notes  ", "   "] as const) {
        await t.test(method + " keeps text notes and whitespace clearing " + JSON.stringify(notes), async () => {
          const f = await fixture();
          const response = await invoke(method, f, method === "POST" ? postBody(f, { notes }) : { notes });
          assert.equal(response.status, method === "POST" ? 201 : 200);
          const saved = await prismaUnsafe.shootDaySchedule.findFirstOrThrow({
            where: method === "POST" ? { scheduleDayId: f.dayId } : { id: f.scheduleId },
          });
          assert.equal(saved.notes, notes.trim() || null);
        });
      }
    }
    for (const status of ["DRAFT", "PUBLISHED", "LIVE"] as const) {
      await t.test("PATCH preserves supported status " + status, async () => {
        const f = await fixture();
        const response = await invoke("PATCH", f, { status });
        assert.equal(response.status, 200);
        assert.equal((await prismaUnsafe.shootDaySchedule.findFirstOrThrow({ where: { id: f.scheduleId } })).status, status);
      });
    }
    for (const status of [null, "", "draft", "WRAPPED", 42, false, {}, []]) {
      await t.test("PATCH rejects invalid status " + JSON.stringify(status), async () => {
        const f = await fixture();
        await refused(() => invoke("PATCH", f, { status, title: "Must not persist" }), 400);
      });
    }

    // Acceptance 4: three unique relationships, recoverable conflicts, no overwrite.
    const duplicateDayCopy = [/schedule/i, /already|exist/i, /refresh/i];
    await t.test("repeated creation preserves the first schedule and one creation activity", async () => {
      const f = await fixture();
      const first = await invoke("POST", f, postBody(f, { title: "First title", notes: "First notes" }));
      assert.equal(first.status, 201);
      await refused(() => invoke("POST", f, postBody(f, { title: "Second title", notes: "Second notes" })), 409, duplicateDayCopy);
      const schedules = await prismaUnsafe.shootDaySchedule.findMany({ where: { scheduleDayId: f.dayId } });
      assert.equal(schedules.length, 1);
      assert.equal(schedules[0].title, "First title");
      assert.equal(schedules[0].notes, "First notes");
      assert.equal(await prismaUnsafe.activity.count({ where: { projectId: f.projectId, type: "created" } }), 1);
    });
    await t.test("competing same-day calls return one creation and one refreshable conflict", async () => {
      const f = await fixture();
      const before = await snapshot();
      const payloads = [postBody(f, { title: "Contender A", notes: "Notes A" }), postBody(f, { title: "Contender B", notes: "Notes B" })];
      // Competing real handlers use a multi-connection native Postgres pool.
      // Neither handler is retried and no query/business guard is replaced.
      const responses = await Promise.all(payloads.map((body) => invoke("POST", f, body)));
      const after = await snapshot();
      const schedules = await prismaUnsafe.shootDaySchedule.findMany({ where: { scheduleDayId: f.dayId } });
      const creationActivities = await prismaUnsafe.activity.count({ where: { projectId: f.projectId, type: "created" } });
      assert.deepEqual({
        statuses: responses.map((response) => response.status).sort(),
        schedules: schedules.length, creationActivities, blocksUnchanged: after.blocks === before.blocks,
      }, { statuses: [201, 409], schedules: 1, creationActivities: 1, blocksUnchanged: true });
      const winner = responses.findIndex((response) => response.status === 201);
      const conflict = await responses[1 - winner].json() as { error: string };
      for (const pattern of duplicateDayCopy) assert.match(conflict.error, pattern);
      assert.equal(schedules[0].title, payloads[winner].title);
      assert.equal(schedules[0].notes, payloads[winner].notes);
    });
    for (const method of ["POST", "PATCH"] as const) {
      for (const field of sheetFields) {
        await t.test(method + " explains an already-attached " + field + " without mutation", async () => {
          const f = await fixture();
          const holder = await invoke("POST", f, postBody(f, { [field]: f[field] }));
          assert.equal(holder.status, 201);
          const fields = { title: "Must not overwrite", notes: "Must not overwrite", [field]: f[field] };
          const body = method === "POST" ? postBody(f, { ...fields, scheduleDayId: f.sheetDayId }) : fields;
          await refused(() => invoke(method, f, body), 409, [
            relationNames[field], /already|attach|link|used/i, /detach|unlink|remove|change|choose|another|different/i,
          ]);
        });
      }
    }
    await t.test("PATCH can retain sheets already attached to itself", async () => {
      const f = await fixture();
      const links = { callSheetId: f.callSheetId, talentCallSheetId: f.talentCallSheetId };
      assert.equal((await invoke("PATCH", f, links)).status, 200);
      const response = await invoke("PATCH", f, { ...links, title: "Same links, new title" });
      assert.equal(response.status, 200);
      const saved = await prismaUnsafe.shootDaySchedule.findFirstOrThrow({ where: { id: f.scheduleId } });
      assert.equal(saved.title, "Same links, new title");
      assert.equal(saved.callSheetId, f.callSheetId);
      assert.equal(saved.talentCallSheetId, f.talentCallSheetId);
    });
    await t.test("unexpected real database refusals remain 500 without partial writes", async () => {
      // Approved checker-only fault injection in the new disposable database.
      // No production migration or guard mock is involved; cleanup is unconditional.
      await prismaUnsafe.$executeRawUnsafe('ALTER TABLE "ShootDaySchedule" ADD CONSTRAINT "day_schedule_checker_reject_title" CHECK ("title" <> \'Checker database failure\')');
      try {
        for (const method of ["POST", "PATCH"] as const) {
          const f = await fixture();
          const fields = { title: "Checker database failure", notes: "Must not persist" };
          await refused(() => invoke(method, f, method === "POST" ? postBody(f, fields) : fields), 500);
        }
      } finally {
        await prismaUnsafe.$executeRawUnsafe('ALTER TABLE "ShootDaySchedule" DROP CONSTRAINT "day_schedule_checker_reject_title"');
      }
    });
  } finally {
    try { await disconnect(); } finally { await db.stop(); }
  }
});

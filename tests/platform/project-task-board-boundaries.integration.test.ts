import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import type { Prisma } from "@prisma/client";
import ts from "typescript";
import { requireTenant, withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";
import { startDatabase } from "./helpers/ephemeral-db";

type Fixture = { projectId: string; boardId: string; taskId: string; itemId: string };
type RouteHandler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
type Write = {
  name: string;
  route: string;
  method: "POST" | "PATCH" | "DELETE";
  params: (fixture: Fixture) => Record<string, string>;
  body?: () => Record<string, unknown>;
  withoutBoard?: boolean;
};
type AssigneeResolver = <T extends { assigneeId: string | null }>(
  tasks: T[],
) => Promise<Array<T & { assignee: { id: string; name: string } | null }>>;

const root = "app/api/production/tasks/boards/[projectId]";
const boardRoute = root + "/route.ts";
const columnsRoute = root + "/columns/route.ts";
const tasksRoute = root + "/tasks/route.ts";
const taskRoute = root + "/tasks/[taskId]/route.ts";
const checklistRoute = root + "/tasks/[taskId]/checklist/route.ts";
const itemRoute = root + "/tasks/[taskId]/checklist/[itemId]/route.ts";
const internalTasksRoute = "app/api/production/tasks/internal/tasks/route.ts";
const internalTaskRoute = "app/api/production/tasks/internal/tasks/[taskId]/route.ts";
const assigneesFile = "lib/task-assignees.ts";
const projectParams = (f: Fixture) => ({ projectId: f.projectId });
const taskParams = (f: Fixture) => ({ projectId: f.projectId, taskId: f.taskId });
const itemParams = (f: Fixture) => ({ ...taskParams(f), itemId: f.itemId });
const newColumns = ["To Do", "In Progress", "Review", "Done", "Queued"];

const writes: Write[] = [
  { name: "set up board", route: boardRoute, method: "POST", params: projectParams, withoutBoard: true },
  { name: "create task", route: tasksRoute, method: "POST", params: projectParams, body: () => ({ title: "New task", assigneeId: null }) },
  { name: "edit task", route: taskRoute, method: "PATCH", params: taskParams, body: () => ({ title: "Revised task" }) },
  { name: "delete task", route: taskRoute, method: "DELETE", params: taskParams },
  { name: "create checklist item", route: checklistRoute, method: "POST", params: taskParams, body: () => ({ text: "New checklist item" }) },
  { name: "edit checklist item", route: itemRoute, method: "PATCH", params: itemParams, body: () => ({ text: "Revised checklist item", completed: true }) },
  { name: "delete checklist item", route: itemRoute, method: "DELETE", params: itemParams },
  { name: "edit columns", route: columnsRoute, method: "PATCH", params: projectParams, body: () => ({ columns: newColumns }) },
];

test("task boards preserve project, tenant, closure, and assignee boundaries", async (t) => {
  // Never inherit a shared database. This gate runs all migrations in a fresh
  // in-process PGlite instance and exposes it only on a loopback socket.
  assert.ok(!process.env.TEST_DATABASE_URL, "unset TEST_DATABASE_URL; this gate requires disposable PGlite");
  const db = await startDatabase();
  assert.ok(db, "the disposable database is required; this gate must not skip");
  assert.equal(db.kind, "pglite-socket");
  assert.equal(new URL(db.url).hostname, "127.0.0.1");
  const previousEnv = {
    POSTGRES_PRISMA_URL: process.env.POSTGRES_PRISMA_URL,
    POSTGRES_URL_NON_POOLING: process.env.POSTGRES_URL_NON_POOLING,
  };
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  let disconnect: (() => Promise<void>) | undefined;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    disconnect = () => prisma.$disconnect();
    const adminAuth = await import("../../lib/admin-auth");
    const { withTenantRoute } = await import("../../lib/route-tenant");
    const { getInternalBoardId } = await import("../../lib/internal-board");
    const runtimeRequire = createRequire(import.meta.url);
    const modules = new Map<string, Record<string, unknown>>();
    const identityReads: Prisma.AuthUserWhereInput[] = [];

    // Observe actual global identity reads without supplying any query result.
    // Membership queries, scoped Prisma, transactions and every row write still
    // execute against the real disposable database.
    const observedPrisma = new Proxy(prisma, {
      get(target, key) {
        if (key !== "authUser") return Reflect.get(target, key);
        const delegate = target.authUser;
        return new Proxy(delegate, {
          get(users, operation) {
            const value: unknown = Reflect.get(users, operation);
            if (typeof value !== "function") return value;
            return (...args: unknown[]) => {
              if (["findMany", "findFirst", "findUnique", "findFirstOrThrow", "findUniqueOrThrow"].includes(String(operation))) {
                const input = args[0] as { where?: Prisma.AuthUserWhereInput } | undefined;
                identityReads.push(structuredClone(input?.where ?? {}));
              }
              return Reflect.apply(value, users, args);
            };
          },
        });
      },
    });

    function loadModule(file: string): Record<string, unknown> {
      const cached = modules.get(file);
      if (cached) return cached;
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
          return {
            ...adminAuth,
            authorizeRequest: async () => { requireTenant(); return null; },
            requireAdminUser: async () => ({ id: "synthetic-owner", tenantId: requireTenant().tenantId }),
          };
        }
        if (id === "@/lib/task-assignees") return loadModule(assigneesFile);
        if (id === "@/lib/prisma" || (file === assigneesFile && id === "./prisma")) {
          return { prisma: observedPrisma, prismaUnsafe };
        }
        if (id.startsWith("@/")) return runtimeRequire(path.resolve(id.slice(2)));
        if (id.startsWith(".")) return runtimeRequire(path.resolve(path.dirname(file), id));
        return runtimeRequire(id);
      };
      // Only authentication is substituted; the actual route/helper source,
      // tenant wrapper, closed-project helper, and persistence execute.
      new Function("require", "exports", outputText)(scopedRequire, exports);
      modules.set(file, exports);
      return exports;
    }

    const tenantA = await prisma.tenant.create({ data: { slug: "task-boundaries-a", name: "Task Boundaries A" } });
    const tenantB = await prisma.tenant.create({ data: { slug: "task-boundaries-b", name: "Task Boundaries B" } });
    const asTenant = <T>(tenantId: string, fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true }, fn);
    let sequence = 0;

    async function member(label: string, tenantId?: string, status: "ACTIVE" | "SUSPENDED" = "ACTIVE") {
      const user = await prisma.authUser.create({
        data: { email: label + "@task-boundaries.example.test", name: label, passwordHash: "synthetic-fixture-no-login" },
      });
      if (tenantId) {
        await asTenant(tenantId, () => prisma.membership.create({
          data: { tenantId, clerkUserId: user.id, email: user.email, role: "MEMBER", status },
        }));
      }
      return user;
    }
    const active = await member("Active workspace member", tenantA.id);
    const historical = await member("Historical workspace member", tenantA.id, "SUSPENDED");
    const foreign = await member("Foreign workspace member", tenantB.id);
    const identityWithoutMembership = await member("Global identity without membership");

    async function taskFixture(tenantId: string, boardId: string, projectId = "", assigneeId: string | null = null): Promise<Fixture> {
      return asTenant(tenantId, async () => {
        const task = await prisma.task.create({
          data: { tenantId, boardId, title: "Original task", status: "To Do", position: 0, assigneeId, notes: "Original notes" },
        });
        const item = await prisma.taskChecklistItem.create({ data: { tenantId, taskId: task.id, text: "Original item" } });
        return { projectId, boardId, taskId: task.id, itemId: item.id };
      });
    }
    async function fixture(tenantId: string, state: "open" | "wrap" | "closed" = "open", withoutBoard = false): Promise<Fixture> {
      return asTenant(tenantId, async () => {
        const client = await prisma.client.create({ data: { tenantId, name: "Synthetic client " + ++sequence } });
        const project = await prisma.project.create({
          data: {
            tenantId, clientId: client.id, name: "Synthetic project " + sequence,
            status: state === "wrap" ? "wrap" : "ACTIVE",
            deletedAt: state === "closed" ? new Date("2026-09-01T00:00:00Z") : null,
          },
        });
        if (withoutBoard) return { projectId: project.id, boardId: "", taskId: "", itemId: "" };
        const board = await prisma.taskBoard.create({ data: { tenantId, projectId: project.id } });
        return taskFixture(tenantId, board.id, project.id);
      });
    }
    async function internalFixture(tenantId: string, assigneeId: string | null = null) {
      const boardId = await asTenant(tenantId, () => getInternalBoardId());
      return taskFixture(tenantId, boardId, "", assigneeId);
    }
    async function snapshot() {
      const orderBy = { id: "asc" as const };
      return JSON.stringify(await Promise.all([
        prismaUnsafe.tenant.findMany({ orderBy }),
        prismaUnsafe.client.findMany({ orderBy }),
        prismaUnsafe.project.findMany({ orderBy }),
        prismaUnsafe.taskBoard.findMany({ orderBy }),
        prismaUnsafe.task.findMany({ orderBy }),
        prismaUnsafe.taskChecklistItem.findMany({ orderBy }),
        prismaUnsafe.membership.findMany({ orderBy }),
        prismaUnsafe.authUser.findMany({ orderBy }),
        prismaUnsafe.activity.findMany({ orderBy }),
      ]));
    }
    async function invoke(route: string, method: string, params: Record<string, string>, body?: unknown, tenantId = tenantA.id) {
      const pathname = route.replace(/^app/, "").replace(/\/route\.ts$/, "").replace(/\[(\w+)\]/g, (_, key: string) => params[key]);
      const request = new Request("http://localhost" + pathname, {
        method,
        ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
      const handler = loadModule(route)[method] as RouteHandler;
      return asTenant(tenantId, () => handler(request, { params: Promise.resolve(params) }));
    }
    const invokeWrite = (write: Write, f: Fixture, params = write.params(f)) =>
      invoke(write.route, write.method, params, write.body?.());

    async function assertRefusal(run: () => Promise<Response>, status: number, message?: RegExp) {
      const before = await snapshot();
      const response = await run();
      const payload = await response.json();
      assert.equal(response.status, status, JSON.stringify(payload));
      assert.equal(typeof payload.error, "string");
      if (message) assert.match(payload.error, message);
      assert.equal(await snapshot(), before, "a refusal must leave complete rows and activity unchanged in both tenants");
    }
    async function assertSaved(write: Write, f: Fixture, payload: { id?: string }) {
      if (write.route === boardRoute) {
        const board = await prismaUnsafe.taskBoard.findUnique({ where: { projectId: f.projectId } });
        assert.equal(board?.id, payload.id);
        assert.equal(await prismaUnsafe.task.count({ where: { boardId: board!.id } }), 0);
      } else if (write.route === tasksRoute) {
        const task = await prismaUnsafe.task.findUniqueOrThrow({ where: { id: payload.id } });
        assert.equal(task.boardId, f.boardId); assert.equal(task.title, "New task");
      } else if (write.route === taskRoute) {
        const task = await prismaUnsafe.task.findUnique({ where: { id: f.taskId } });
        if (write.method === "DELETE") {
          assert.equal(task, null);
          assert.equal(await prismaUnsafe.taskChecklistItem.count({ where: { taskId: f.taskId } }), 0);
        } else { assert.equal(task?.title, "Revised task"); assert.equal(task?.boardId, f.boardId); }
      } else if (write.route === checklistRoute) {
        const item = await prismaUnsafe.taskChecklistItem.findUniqueOrThrow({ where: { id: payload.id } });
        assert.equal(item.taskId, f.taskId); assert.equal(item.text, "New checklist item");
      } else if (write.route === itemRoute) {
        const item = await prismaUnsafe.taskChecklistItem.findUnique({ where: { id: f.itemId } });
        if (write.method === "DELETE") assert.equal(item, null);
        else { assert.equal(item?.text, "Revised checklist item"); assert.equal(item?.completed, true); }
      } else {
        const board = await prismaUnsafe.taskBoard.findUniqueOrThrow({ where: { id: f.boardId } });
        assert.deepEqual(board.columns, newColumns);
      }
    }

    for (const write of writes) {
      await t.test("closed project refuses " + write.name, async () => {
        const f = await fixture(tenantA.id, "closed", write.withoutBoard);
        await assertRefusal(() => invokeWrite(write, f), 409, /Project is closed\. Reopen it to /);
      });
      for (const state of ["open", "wrap"] as const) {
        await t.test(state + " project accepts " + write.name, async () => {
          const f = await fixture(tenantA.id, state, write.withoutBoard);
          const before = await snapshot();
          const response = await invokeWrite(write, f);
          const payload = await response.json();
          assert.equal(response.status, write.method === "POST" ? 201 : 200, JSON.stringify(payload));
          await assertSaved(write, f, payload);
          assert.notEqual(await snapshot(), before);
        });
      }
      await t.test("foreign tenant cannot " + write.name, async () => {
        const f = await fixture(tenantB.id, "open", write.withoutBoard);
        await assertRefusal(() => invokeWrite(write, f), 404);
      });
      await t.test("missing target cannot " + write.name, async () => {
        const f = { projectId: "missing-project", boardId: "missing-board", taskId: "missing-task", itemId: "missing-item" };
        await assertRefusal(() => invokeWrite(write, f), 404);
      });
    }

    for (const write of writes.filter(w => w.params === taskParams || w.params === itemParams)) {
      for (const parent of ["open", "closed", "foreign"] as const) {
        await t.test(parent + " wrong project cannot " + write.name, async () => {
          const f = await fixture(tenantA.id);
          const other = await fixture(parent === "foreign" ? tenantB.id : tenantA.id, parent === "closed" ? "closed" : "open");
          await assertRefusal(() => invokeWrite(write, f, { ...write.params(f), projectId: other.projectId }), 404);
        });
      }
    }
    for (const write of writes.filter(w => w.route === itemRoute)) {
      for (const task of ["same-board", "foreign"] as const) {
        await t.test(task + " wrong task cannot " + write.name, async () => {
          const f = await fixture(tenantA.id);
          const other = task === "same-board" ? await taskFixture(tenantA.id, f.boardId, f.projectId) : await fixture(tenantB.id);
          await assertRefusal(() => invokeWrite(write, f, { ...itemParams(f), taskId: other.taskId }), 404);
        });
      }
    }
    for (const route of [boardRoute, tasksRoute, taskRoute]) {
      await t.test("closed project remains readable through " + route, async () => {
        const f = await fixture(tenantA.id, "closed");
        const before = await snapshot();
        const response = await invoke(route, "GET", taskParams(f));
        assert.equal(response.status, 200);
        assert.equal(await snapshot(), before);
      });
      await t.test("foreign project is unreadable through " + route, async () => {
        const f = await fixture(tenantB.id);
        await assertRefusal(() => invoke(route, "GET", taskParams(f)), 404);
      });
    }

    await t.test("internal task creation still lazily creates a tenant-local unattached board", async () => {
      assert.equal(await prismaUnsafe.taskBoard.count({ where: { tenantId: tenantA.id, projectId: null } }), 0);
      const response = await invoke(internalTasksRoute, "POST", {}, { title: "First internal task", assigneeId: active.id });
      assert.equal(response.status, 201, JSON.stringify(await response.clone().json()));
      const payload = await response.json();
      const task = await prismaUnsafe.task.findUniqueOrThrow({ where: { id: payload.id } });
      const board = await prismaUnsafe.taskBoard.findUniqueOrThrow({ where: { id: task.boardId } });
      assert.equal(board.tenantId, tenantA.id); assert.equal(board.projectId, null);
      assert.equal(task.assigneeId, active.id);
      assert.equal(await prismaUnsafe.taskBoard.count({ where: { tenantId: tenantA.id, projectId: null } }), 1);
    });

    const assignmentWrites = [
      { name: "project POST", route: tasksRoute, method: "POST", internal: false },
      { name: "project PATCH", route: taskRoute, method: "PATCH", internal: false },
      { name: "internal POST", route: internalTasksRoute, method: "POST", internal: true },
      { name: "internal PATCH", route: internalTaskRoute, method: "PATCH", internal: true },
    ] as const;
    const invalidAssignees: Array<[string, unknown]> = [
      ["missing identity", "missing-assignee"],
      ["foreign active member", foreign.id],
      ["identity without membership", identityWithoutMembership.id],
      ["inactive workspace member", historical.id],
      ["number", 42],
      ["array", [active.id]],
      ["object", { id: active.id }],
      ["boolean", true],
    ];
    // Active workspace members need no project membership. The existing app
    // picker is ACTIVE Membership, not a new per-project assignment policy.
    for (const write of assignmentWrites) {
      for (const [label, assigneeId] of invalidAssignees) {
        await t.test(write.name + " refuses assignee: " + label, async () => {
          const f = write.internal ? await internalFixture(tenantA.id, active.id) : await fixture(tenantA.id);
          await assertRefusal(() => invoke(write.route, write.method, taskParams(f), { title: "Changed assignment", assigneeId }), 404);
        });
      }
      for (const [label, assigneeId] of [
        ["active member", active.id], ["null", null], ["empty string", ""], ["omitted", undefined],
      ] as const) {
        await t.test(write.name + " preserves assignment choice: " + label, async () => {
          const f = write.internal ? await internalFixture(tenantA.id, active.id) : await fixture(tenantA.id);
          if (!write.internal) await asTenant(tenantA.id, () => prisma.task.update({ where: { id: f.taskId }, data: { assigneeId: active.id } }));
          const body = { title: "Valid assignment", ...(assigneeId === undefined ? {} : { assigneeId }) };
          const response = await invoke(write.route, write.method, taskParams(f), body);
          const payload = await response.json();
          assert.equal(response.status, write.method === "POST" ? 201 : 200, JSON.stringify(payload));
          const expected = assigneeId === undefined && write.method === "PATCH" ? active.id : assigneeId || null;
          const task = await prismaUnsafe.task.findUniqueOrThrow({ where: { id: payload.id } });
          assert.equal(task.boardId, f.boardId); assert.equal(task.assigneeId, expected);
          assert.equal(task.title, "Valid assignment");
          assert.deepEqual(payload.assignee, expected ? { id: active.id, name: active.name } : null);
        });
      }
      if (write.method === "PATCH") {
        await t.test(write.name + " preserves historical assignment when only another field changes", async () => {
          const f = write.internal ? await internalFixture(tenantA.id, historical.id) : await fixture(tenantA.id);
          if (!write.internal) await asTenant(tenantA.id, () => prisma.task.update({ where: { id: f.taskId }, data: { assigneeId: historical.id } }));
          const response = await invoke(write.route, "PATCH", taskParams(f), { title: "Historical task updated" });
          const payload = await response.json();
          assert.equal(response.status, 200, JSON.stringify(payload));
          assert.equal(payload.assigneeId, historical.id);
          assert.deepEqual(payload.assignee, { id: historical.id, name: historical.name });
        });
      }
    }
    for (const kind of ["project", "foreign-internal"] as const) {
      await t.test("internal PATCH cannot target a " + kind + " task", async () => {
        const f = kind === "project" ? await fixture(tenantA.id) : await internalFixture(tenantB.id);
        await assertRefusal(() => invoke(internalTaskRoute, "PATCH", { taskId: f.taskId }, { title: "Wrong board", assigneeId: active.id }), 404);
      });
    }

    await t.test("assignee resolution keeps historical members and never reads a stale foreign identity", async () => {
      const f = await fixture(tenantA.id);
      const expected = [active, historical, foreign, identityWithoutMembership];
      const assigned = await Promise.all(expected.map(user => taskFixture(tenantA.id, f.boardId, f.projectId, user.id)));
      const ids = [f.taskId, ...assigned.map(row => row.taskId)];
      const tasks = await asTenant(tenantA.id, () => prisma.task.findMany({ where: { id: { in: ids } }, orderBy: { id: "asc" } }));
      const before = await snapshot();
      identityReads.length = 0;
      const resolveAssignees = loadModule(assigneesFile).attachTaskAssignees as AssigneeResolver;
      const result = await asTenant(tenantA.id, () => resolveAssignees(tasks));
      assert.equal(result.length, tasks.length);
      assert.deepEqual(result.map(row => row.id), tasks.map(row => row.id));
      for (const user of [active, historical]) {
        assert.deepEqual(result.find(row => row.assigneeId === user.id)?.assignee, { id: user.id, name: user.name });
      }
      for (const user of [foreign, identityWithoutMembership]) {
        assert.equal(result.find(row => row.assigneeId === user.id)?.assignee, null, "a stale foreign assignment must not disclose the global identity");
      }
      assert.equal(result.find(row => row.id === f.taskId)?.assignee, null);
      // Ask the actual database whether a captured global lookup could match a
      // foreign identity. This accepts any correct query shape, but catches
      // querying every global identity and filtering the result afterwards.
      for (const where of identityReads) {
        const foreignMatches = await prismaUnsafe.authUser.count({
          where: { AND: [where, { id: { in: [foreign.id, identityWithoutMembership.id] } }] },
        });
        assert.equal(foreignMatches, 0, "membership must narrow identity reads before querying the global table");
      }
      assert.equal(await snapshot(), before, "assignee resolution must not mutate persisted rows");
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

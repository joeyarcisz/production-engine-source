import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { requireTenant, withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";
import { startDatabase } from "./helpers/ephemeral-db";

type Fixture = {
  projectId: string;
  listId: string;
  shotId: string;
  dayId: string;
  scheduleId: string;
  blockId: string;
  equipmentId: string;
  equipmentRefId: string;
  castId: string;
  castAssignmentId: string;
  referenceId: string;
  creativeRefId: string;
};
type RouteHandler = (
  request: Request,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;
type Write = {
  name: string;
  route: string;
  method: "POST" | "PATCH" | "DELETE";
  params: (fixture: Fixture) => Record<string, string>;
  body?: (fixture: Fixture) => unknown;
  query?: (fixture: Fixture) => string;
};

const listRoute = "app/api/production/shotlists/[id]/route.ts";
const shotsRoute = "app/api/production/shotlists/[id]/shots/route.ts";
const shotRoute = "app/api/production/shotlists/[id]/shots/[shotId]/route.ts";
const blocksRoute = "app/api/production/shoot-day-schedules/[id]/blocks/route.ts";
const blockRoute = "app/api/production/shoot-day-schedules/[id]/blocks/[blockId]/route.ts";
const listParams = (f: Fixture) => ({ id: f.listId });
const shotParams = (f: Fixture) => ({ id: f.listId, shotId: f.shotId });
const scheduleParams = (f: Fixture) => ({ id: f.scheduleId });
const blockParams = (f: Fixture) => ({ id: f.scheduleId, blockId: f.blockId });
const shotBody = () => ({ shotNumber: "2", description: "New shot" });
const blockBody = () => ({
  blockType: "SHOT", startTime: "10:00", endTime: "10:30", title: "New block",
});

const writes: Write[] = [
  { name: "create shot list", route: "app/api/production/shotlists/route.ts", method: "POST", params: () => ({}), body: (f) => ({ projectId: f.projectId, title: "New list" }) },
  { name: "edit shot list", route: listRoute, method: "PATCH", params: listParams, body: () => ({ title: "Revised list" }) },
  { name: "delete shot list", route: listRoute, method: "DELETE", params: listParams },
  { name: "create shot", route: shotsRoute, method: "POST", params: listParams, body: shotBody },
  { name: "import shots", route: "app/api/production/shotlists/[id]/shots/import/route.ts", method: "POST", params: listParams, body: () => ({ shots: [shotBody()] }) },
  { name: "reorder shots", route: shotsRoute, method: "PATCH", params: listParams, body: (f) => ({ reorder: [{ id: f.shotId, sortOrder: 9 }] }) },
  { name: "edit shot", route: shotRoute, method: "PATCH", params: shotParams, body: () => ({ description: "Revised shot" }) },
  { name: "delete shot", route: shotRoute, method: "DELETE", params: shotParams },
  { name: "create schedule block", route: blocksRoute, method: "POST", params: scheduleParams, body: blockBody },
  { name: "reorder schedule blocks", route: blocksRoute, method: "PATCH", params: scheduleParams, body: (f) => ({ reorder: [{ id: f.blockId, sortOrder: 9 }] }) },
  { name: "edit schedule block", route: blockRoute, method: "PATCH", params: blockParams, body: () => ({ title: "Revised block" }) },
  { name: "delete schedule block", route: blockRoute, method: "DELETE", params: blockParams },
  ...(["equipment", "cast", "creative-refs"] as const).flatMap((kind): Write[] => {
    const route = `app/api/production/shotlists/[id]/shots/[shotId]/${kind}/route.ts`;
    return [
      {
        name: `attach shot ${kind}`, route, method: "POST", params: shotParams,
        body: (f) => ({
          ...(kind === "equipment" ? { projectEquipmentId: f.equipmentId }
            : kind === "cast" ? { projectCastId: f.castId }
              : { referenceItemId: f.referenceId }),
          notes: "New assignment",
        }),
      },
      {
        name: `remove shot ${kind}`, route, method: "DELETE", params: shotParams,
        query: (f) => `?assignmentId=${kind === "equipment" ? f.equipmentRefId
          : kind === "cast" ? f.castAssignmentId : f.creativeRefId}`,
      },
    ];
  }),
];

test("Project Space writes preserve closure, tenant, and URL parent boundaries", async (t) => {
  // This suite must never attach to an inherited database, even if another
  // integration suite supports that option. All fixtures live in this process.
  assert.ok(!process.env.TEST_DATABASE_URL, "unset TEST_DATABASE_URL; this suite requires a disposable local database");
  const db = await startDatabase();
  assert.ok(db, "a disposable local database is required for this acceptance gate");
  assert.equal(db.kind, "pglite-socket");
  assert.equal(new URL(db.url).hostname, "127.0.0.1");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  const { prisma, prismaUnsafe } = await import("../../lib/prisma");
  const adminAuth = await import("../../lib/admin-auth");
  const { withTenantRoute } = await import("../../lib/route-tenant");
  const runtimeRequire = createRequire(import.meta.url);
  const routes = new Map<string, Record<string, RouteHandler>>();

  // Compile the actual route source, supplying only the signed-in identity.
  // The real tenant wrapper, relation checks, Prisma client, closed-project
  // guard, transactions, and activity writes all execute unchanged.
  function loadRoute(file: string): Record<string, RouteHandler> {
    const cached = routes.get(file);
    if (cached) return cached;
    const source = readFileSync(file, "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      fileName: file,
    });
    const exports: Record<string, RouteHandler> = {};
    const scopedRequire = (id: string): unknown => {
      if (id === "@/lib/route-tenant") {
        return {
          withTenantRoute: (handler: RouteHandler) => withTenantRoute(handler, async () => ({
            tenantId: requireTenant().tenantId,
            role: "OWNER", status: "ACTIVE",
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
      return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
    };
    new Function("require", "exports", outputText)(scopedRequire, exports);
    routes.set(file, exports);
    return exports;
  }

  try {
    const tenantA = await prisma.tenant.create({ data: { slug: "project-flow-a", name: "Project Flow A" } });
    const tenantB = await prisma.tenant.create({ data: { slug: "project-flow-b", name: "Project Flow B" } });
    const asTenant = <T>(tenantId: string, fn: () => T | Promise<T>) =>
      withTenant({ tenantId, writable: true }, fn);
    let fixtureSequence = 0;

    async function fixture(tenantId: string, state: "open" | "wrap" | "closed" = "open"): Promise<Fixture> {
      const label = ++fixtureSequence;
      return asTenant(tenantId, async () => {
        const client = await prisma.client.create({ data: { tenantId, name: `Synthetic Client ${label}` } });
        const project = await prisma.project.create({
          data: {
            tenantId, clientId: client.id, name: `Synthetic Project ${label}`,
            status: state === "wrap" ? "wrap" : "ACTIVE",
            deletedAt: state === "closed" ? new Date("2026-09-01T00:00:00Z") : null,
          },
        });
        const projectId = project.id;
        const list = await prisma.shotList.create({ data: { tenantId, projectId, title: "Original list" } });
        const shot = await prisma.shot.create({ data: { tenantId, shotListId: list.id, shotNumber: "1", description: "Original shot" } });
        const day = await prisma.scheduleDay.create({ data: { tenantId, projectId, date: new Date("2026-09-03T12:00:00Z"), startTime: "09:00" } });
        const schedule = await prisma.shootDaySchedule.create({ data: { tenantId, projectId, scheduleDayId: day.id, title: "Original schedule" } });
        const block = await prisma.scheduleBlock.create({ data: { tenantId, shootDayScheduleId: schedule.id, blockType: "SHOT", title: "Original block", startTime: "09:00", endTime: "09:30" } });
        const equipment = await prisma.projectEquipment.create({ data: { tenantId, projectId, name: "Synthetic camera" } });
        const equipmentRef = await prisma.shotEquipmentRef.create({ data: { tenantId, shotId: shot.id, projectEquipmentId: equipment.id, notes: "Original assignment" } });
        const castMember = await prisma.castMember.create({ data: { tenantId, name: `Synthetic actor ${label}` } });
        const cast = await prisma.projectCast.create({ data: { tenantId, projectId, castMemberId: castMember.id } });
        const castAssignment = await prisma.shotCastAssignment.create({ data: { tenantId, shotId: shot.id, projectCastId: cast.id } });
        // POST gets a second cast member so the open control tests a valid
        // create rather than the already-existing assignment's unique key.
        const newCastMember = await prisma.castMember.create({ data: { tenantId, name: `Second synthetic actor ${label}` } });
        const newCast = await prisma.projectCast.create({ data: { tenantId, projectId, castMemberId: newCastMember.id } });
        const reference = await prisma.referenceItem.create({ data: { tenantId, projectId, title: "Synthetic reference", category: "REFERENCE" } });
        const creativeRef = await prisma.shotCreativeRef.create({ data: { tenantId, shotId: shot.id, referenceItemId: reference.id } });
        return {
          projectId, listId: list.id, shotId: shot.id, dayId: day.id,
          scheduleId: schedule.id, blockId: block.id, equipmentId: equipment.id,
          equipmentRefId: equipmentRef.id, castId: newCast.id,
          castAssignmentId: castAssignment.id, referenceId: reference.id,
          creativeRefId: creativeRef.id,
        };
      });
    }

    async function snapshot() {
      const orderBy = { id: "asc" as const };
      return JSON.stringify(await Promise.all([
        prismaUnsafe.shotList.findMany({ orderBy }),
        prismaUnsafe.shot.findMany({ orderBy }),
        prismaUnsafe.scheduleBlock.findMany({ orderBy }),
        prismaUnsafe.shotEquipmentRef.findMany({ orderBy }),
        prismaUnsafe.shotCastAssignment.findMany({ orderBy }),
        prismaUnsafe.shotCreativeRef.findMany({ orderBy }),
        prismaUnsafe.activity.findMany({ orderBy }),
      ]));
    }

    async function invoke(write: Write, f: Fixture, tenantId = tenantA.id, overrideParams?: Record<string, string>, overrideBody?: unknown) {
      const params = overrideParams ?? write.params(f);
      const pathname = write.route.replace(/^app/, "").replace(/\/route\.ts$/, "").replace(/\[(\w+)\]/g, (_, key: string) => params[key]);
      const body = overrideBody ?? write.body?.(f);
      const request = new Request(`http://localhost${pathname}${write.query?.(f) ?? ""}`, {
        method: write.method,
        ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
      return asTenant(tenantId, () => loadRoute(write.route)[write.method](request, { params: Promise.resolve(params) }));
    }

    for (const write of writes) {
      await t.test(`closed project refuses ${write.name} without any mutation`, async () => {
        const f = await fixture(tenantA.id, "closed");
        const before = await snapshot();
        const response = await invoke(write, f);
        assert.equal(response.status, 409);
        assert.match((await response.json()).error, /Project is closed\. Reopen it to /);
        assert.equal(await snapshot(), before, "a refusal must leave rows and activity unchanged");
      });
    }

    for (const state of ["open", "wrap"] as const) {
      for (const write of writes) {
        await t.test(`${state} project accepts ${write.name}`, async () => {
          const f = await fixture(tenantA.id, state);
          const before = await snapshot();
          const response = await invoke(write, f);
          assert.equal(response.status, write.method === "POST" ? 201 : 200, JSON.stringify(await response.clone().json()));
          assert.notEqual(await snapshot(), before, "a successful write must persist its change");
        });
      }
    }

    for (const write of writes) {
      await t.test(`another tenant cannot ${write.name}`, async () => {
        const f = await fixture(tenantB.id);
        const before = await snapshot();
        assert.equal((await invoke(write, f)).status, 404);
        assert.equal(await snapshot(), before);
      });
      await t.test(`missing target cannot ${write.name}`, async () => {
        const f = Object.fromEntries(Object.keys(await fixture(tenantA.id)).map((key) => [key, "missing"])) as Fixture;
        const before = await snapshot();
        assert.equal((await invoke(write, f)).status, 404);
        assert.equal(await snapshot(), before);
      });
    }

    for (const write of writes.filter((w) => w.params === shotParams || w.params === blockParams || w.name.startsWith("reorder"))) {
      await t.test(`wrong same-tenant URL parent cannot ${write.name}`, async () => {
        const f = await fixture(tenantA.id);
        const other = await fixture(tenantA.id);
        const params = { ...write.params(f), id: write.route.includes("shoot-day-schedules") ? other.scheduleId : other.listId };
        const before = await snapshot();
        assert.equal((await invoke(write, f, tenantA.id, params)).status, 404);
        assert.equal(await snapshot(), before);
      });
    }

    for (const [name, route, parent, child] of [
      ["shots", shotsRoute, "listId", "shotId"],
      ["schedule blocks", blocksRoute, "scheduleId", "blockId"],
    ] as const) {
      await t.test(`mixed-parent ${name} reorder refuses the whole batch`, async () => {
        const f = await fixture(tenantA.id);
        const other = await fixture(tenantA.id);
        const before = await snapshot();
        const write = writes.find((w) => w.route === route && w.method === "PATCH")!;
        const response = await invoke(write, f, tenantA.id, { id: f[parent] }, {
          reorder: [{ id: f[child], sortOrder: 5 }, { id: other[child], sortOrder: 6 }],
        });
        assert.equal(response.status, 404);
        assert.equal(await snapshot(), before, "the valid first item must not mutate before a later refusal");
      });
      await t.test(`missing parent cannot accept an empty ${name} reorder`, async () => {
        const f = await fixture(tenantA.id);
        const write = writes.find((w) => w.route === route && w.method === "PATCH")!;
        const before = await snapshot();
        assert.equal((await invoke(write, f, tenantA.id, { id: "missing" }, { reorder: [] })).status, 404);
        assert.equal(await snapshot(), before);
      });
    }
  } finally {
    await prisma.$disconnect();
    await db.stop();
  }
});

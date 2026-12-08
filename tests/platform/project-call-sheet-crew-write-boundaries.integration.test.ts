import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import ts from "typescript";
import { requireTenant, withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";
import type { ScopedPrismaClient } from "../../lib/prisma";
import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SOURCE_ROOT = process.env.PE_CALL_SHEET_CREW_TEST_SOURCE_ROOT ?? ROOT;
const collectionRoute = "app/api/production/callsheets/[id]/crew/route.ts";
const detailRoute =
  "app/api/production/callsheets/[id]/crew/[crewCallId]/route.ts";
const importRoute = "app/api/production/callsheets/[id]/import-crew/route.ts";
type State = "open" | "wrap" | "closed";
type Write = "single create" | "batch create" | "edit" | "delete" | "import";
type Fixture = {
  tenantId: string;
  projectId: string;
  sheetId: string;
  siblingSheetId: string;
  crewCallId: string;
  memberId: string;
  importMemberId: string;
  unlistedMemberId: string;
};
type RouteHandler = (
  request: Request,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;
const writes: Write[] = [
  "single create",
  "batch create",
  "edit",
  "delete",
  "import",
];
const entry = (crewMemberId: string | null = null) => ({
  crewMemberId,
  name: "  New crew  ",
  role: "  Camera  ",
  callTime: "  09:00  ",
  notes: "  New notes  ",
});

test("call-sheet crew handlers preserve URL, tenant, and closed-project boundaries", async (t) => {
  assert.equal(
    process.env.TEST_DATABASE_URL,
    undefined,
    "unset TEST_DATABASE_URL; this gate requires its own disposable database",
  );
  const db = await startDatabase();
  assert.ok(db, "this acceptance gate requires PGlite and does not skip");
  assert.equal(db.kind, "pglite-socket");
  assert.equal(new URL(db.url).hostname, "127.0.0.1");
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  // Configure the real lazy Prisma singleton with query events. No operation
  // is replaced: the observer proves a refused batch never begins inserting,
  // including an insert that a transaction would otherwise roll back.
  const cache = globalThis as unknown as {
    __pePrismaBase?: PrismaClient;
    __pePrismaScoped?: ScopedPrismaClient;
  };
  assert.equal(
    cache.__pePrismaBase,
    undefined,
    "the test must own the database client",
  );
  const base = new PrismaClient({
    datasourceUrl: db.url,
    log: [{ emit: "event", level: "query" }],
  });
  const writeQueries: string[] = [];
  base.$on("query", ({ query }) => {
    if (/^(INSERT INTO|UPDATE|DELETE FROM)\s/.test(query))
      writeQueries.push(query);
  });
  /**
   * Prisma emits query events on the event loop AFTER the awaited call has
   * already resolved, so reading writeQueries.length straight afterwards can
   * miss a write that really happened. Alone the lag is under one turn; in a
   * full parallel suite run it is longer, and it can only break the positive
   * checks here, a late event satisfies `length === writesBefore` just as well
   * as no event does. That asymmetry is what made this suite fail on a
   * different control each run while passing on its own. Let the count settle.
   */
  async function settledWrites(): Promise<number> {
    let seen = -1;
    for (let turn = 0; turn < 40 && seen !== writeQueries.length; turn++) {
      seen = writeQueries.length;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return writeQueries.length;
  }
  cache.__pePrismaBase = base;
  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const adminAuth = await import("../../lib/admin-auth");
    const { withTenantRoute } = await import("../../lib/route-tenant");
    const { monitoringActive } =
      await import("../../lib/observability/monitoring");
    assert.equal(
      monitoringActive(),
      false,
      "no provider transport is initialized",
    );
    const tenantA = await prisma.tenant.create({
      data: { slug: "call-sheet-crew-a", name: "Synthetic crew A" },
    });
    const tenantB = await prisma.tenant.create({
      data: { slug: "call-sheet-crew-b", name: "Synthetic crew B" },
    });
    const owner: NonNullable<ResolvedRouteContext> = {
      tenantId: tenantA.id,
      userId: "synthetic-crew-owner",
      role: "OWNER",
      status: "ACTIVE",
      accessibleProjectIds: null,
    };
    const asTenant = <T>(tenantId: string, fn: () => T | Promise<T>) =>
      withTenant({ tenantId, writable: true }, fn);
    const runtimeRequire = createRequire(import.meta.url);
    const routes = new Map<string, Record<string, RouteHandler>>();
    function loadRoute(file: string) {
      const cached = routes.get(file);
      if (cached) return cached;
      const { outputText } = ts.transpileModule(
        readFileSync(path.join(SOURCE_ROOT, file), "utf8"),
        {
          compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
          },
          fileName: file,
        },
      );
      const exports: Record<string, RouteHandler> = {};
      const scopedRequire = (id: string): unknown => {
        if (id === "@/lib/route-tenant")
          return {
            withTenantRoute: (handler: RouteHandler) =>
              withTenantRoute(handler, async () => owner),
          };
        if (id === "@/lib/admin-auth")
          return {
            ...adminAuth,
            authorizeRequest: async () => {
              requireTenant();
              return null;
            },
          };
        // The real relation/closure guards, project-crew cascade, scoped
        // Prisma extension and database constraints all execute unchanged.
        return runtimeRequire(
          id.startsWith("@/") ? path.join(ROOT, id.slice(2)) : id,
        );
      };
      new Function("require", "exports", outputText)(scopedRequire, exports);
      routes.set(file, exports);
      return exports;
    }

    type Directory = {
      clientId: string;
      memberId: string;
      importMemberId: string;
      unlistedMemberId: string;
    };
    const directories = new Map<string, Directory>();
    for (const tenant of [tenantA, tenantB]) {
      await asTenant(tenant.id, async () => {
        const client = await prisma.client.create({
          data: { tenantId: tenant.id, name: "Synthetic client" },
        });
        const members = [];
        for (const name of [
          "Original directory crew",
          "Imported directory crew",
          "Crew outside the project roster",
        ]) {
          members.push(
            await prisma.crewMember.create({
              data: {
                tenantId: tenant.id,
                name,
                role: "Camera",
                email: "crew-" + (members.length + 1) + "@example.invalid",
                phone: "555-0100",
              },
            }),
          );
        }
        directories.set(tenant.id, {
          clientId: client.id,
          memberId: members[0].id,
          importMemberId: members[1].id,
          unlistedMemberId: members[2].id,
        });
      });
    }
    let sequence = 0;
    async function fixture(
      state: State = "open",
      tenantId = tenantA.id,
    ): Promise<Fixture> {
      return asTenant(tenantId, async () => {
        const directory = directories.get(tenantId)!;
        const project = await prisma.project.create({
          data: {
            tenantId,
            clientId: directory.clientId,
            name: "Synthetic crew project " + ++sequence,
            status: state === "wrap" ? "wrap" : "ACTIVE",
            deletedAt:
              state === "closed" ? new Date("2026-09-01T00:00:00Z") : null,
          },
        });
        const day = await prisma.scheduleDay.create({
          data: {
            tenantId,
            projectId: project.id,
            date: new Date("2026-10-20T12:00:00Z"),
            startTime: "07:30",
          },
        });
        const sheet = await prisma.callSheet.create({
          data: {
            tenantId,
            projectId: project.id,
            shootDate: day.date,
            callTime: "08:00",
            scheduleDayId: day.id,
          },
        });
        const sibling = await prisma.callSheet.create({
          data: {
            tenantId,
            projectId: project.id,
            shootDate: new Date("2026-10-21T12:00:00Z"),
            callTime: "10:00",
          },
        });
        const original = await prisma.crewCall.create({
          data: {
            tenantId,
            callSheetId: sheet.id,
            crewMemberId: directory.memberId,
            name: "Original crew",
            role: "Camera",
            callTime: "08:15",
            notes: "Keep original call notes",
          },
        });
        await prisma.projectCrew.createMany({
          data: [
            {
              crewMemberId: directory.memberId,
              name: "Roster name must not replace original",
              role: "Camera",
            },
            {
              crewMemberId: directory.importMemberId,
              name: "Imported directory crew",
              role: "Sound",
            },
            { crewMemberId: null, name: "Manual roster crew", role: "Grip" },
            { crewMemberId: null, name: " manual roster crew ", role: "GRIP" },
          ].map((row) => ({
            ...row,
            tenantId,
            projectId: project.id,
            dayRateCents: 45050,
            kitFeeCents: 2525,
          })),
        });
        return {
          tenantId,
          projectId: project.id,
          sheetId: sheet.id,
          siblingSheetId: sibling.id,
          crewCallId: original.id,
          memberId: directory.memberId,
          importMemberId: directory.importMemberId,
          unlistedMemberId: directory.unlistedMemberId,
        };
      });
    }
    async function snapshot() {
      const orderBy = { id: "asc" as const };
      return JSON.stringify(
        await Promise.all([
          prismaUnsafe.crewCall.findMany({ orderBy }),
          prismaUnsafe.callSheet.findMany({ orderBy }),
          prismaUnsafe.projectCrew.findMany({ orderBy }),
          prismaUnsafe.crewMember.findMany({ orderBy }),
          prismaUnsafe.project.findMany({ orderBy }),
          prismaUnsafe.scheduleDay.findMany({ orderBy }),
          prismaUnsafe.activity.findMany({ orderBy }),
          prismaUnsafe.commitmentLedgerEntry.findMany({ orderBy }),
        ]),
      );
    }
    const bodyFor = (write: Write, f: Fixture) =>
      write === "single create"
        ? entry(f.unlistedMemberId)
        : write === "batch create"
          ? [entry(null), entry(f.unlistedMemberId)]
          : write === "edit"
            ? { notes: "  Revised notes  ", crewMemberId: f.unlistedMemberId }
            : undefined;
    function invoke(
      write: Write | "GET",
      f: Fixture,
      options: {
        sheetId?: string;
        crewCallId?: string;
        body?: unknown;
      } = {},
    ) {
      const id = options.sheetId ?? f.sheetId;
      const crewCallId = options.crewCallId ?? f.crewCallId;
      const file =
        write === "import"
          ? importRoute
          : write === "edit" || write === "delete"
            ? detailRoute
            : collectionRoute;
      const method =
        write === "GET"
          ? "GET"
          : write === "edit"
            ? "PATCH"
            : write === "delete"
              ? "DELETE"
              : "POST";
      const suffix =
        write === "import"
          ? "import-crew"
          : write === "edit" || write === "delete"
            ? "crew/" + crewCallId
            : "crew";
      const body =
        options.body ?? (write === "GET" ? undefined : bodyFor(write, f));
      return loadRoute(file)[method](
        new Request(
          "http://localhost/api/production/callsheets/" + id + "/" + suffix,
          {
            method,
            headers: { "content-type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
          },
        ),
        { params: Promise.resolve({ id, crewCallId }) },
      );
    }
    async function refuses(status: 404 | 409, run: () => Promise<Response>) {
      const before = await snapshot();
      const writesBefore = await settledWrites();
      const response = await run();
      // PGlite closes its socket after a real FK error on the unfixed route.
      // Reconnect only for readback; the 500 and attempted writes still fail.
      if (response.status === 500) await base.$disconnect();
      const after = await snapshot();
      const writesAfter = await settledWrites();
      assert.deepEqual(
        {
          status: response.status,
          writes: writesAfter - writesBefore,
          unchanged: before === after,
        },
        { status, writes: 0, unchanged: true },
      );
      const body = await response.json();
      assert.equal(typeof body.error, "string");
      if (status === 409) assert.match(body.error, /closed.*reopen/i);
    }
    async function assertCreated(
      row: Record<string, unknown>,
      f: Fixture,
      crewMemberId: string | null,
    ) {
      assert.equal(row.tenantId, f.tenantId);
      assert.equal(row.callSheetId, f.sheetId);
      assert.equal(row.crewMemberId, crewMemberId);
      assert.equal(row.name, "New crew");
      assert.equal(row.role, "Camera");
      assert.equal(row.callTime, "09:00");
      assert.equal(row.notes, "New notes");
      assert.ok(typeof row.id === "string");
      const persisted = await prismaUnsafe.crewCall.findUnique({
        where: { id: row.id },
      });
      assert.deepEqual(JSON.parse(JSON.stringify(persisted)), row);
    }

    for (const state of ["open", "wrap"] as const)
      for (const write of writes) {
        await t.test(
          write + " remains writable in an " + state + " project",
          async () => {
            const f = await fixture(state);
            const original = await prismaUnsafe.crewCall.findUniqueOrThrow({
              where: { id: f.crewCallId },
            });
            const untouched = await prismaUnsafe.crewCall.findMany({
              where: { callSheetId: { not: f.sheetId } },
              orderBy: { id: "asc" },
            });
            const writesBefore = await settledWrites();
            const response = await invoke(write, f);
            assert.equal(
              response.status,
              write === "edit" || write === "delete" ? 200 : 201,
            );
            assert.ok(
              (await settledWrites()) > writesBefore,
              "the observer must see real writes on the success controls",
            );
            const body = await response.json();
            if (write === "single create") {
              assert.equal(Array.isArray(body), false);
              await assertCreated(body, f, f.unlistedMemberId);
            } else if (write === "batch create") {
              assert.ok(Array.isArray(body));
              assert.equal(body.length, 2);
              await assertCreated(body[0], f, null);
              await assertCreated(body[1], f, f.unlistedMemberId);
            } else if (write === "edit") {
              assert.equal(body.id, f.crewCallId);
              assert.deepEqual(
                await prismaUnsafe.crewCall.findUniqueOrThrow({
                  where: { id: f.crewCallId },
                }),
                {
                  ...original,
                  notes: "Revised notes",
                  crewMemberId: f.unlistedMemberId,
                  updatedAt: new Date(body.updatedAt),
                },
              );
            } else if (write === "delete") {
              assert.deepEqual(body, { success: true });
              assert.equal(
                await prismaUnsafe.crewCall.findUnique({
                  where: { id: f.crewCallId },
                }),
                null,
              );
            } else {
              assert.deepEqual(body, { imported: 2, skipped: 2 });
              const imported = await prismaUnsafe.crewCall.findMany({
                where: { callSheetId: f.sheetId, id: { not: f.crewCallId } },
              });
              assert.deepEqual(
                imported.map(({ crewMemberId }) => crewMemberId).sort(),
                [null, f.importMemberId].sort(),
              );
              assert.ok(
                imported.every(
                  (row) =>
                    row.tenantId === f.tenantId &&
                    row.callTime === "07:30" &&
                    row.notes === null,
                ),
              );
              assert.deepEqual(
                await prismaUnsafe.crewCall.findUniqueOrThrow({
                  where: { id: f.crewCallId },
                }),
                original,
              );
            }
            assert.deepEqual(
              await prismaUnsafe.crewCall.findMany({
                where: { callSheetId: { not: f.sheetId } },
                orderBy: { id: "asc" },
              }),
              untouched,
            );
          },
        );
      }
    for (const write of writes)
      await t.test(
        write + " refuses a closed project before writes",
        async () => {
          const f = await fixture("closed");
          await refuses(409, () => invoke(write, f));
        },
      );
    for (const write of ["edit", "delete"] as const)
      await t.test(
        write + " refuses a row under another call sheet in the same project",
        async () => {
          const f = await fixture();
          await refuses(404, () =>
            invoke(write, f, { sheetId: f.siblingSheetId }),
          );
        },
      );
    for (const kind of ["foreign", "missing"] as const)
      for (const write of writes) {
        await t.test(
          write + " refuses a " + kind + " call-sheet URL",
          async () => {
            const f = await fixture();
            const sheetId =
              kind === "foreign"
                ? (await fixture("open", tenantB.id)).sheetId
                : "missing-call-sheet";
            await refuses(404, () => invoke(write, f, { sheetId }));
          },
        );
      }
    for (const kind of ["foreign", "missing"] as const)
      for (const write of ["edit", "delete"] as const) {
        await t.test(write + " refuses a " + kind + " crew row", async () => {
          const f = await fixture();
          const crewCallId =
            kind === "foreign"
              ? (await fixture("open", tenantB.id)).crewCallId
              : "missing-crew-call";
          await refuses(404, () => invoke(write, f, { crewCallId }));
        });
      }
    for (const kind of ["foreign", "missing"] as const)
      await t.test(
        "edit preserves the existing " + kind + " crew-member refusal",
        async () => {
          const f = await fixture();
          const crewMemberId =
            kind === "foreign"
              ? directories.get(tenantB.id)!.memberId
              : "missing-crew-member";
          await refuses(404, () =>
            invoke("edit", f, {
              body: { notes: "Must not save", crewMemberId },
            }),
          );
        },
      );
    for (const bodyKind of ["manual object", "one-entry array"] as const)
      await t.test(
        "single create preserves the " + bodyKind + " response shape",
        async () => {
          const f = await fixture();
          const response = await invoke("single create", f, {
            body:
              bodyKind === "manual object"
                ? entry(null)
                : [entry(f.unlistedMemberId)],
          });
          assert.equal(response.status, 201);
          const body = await response.json();
          assert.equal(Array.isArray(body), false);
          await assertCreated(
            body,
            f,
            bodyKind === "manual object" ? null : f.unlistedMemberId,
          );
        },
      );
    await t.test(
      "real project crew import stays additive and a second import returns the existing no-op shape",
      async () => {
        const f = await fixture();
        assert.equal((await invoke("import", f)).status, 201);
        const before = await snapshot();
        const writesBefore = await settledWrites();
        const response = await invoke("import", f);
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), {
          imported: 0,
          skipped: 4,
          message: "All project crew already on call sheet",
        });
        assert.equal(await settledWrites(), writesBefore);
        assert.equal(await snapshot(), before);
      },
    );
    await t.test("an empty project roster reports no crew to import without claiming they are assigned", async () => {
      const f = await fixture();
      await base.projectCrew.deleteMany({ where: { projectId: f.projectId } });
      const before = await snapshot();
      const response = await invoke("import", f);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.imported, 0); assert.equal(body.skipped, 0);
      assert.match(body.message, /No project crew to import/);
      assert.doesNotMatch(body.message, /All project crew already/);
      assert.equal(await snapshot(), before);
    });
    for (const state of ["open", "wrap", "closed"] as const)
      await t.test(
        "GET still reads an " + state + " project's crew without writes",
        async () => {
          const f = await fixture(state);
          const before = await snapshot();
          const writesBefore = await settledWrites();
          const response = await invoke("GET", f);
          assert.equal(response.status, 200);
          const rows = await response.json();
          assert.equal(rows.length, 1);
          assert.equal(rows[0].id, f.crewCallId);
          assert.equal(rows[0].callSheetId, f.sheetId);
          assert.equal(rows[0].tenantId, f.tenantId);
          assert.deepEqual(rows[0].crewMember, {
            id: f.memberId,
            name: "Original directory crew",
            email: "crew-1@example.invalid",
            phone: "555-0100",
          });
          assert.equal(await settledWrites(), writesBefore);
          assert.equal(await snapshot(), before);
        },
      );
    for (const kind of ["foreign", "missing"] as const)
      await t.test(
        "GET preserves the empty response for a " + kind + " call sheet",
        async () => {
          const f = await fixture();
          const sheetId =
            kind === "foreign"
              ? (await fixture("open", tenantB.id)).sheetId
              : "missing-call-sheet";
          const before = await snapshot();
          const writesBefore = await settledWrites();
          const response = await invoke("GET", f, { sheetId });
          assert.equal(response.status, 200);
          assert.deepEqual(await response.json(), []);
          assert.equal(await settledWrites(), writesBefore);
          assert.equal(await snapshot(), before);
        },
      );
    for (const kind of ["foreign", "missing"] as const)
      for (const batch of [false, true]) {
        await t.test(
          (batch ? "mixed batch" : "single create") +
            " refuses a " +
            kind +
            " crew member before any insert",
          async () => {
            const f = await fixture();
            const crewMemberId =
              kind === "foreign"
                ? directories.get(tenantB.id)!.memberId
                : "missing-crew-member";
            const body = batch
              ? [entry(f.unlistedMemberId), entry(crewMemberId)]
              : entry(crewMemberId);
            await refuses(404, () =>
              invoke(batch ? "batch create" : "single create", f, { body }),
            );
          },
        );
      }
  } finally {
    await base.$disconnect();
    delete cache.__pePrismaScoped;
    delete cache.__pePrismaBase;
    await db.stop();
  }
});

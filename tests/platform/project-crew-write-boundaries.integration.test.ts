import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { NextResponse } from "next/server";
import ts from "typescript";
import { withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";

// Checker for project-crew-write-boundaries-2026-09-03.md. Only identity is
// injected. The real route wrapper, tenant extension, relation guards, budget
// synchronization, payment ledger, and native PostgreSQL constraints execute.
const ROOT = path.resolve(import.meta.dirname, "../..");
const collectionRoute = "app/api/production/projects/[id]/crew/route.ts";
const detailRoute = "app/api/production/projects/[id]/crew/[crewId]/route.ts";
const methods = ["POST", "PATCH", "DELETE"] as const;
type Method = typeof methods[number];
type State = "open" | "wrap" | "closed";
type Identity = NonNullable<ResolvedRouteContext>;
type Fixture = { tenantId: string; projectId: string; crewId: string; crewMemberId: string };
type RouteHandler = (
  request: Request,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;

async function startCheckerDatabase() {
  const adminUrl = process.env.TEST_CONCURRENCY_DATABASE_URL;
  assert.ok(adminUrl, "TEST_CONCURRENCY_DATABASE_URL must name a local native PostgreSQL service; this gate does not skip");
  const parsed = new URL(adminUrl);
  assert.ok(["postgres:", "postgresql:"].includes(parsed.protocol));
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname), "the checker refuses a non-loopback service");
  const databaseName = "pe_crew_write_gate_" + randomBytes(12).toString("hex");
  assert.match(databaseName, /^pe_crew_write_gate_[a-f0-9]{24}$/);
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
    const native = await migrationClient.query<{ database: string; version: string; port: number }>(
      "SELECT current_database() AS database, version() AS version, inet_server_port() AS port",
    );
    assert.equal(native.rows[0].database, databaseName);
    assert.match(native.rows[0].version, /^PostgreSQL /);
    const migrationRoot = path.join(ROOT, "prisma/migrations");
    const migrations = readdirSync(migrationRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of migrations) {
      await migrationClient.query(readFileSync(path.join(migrationRoot, entry.name, "migration.sql"), "utf8"));
    }
    await migrationClient.end();
    migrationClient = undefined;
    return {
      databaseName, url: databaseUrl.toString(),
      evidence: { ...native.rows[0], migrations: migrations.length },
      stop: async () => {
        // Never drop an inherited database. This exact name was generated and
        // created by this invocation; all fixtures and migrations belong to it.
        try {
          await admin.query('DROP DATABASE "' + databaseName + '"');
          const remaining = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [databaseName]);
          assert.equal(remaining.rowCount, 0, "the generated checker database must be removed");
        } finally { await admin.end(); }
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

test("crew detail mutations retain the URL project condition", () => {
  // A preflight alone does not pin the actual write. Inspect executable syntax
  // (not comments), accepting an inline where or a local where object.
  const source = ts.createSourceFile(detailRoute, readFileSync(path.join(ROOT, detailRoute), "utf8"), ts.ScriptTarget.Latest, true);
  const bindings = new Map<string, ts.Expression>();
  const calls = new Map<string, ts.CallExpression[]>();
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) bindings.set(node.name.text, node.initializer);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
      && node.expression.expression.getText(source) === "prisma.projectCrew") {
      const operation = node.expression.name.text;
      calls.set(operation, [...(calls.get(operation) ?? []), node]);
    }
    ts.forEachChild(node, visit);
  }
  function property(expression: ts.Expression | undefined, key: string): ts.Expression | undefined {
    if (!expression) return;
    if (ts.isIdentifier(expression)) expression = bindings.get(expression.text) ?? expression;
    if (!ts.isObjectLiteralExpression(expression)) return;
    const entry = expression.properties.find((entry) => "name" in entry && entry.name?.getText(source).replaceAll('"', "").replaceAll("'", "") === key);
    return entry && ts.isPropertyAssignment(entry) ? entry.initializer
      : entry && ts.isShorthandPropertyAssignment(entry) ? entry.name : undefined;
  }
  visit(source);
  for (const operation of ["update", "delete"]) {
    assert.equal(calls.get(operation)?.length, 1, "the crew " + operation + " must remain inspectable");
    const where = property(calls.get(operation)![0].arguments[0], "where");
    assert.equal(property(where, "projectId")?.getText(source), "id", operation + " must keep the URL project id on the actual write");
  }
});

test("crew handlers preserve project, payload, money, and payment boundaries", async (t) => {
  assert.equal(process.env.TEST_DATABASE_URL, undefined, "unset TEST_DATABASE_URL; this gate creates its own native database");
  // The real analytics helper returns before fetch outside production, even if
  // a key is inherited. No provider is mocked or activated by this checker.
  process.env.VERCEL_ENV = "development";
  const db = await startCheckerDatabase();
  t.diagnostic("native crew checker: " + JSON.stringify(db.evidence));
  let disconnect = async () => {};
  try {
    process.env.POSTGRES_PRISMA_URL = db.url;
    process.env.POSTGRES_URL_NON_POOLING = db.url;
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const adminAuth = await import("../../lib/admin-auth");
    const { withTenantRoute } = await import("../../lib/route-tenant");
    const { syncProjectCrewToBudgetLine } = await import("../../lib/project-crew-sync");
    const { syncProjectCrewPaymentCost } = await import("../../lib/crew-payment-cost");
    const { shouldEmitServerAnalytics } = await import("../../lib/analytics-environment");
    assert.equal(shouldEmitServerAnalytics(process.env.VERCEL_ENV), false);
    disconnect = () => prisma.$disconnect();
    const runtimeRequire = createRequire(import.meta.url);
    const identities = new AsyncLocalStorage<Identity | null>();
    const routes = new Map<string, Record<string, RouteHandler>>();

    async function signedInUser(options: { adminOnly?: boolean } = {}) {
      const identity = identities.getStore();
      if (!identity) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      const role = identity.role === "OWNER" || identity.role === "ADMIN" ? "admin"
        : identity.role === "FIELD_PRODUCER" ? "field_producer" : "producer";
      if (options.adminOnly && role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      return {
        id: identity.userId!, tenantId: identity.tenantId, role,
        name: "Synthetic crew checker", email: "crew-checker@example.invalid", permissions: [],
        dashboardVariant: null, producerOsEnabled: true,
        accessibleProjectIds: identity.accessibleProjectIds ?? null,
      };
    }
    function loadRoute(file: string): Record<string, RouteHandler> {
      const cached = routes.get(file);
      if (cached) return cached;
      const { outputText } = ts.transpileModule(readFileSync(path.join(ROOT, file), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: file,
      });
      const exports: Record<string, RouteHandler> = {};
      const scopedRequire = (id: string): unknown => {
        if (id === "@/lib/route-tenant") return {
          // Preserve role, billing status, section grants and assigned project
          // ids. The real wrapper, not this injection, stamps Prisma's scope.
          withTenantRoute: (handler: RouteHandler) => withTenantRoute(handler, async () => identities.getStore() ?? null),
        };
        if (id === "@/lib/admin-auth") return {
          ...adminAuth,
          requireAdminUser: signedInUser,
          authorizeRequest: async (options?: { adminOnly?: boolean }) => {
            const result = await signedInUser(options);
            return result instanceof NextResponse ? result : null;
          },
        };
        return runtimeRequire(id.startsWith("@/") ? path.join(ROOT, id.slice(2)) : id);
      };
      new Function("require", "exports", outputText)(scopedRequire, exports);
      routes.set(file, exports);
      return exports;
    }

    const tenantA = await prisma.tenant.create({ data: { slug: "crew-write-a", name: "Crew checker A" } });
    const tenantB = await prisma.tenant.create({ data: { slug: "crew-write-b", name: "Crew checker B" } });
    const asTenant = <T>(tenantId: string, fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true }, fn);
    const owner: Identity = { tenantId: tenantA.id, userId: "synthetic-crew-owner", role: "OWNER", status: "ACTIVE", accessibleProjectIds: null };
    const clients = new Map<string, string>();
    const directories = new Map<string, string>();
    for (const tenant of [tenantA, tenantB]) {
      await asTenant(tenant.id, async () => {
        const client = await prisma.client.create({ data: { tenantId: tenant.id, name: "Synthetic crew client" } });
        const member = await prisma.crewMember.create({ data: { tenantId: tenant.id, name: "Synthetic directory crew", role: "Camera" } });
        clients.set(tenant.id, client.id);
        directories.set(tenant.id, member.id);
      });
    }
    let fixtureSequence = 0;
    async function fixture(tenantId = tenantA.id, state: State = "open", paid = true): Promise<Fixture> {
      return asTenant(tenantId, async () => {
        const project = await prisma.project.create({ data: {
          tenantId, clientId: clients.get(tenantId)!, name: "Synthetic crew project " + ++fixtureSequence,
          status: state === "wrap" ? "wrap" : "ACTIVE", phase: state === "wrap" ? "wrap" : "pre_pro",
        } });
        await prisma.scheduleDay.createMany({ data: [3, 4].map((date) => ({
          tenantId, projectId: project.id, date: new Date(Date.UTC(2026, 8, date, 12)), startTime: "09:00",
        })) });
        const crewMemberId = directories.get(tenantId)!;
        const crew = await prisma.projectCrew.create({ data: {
          tenantId, projectId: project.id, crewMemberId, name: "Original crew", role: "Camera",
          dayRateCents: 45050, kitFeeCents: 2525, notes: "Original notes", bookingStatus: paid ? "paid" : "booked",
        } });
        await syncProjectCrewToBudgetLine(crew.id);
        await syncProjectCrewPaymentCost(crew.id);
        if (state === "closed") await prisma.project.update({ where: { id: project.id }, data: {
          deletedAt: new Date("2026-09-01T00:00:00Z"), closedAt: new Date("2026-09-01T00:00:00Z"),
        } });
        return { tenantId, projectId: project.id, crewId: crew.id, crewMemberId };
      });
    }
    async function snapshot() {
      const orderBy = { id: "asc" as const };
      const [crew, budgets, lines, ledger] = await Promise.all([
        prismaUnsafe.projectCrew.findMany({ orderBy }), prismaUnsafe.projectBudget.findMany({ orderBy }),
        prismaUnsafe.budgetLineItem.findMany({ orderBy }), prismaUnsafe.commitmentLedgerEntry.findMany({ orderBy }),
      ]);
      return { crew: JSON.stringify(crew), budgets: JSON.stringify(budgets), lines: JSON.stringify(lines), ledger: JSON.stringify(ledger) };
    }
    const postBody = (fields: Record<string, unknown> = {}) => ({
      name: "  New crew  ", role: "  Camera  ", dayRate: 450.5, kitFee: 25.25, notes: "  New notes  ", bookingStatus: "booked", ...fields,
    });
    const bodyFor = (method: Method, fields: Record<string, unknown> = {}) => method === "POST" ? postBody(fields)
      : method === "PATCH" ? { notes: "Must not persist on refusal", ...fields } : undefined;
    async function invoke(method: Method | "GET", f: Fixture, body?: unknown, options: {
      projectId?: string; crewId?: string; rawBody?: string; identity?: Identity | null;
    } = {}) {
      const projectId = options.projectId ?? f.projectId;
      const crewId = options.crewId ?? f.crewId;
      const collection = method === "POST" || method === "GET";
      const payload = options.rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
      const request = new Request("http://localhost/api/production/projects/" + projectId + "/crew" + (collection ? "" : "/" + crewId), {
        method, ...(payload === undefined ? {} : { headers: { "content-type": "application/json" }, body: payload }),
      });
      return identities.run(options.identity === undefined ? owner : options.identity, () =>
        loadRoute(collection ? collectionRoute : detailRoute)[method](request, { params: Promise.resolve({ id: projectId, crewId }) }));
    }
    async function refused(action: () => Promise<Response>, expectedStatus: number | "non-success") {
      const before = await snapshot();
      const response = await action();
      const after = await snapshot();
      const body = await response.json() as { error?: unknown };
      assert.deepEqual({
        status: expectedStatus === "non-success" ? response.status >= 400 : response.status,
        crew: after.crew === before.crew, budgets: after.budgets === before.budgets,
        lines: after.lines === before.lines, ledger: after.ledger === before.ledger,
      }, { status: expectedStatus === "non-success" ? true : expectedStatus, crew: true, budgets: true, lines: true, ledger: true },
      "refusal must preserve crew, budgets, lines and ledger; response: " + JSON.stringify(body));
      assert.equal(typeof body.error, "string");
      assert.ok((body.error as string).trim());
      if (expectedStatus !== "non-success" && response.status < 500) assert.doesNotMatch(body.error as string, /Internal server error|Prisma|P20\d\d|invocation/i);
    }
    async function savedResponse(response: Response, expectedStatus: number) {
      assert.equal(response.status, expectedStatus, await response.clone().text());
      const value = await response.json() as { id: string; dayRateCents: number | null; kitFeeCents: number | null; dayRate: number | null; kitFee: number | null };
      const saved = await prismaUnsafe.projectCrew.findFirstOrThrow({ where: { id: value.id } });
      assert.equal(value.dayRateCents, saved.dayRateCents);
      assert.equal(value.kitFeeCents, saved.kitFeeCents);
      assert.equal(value.dayRate, saved.dayRateCents === null ? null : saved.dayRateCents / 100);
      assert.equal(value.kitFee, saved.kitFeeCents === null ? null : saved.kitFeeCents / 100);
      return saved;
    }
    const ledgerFor = (crewId: string) => prismaUnsafe.commitmentLedgerEntry.findMany({ where: { sourceType: "project_crew", sourceId: crewId }, orderBy: { id: "asc" } });

    for (const state of ["open", "wrap"] as const) {
      for (const method of methods) await t.test(state + " project permits valid " + method + " with real budget effects", async () => {
        const f = await fixture(tenantA.id, state, false);
        const fields = { name: "  Revised crew  ", role: "  Sound  ", dayRate: 500.75, kitFee: 50.25, notes: "  Saved notes  " };
        const response = await invoke(method, f, bodyFor(method, fields));
        if (method === "DELETE") {
          assert.equal(response.status, 200);
          assert.equal(await prismaUnsafe.projectCrew.findFirst({ where: { id: f.crewId } }), null);
          assert.equal(await prismaUnsafe.budgetLineItem.count({ where: { sourceProjectCrewId: f.crewId } }), 0);
          assert.equal(await prismaUnsafe.projectBudget.count({ where: { projectId: f.projectId } }), 1);
        } else {
          const saved = await savedResponse(response, method === "POST" ? 201 : 200);
          assert.equal(saved.projectId, f.projectId);
          assert.equal(saved.tenantId, tenantA.id);
          assert.equal(saved.name, "Revised crew");
          assert.equal(saved.role, "Sound");
          assert.equal(saved.notes, "Saved notes");
          const lines = await prismaUnsafe.budgetLineItem.findMany({ where: { sourceProjectCrewId: saved.id }, include: { budget: true } });
          assert.equal(lines.length, 1);
          assert.equal(lines[0].budget.projectId, f.projectId);
          assert.equal(lines[0].unitRateCents, 55100);
          assert.equal(Number(lines[0].days), 2);
          assert.equal(lines[0].description, "Sound: Revised crew");
        }
      });
    }

    // Every refusal snapshots both tenants, not only the row named by the URL.
    for (const method of ["PATCH", "DELETE"] as const) {
      for (const parent of ["other-project", "missing-project", "foreign-project"] as const) await t.test(method + " refuses " + parent + " URL parent without side effects", async () => {
        const f = await fixture();
        const other = parent === "missing-project" ? null : await fixture(parent === "foreign-project" ? tenantB.id : tenantA.id);
        await refused(() => invoke(method, f, bodyFor(method), { projectId: other?.projectId ?? "missing-project" }), 404);
      });
      await t.test(method + " refuses a missing crew id before cleanup", async () => {
        const f = await fixture();
        const budget = await prismaUnsafe.projectBudget.findFirstOrThrow({ where: { projectId: f.projectId } });
        // This FK-free source marker makes premature DELETE cleanup observable.
        await asTenant(tenantA.id, () => prisma.budgetLineItem.create({ data: {
          tenantId: tenantA.id, budgetId: budget.id, category: "B", description: "Existing orphan marker",
          sourceProjectCrewId: "missing-crew", unitRateCents: 100,
        } }));
        await refused(() => invoke(method, f, bodyFor(method), { crewId: "missing-crew" }), 404);
      });
    }
    for (const method of methods) await t.test(method + " refuses a foreign tenant target", async () => {
      const foreign = await fixture(tenantB.id);
      await refused(() => invoke(method, foreign, bodyFor(method)), 404);
    });
    await t.test("POST refuses a missing project without writes", async () => {
      const f = await fixture();
      await refused(() => invoke("POST", f, postBody(), { projectId: "missing-project" }), 404);
    });
    for (const method of methods) await t.test(method + " preserves assigned-project restrictions", async () => {
      const f = await fixture();
      const assigned = await fixture();
      const identity: Identity = { ...owner, role: "FIELD_PRODUCER", sections: ["production"], accessibleProjectIds: [assigned.projectId] };
      await refused(() => invoke(method, f, bodyFor(method), { identity }), 404);
    });
    await t.test("an assigned field producer can edit their assigned project's crew", async () => {
      const f = await fixture(tenantA.id, "open", false);
      const identity: Identity = { ...owner, role: "FIELD_PRODUCER", sections: ["production"], accessibleProjectIds: [f.projectId] };
      const saved = await savedResponse(await invoke("PATCH", f, { notes: "Assigned project note" }, { identity }), 200);
      assert.equal(saved.notes, "Assigned project note");
    });
    for (const method of methods) {
      await t.test(method + " without authentication writes nothing", async () => {
        const f = await fixture();
        await refused(() => invoke(method, f, bodyFor(method), { identity: null }), 401);
      });
      await t.test(method + " without the production section writes nothing", async () => {
        const f = await fixture();
        await refused(() => invoke(method, f, bodyFor(method), { identity: { ...owner, role: "MEMBER", sections: [] } }), 403);
      });
      for (const status of ["SUSPENDED", "CANCELED"] as const) await t.test(method + " in a " + status + " workspace writes nothing", async () => {
        const f = await fixture();
        // This packet does not change the shared guard or impose a new HTTP
        // mapping on its existing generic route-level error response.
        await refused(() => invoke(method, f, bodyFor(method), { identity: { ...owner, status } }), "non-success");
      });
    }

    for (const method of ["POST", "PATCH"] as const) {
      for (const relation of ["missing", "foreign"] as const) await t.test(method + " refuses a " + relation + " directory member before writes", async () => {
        const f = await fixture();
        const crewMemberId = relation === "missing" ? "missing-directory-member" : directories.get(tenantB.id)!;
        await refused(() => invoke(method, f, bodyFor(method, { crewMemberId })), 404);
      });
      await t.test(method + " permits the same tenant's project-independent directory member", async () => {
        const f = await fixture();
        const saved = await savedResponse(await invoke(method, f, bodyFor(method, { crewMemberId: directories.get(tenantA.id)! })), method === "POST" ? 201 : 200);
        assert.equal(saved.crewMemberId, directories.get(tenantA.id));
      });
      for (const clear of [null, ""] as const) await t.test(method + " preserves directory clearing " + JSON.stringify(clear), async () => {
        const f = await fixture();
        const saved = await savedResponse(await invoke(method, f, bodyFor(method, { crewMemberId: clear })), method === "POST" ? 201 : 200);
        assert.equal(saved.crewMemberId, null);
      });
      for (const notes of [null, "", "   ", "  Saved note  "]) await t.test(method + " preserves note normalization " + JSON.stringify(notes), async () => {
        const f = await fixture();
        const saved = await savedResponse(await invoke(method, f, bodyFor(method, { notes })), method === "POST" ? 201 : 200);
        assert.equal(saved.notes, notes?.trim() || null);
      });
      for (const rawBody of ["{", "", "null", "[]", "\"text\"", "42", "false"]) await t.test(method + " rejects malformed/non-object JSON " + JSON.stringify(rawBody), async () => {
        const f = await fixture();
        await refused(() => invoke(method, f, undefined, { rawBody }), 400);
      });
      for (const field of ["name", "role"] as const) {
        const invalid: unknown[] = [null, "", "   ", 42, false, {}, []];
        if (method === "POST") invalid.push(undefined);
        for (const value of invalid) await t.test(method + " rejects invalid " + field + " " + JSON.stringify(value), async () => {
          const f = await fixture();
          await refused(() => invoke(method, f, bodyFor(method, { [field]: value })), 400);
        });
      }
      for (const field of ["notes", "crewMemberId"] as const) for (const value of [42, false, {}, []]) await t.test(method + " rejects invalid " + field + " " + JSON.stringify(value), async () => {
        const f = await fixture();
        await refused(() => invoke(method, f, bodyFor(method, { [field]: value })), 400);
      });
    }
    await t.test("POST permits a manual row and optional omission", async () => {
      const f = await fixture();
      const saved = await savedResponse(await invoke("POST", f, { name: "Manual crew", role: "Camera" }), 201);
      assert.equal(saved.crewMemberId, null);
      assert.equal(saved.dayRateCents, null);
      assert.equal(saved.kitFeeCents, null);
      assert.equal(saved.notes, null);
      assert.equal(saved.bookingStatus, null);
    });
    await t.test("PATCH omission preserves optional values and existing identity", async () => {
      const f = await fixture();
      const before = await prismaUnsafe.projectCrew.findFirstOrThrow({ where: { id: f.crewId } });
      const saved = await savedResponse(await invoke("PATCH", f, {}), 200);
      assert.deepEqual(saved, before);
    });

    for (const method of ["POST", "PATCH"] as const) {
      for (const field of ["dayRate", "kitFee"] as const) {
        const invalidRates: unknown[] = [true, false, {}, [], [450.5], "", "  ", "junk", "450.50oops", "NaN", "Infinity", "-Infinity", -1, -0.001, "-0.001", 21474836.475, 21474836.48, "21474836.48", 1e308, "1e309"];
        for (const value of invalidRates) await t.test(method + " rejects invalid " + field + " " + JSON.stringify(value), async () => {
          const f = await fixture();
          await refused(() => invoke(method, f, bodyFor(method, { [field]: value })), 400);
        });
        await t.test(method + " rejects JSON numeric overflow for " + field, async () => {
          const f = await fixture();
          await refused(() => invoke(method, f, undefined, { rawBody: '{"name":"Must not persist","role":"Camera","' + field + '":1e999}' }), 400);
        });
        for (const value of [null, 0, 0.001, 0.005, 450.505, "450.50", " 450.50 ", "4.505e2", 21474836.47, 21474836.474]) await t.test(method + " preserves valid " + field + " " + JSON.stringify(value), async () => {
          const f = await fixture(tenantA.id, "open", false);
          // Keep the other rate zero so this tests each schema Int boundary,
          // not the explicitly deferred combined-rate overflow behavior.
          const fields = { dayRate: 0, kitFee: 0, [field]: value };
          const saved = await savedResponse(await invoke(method, f, bodyFor(method, fields)), method === "POST" ? 201 : 200);
          assert.equal(saved[field === "dayRate" ? "dayRateCents" : "kitFeeCents"], value === null ? null : Math.round(Number(value) * 100));
        });
      }
      await t.test(method + " ignores unknown keys without moving tenant, project, or money units", async () => {
        const f = await fixture(tenantA.id, "open", false);
        const other = await fixture(tenantB.id);
        const saved = await savedResponse(await invoke(method, f, bodyFor(method, {
          tenantId: tenantB.id, projectId: other.projectId, unrelated: "ignored", dayRateCents: 1, kitFeeCents: 2,
        })), method === "POST" ? 201 : 200);
        assert.equal(saved.tenantId, tenantA.id);
        assert.equal(saved.projectId, f.projectId);
        assert.equal(saved.dayRateCents, 45050);
        assert.equal(saved.kitFeeCents, 2525);
      });
      for (const value of ["suggested", "held", "booked", "cancelled", "paid", null, "invalid", "", 42, false, {}, []]) await t.test(method + " preserves booking-status behavior " + JSON.stringify(value), async () => {
        const f = await fixture(tenantA.id, "open", false);
        const saved = await savedResponse(await invoke(method, f, bodyFor(method, { bookingStatus: value })), method === "POST" ? 201 : 200);
        const allowed = ["suggested", "held", "booked", "cancelled", "paid"];
        const expected = value === null ? null : typeof value === "string" && allowed.includes(value) ? value : method === "POST" ? null : "booked";
        assert.equal(saved.bookingStatus, expected);
      });
    }

    await t.test("created-already-paid crew writes cents to its own payment ledger", async () => {
      const f = await fixture(tenantA.id, "open", false);
      const saved = await savedResponse(await invoke("POST", f, postBody({ bookingStatus: "paid" })), 201);
      const entries = await ledgerFor(saved.id);
      assert.equal(entries.length, 1);
      assert.equal(entries[0].projectId, f.projectId);
      assert.equal(entries[0].tenantId, tenantA.id);
      assert.equal(entries[0].projectCrewId, saved.id);
      assert.equal(entries[0].lifecycleStage, "paid");
      assert.equal(entries[0].amountCents, 47575);
      assert.equal(entries[0].voidedAt, null);
    });
    for (const state of ["open", "wrap", "closed"] as const) await t.test(state + " project records payment and post-paid rate correction without a new closure lock", async () => {
      const f = await fixture(tenantA.id, state, false);
      assert.equal((await ledgerFor(f.crewId)).length, 0);
      await savedResponse(await invoke("PATCH", f, { bookingStatus: "paid" }), 200);
      const paid = await ledgerFor(f.crewId);
      assert.equal(paid.length, 1);
      assert.equal(paid[0].amountCents, 47575);
      assert.equal(paid[0].voidedAt, null);
      await savedResponse(await invoke("PATCH", f, { dayRate: "500.75", kitFee: "50.25" }), 200);
      const corrected = await ledgerFor(f.crewId);
      assert.equal(corrected.length, 1, "correction must update, not duplicate, the paid source");
      assert.equal(corrected[0].id, paid[0].id);
      assert.equal(corrected[0].amountCents, 55100);
      assert.equal(corrected[0].projectId, f.projectId);
      assert.equal(corrected[0].lifecycleStage, "paid");
      assert.equal(corrected[0].voidedAt, null);
    });
    await t.test("unmarking paid voids the existing ledger row and remarking reuses it", async () => {
      const f = await fixture();
      const before = await ledgerFor(f.crewId);
      assert.equal(before.length, 1);
      await savedResponse(await invoke("PATCH", f, { bookingStatus: "booked" }), 200);
      const voided = await ledgerFor(f.crewId);
      assert.equal(voided.length, 1);
      assert.equal(voided[0].id, before[0].id);
      assert.ok(voided[0].voidedAt);
      assert.equal(voided[0].amountCents, 47575);
      await savedResponse(await invoke("PATCH", f, { bookingStatus: "paid" }), 200);
      const restored = await ledgerFor(f.crewId);
      assert.equal(restored.length, 1);
      assert.equal(restored[0].id, before[0].id);
      assert.equal(restored[0].voidedAt, null);
    });
    for (const rate of [null, 0] as const) await t.test("paid creation preserves missing-vs-zero rates " + JSON.stringify(rate), async () => {
      const f = await fixture(tenantA.id, "open", false);
      const saved = await savedResponse(await invoke("POST", f, postBody({ dayRate: rate, kitFee: null, bookingStatus: "paid" })), 201);
      assert.equal(saved.dayRateCents, rate);
      assert.equal(saved.bookingStatus, "paid");
      assert.equal((await ledgerFor(saved.id)).length, 0);
    });
  } finally {
    try { await disconnect(); } finally {
      await db.stop();
      t.diagnostic("native crew checker cleanup: removed " + db.databaseName);
    }
  }
});

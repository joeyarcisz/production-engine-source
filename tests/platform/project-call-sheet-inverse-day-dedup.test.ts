import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { formatAdminDateIso } from "../../lib/dates";
import { getTenant, withTenant } from "../../lib/tenant-context";
import { applyTenantScope } from "../../lib/tenant-scope";

type Mapper = typeof import("../../lib/call-sheet-days");
type Row = Record<string, unknown>;
type Sheet = Row & {
  id: string;
  tenantId: string;
  projectId: string;
  scheduleDayId: string | null;
  shootDate: Date;
  callTime: string | null;
  wrapTime: string | null;
  locationName: string | null;
  locationAddress: string | null;
  locationId: string | null;
  status: string;
};
type Day = Row & {
  id: string;
  tenantId: string;
  projectId: string;
  date: Date;
  startTime: string | null;
  wrapTime: string | null;
  locationName: string | null;
  locationAddress: string | null;
  locationId: string | null;
  callSheet: Sheet | null;
  shootDaySchedule: { callSheetId: string | null } | null;
};
type Fixture = { scheduleDays: Day[]; callSheets: Sheet[] };
type Query = { model: string; raw: Row; scoped: Row; returnedIds: string[] };

const tenantId = "inverse-day-tenant";
const projectId = "inverse-day-project";
const sourceRoot = process.env.PE_CALL_SHEET_DAY_TEST_SOURCE_ROOT ?? process.cwd();
const sourceFile = path.join(sourceRoot, "lib/call-sheet-days.ts");
const { outputText } = ts.transpileModule(readFileSync(sourceFile, "utf8"), {
  fileName: sourceFile,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function record(value: unknown, description: string): Row {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value), description);
  return value as Row;
}

function sheet(overrides: Partial<Sheet> = {}): Sheet {
  return {
    id: "call-oct20", tenantId, projectId, scheduleDayId: null,
    shootDate: new Date("2026-10-20T12:00:00Z"),
    callTime: "07:30", wrapTime: null, locationName: "Call sheet location",
    locationAddress: null, locationId: null, status: "DRAFT", ...overrides,
  };
}

function day(overrides: Partial<Day> = {}): Day {
  return {
    id: "day-oct20", tenantId, projectId, date: new Date("2026-10-20T12:00:00Z"),
    startTime: "08:00", wrapTime: "18:00", locationName: "Schedule location",
    locationAddress: "Schedule address", locationId: "schedule-location",
    callSheet: null, shootDaySchedule: null, ...overrides,
  };
}

function twoDayFixture(overrides: Partial<Sheet> = {}): Fixture {
  const septemberSheet = sheet({
    id: "sheet-sep10", scheduleDayId: "day-sep10", shootDate: new Date("2026-09-10T12:00:00Z"),
  });
  const octoberSheet = sheet(overrides);
  return {
    scheduleDays: [
      day({ id: "day-sep10", date: septemberSheet.shootDate, callSheet: septemberSheet }),
      day({ shootDaySchedule: { callSheetId: octoberSheet.id } }),
    ],
    callSheets: [septemberSheet, octoberSheet],
  };
}

/** A small read-only Prisma seam: apply the real tenant transform, filter raw
 * rows, and honor the requested projection. In particular, a fixture's inverse
 * link is invisible unless the real mapper selects it. Unexpected operators,
 * delegates, imports, or writes fail instead of reaching a database/provider. */
function matchesWhere(row: Row, where: unknown): boolean {
  return Object.entries(record(where, "findMany must supply a where object")).every(([key, value]) => {
    if (key === "AND" || key === "OR") {
      const clauses = Array.isArray(value) ? value : [value];
      return key === "AND"
        ? clauses.every((clause) => matchesWhere(row, clause))
        : clauses.some((clause) => matchesWhere(row, clause));
    }
    if (value !== null && typeof value === "object") {
      const condition = record(value, `unsupported condition for ${key}`);
      assert.deepEqual(Object.keys(condition), ["in"], `unsupported operator for ${key}`);
      assert.ok(Array.isArray(condition.in));
      return condition.in.includes(row[key]);
    }
    return row[key] === value;
  });
}

function projectSelect(row: Row, select: unknown): Row {
  return Object.fromEntries(Object.entries(record(select, "findMany must preserve explicit select")).flatMap(([key, selection]) => {
    if (!selection) return [];
    assert.ok(Object.hasOwn(row, key), `fixture does not implement selected field ${key}`);
    const value = row[key];
    if (selection === true || value === null) return [[key, structuredClone(value)]];
    const nested = record(selection, `invalid select for ${key}`).select;
    return [[key, projectSelect(record(value, `invalid relation ${key}`), nested)]];
  }));
}

function harness(fixture: Fixture) {
  const queries: Query[] = [];
  const data: Record<string, Row[]> = {
    ScheduleDay: structuredClone(fixture.scheduleDays),
    CallSheet: structuredClone(fixture.callSheets),
  };
  const before = structuredClone(data);
  const delegates = new Map<string, unknown>();
  for (const [delegate, model] of [["scheduleDay", "ScheduleDay"], ["callSheet", "CallSheet"]]) {
    delegates.set(delegate, new Proxy({}, {
      get(_target, operation) {
        assert.equal(operation, "findMany", `${model}.${String(operation)} is outside this read-only mapper`);
        return async (raw: Row) => {
          const scoped = applyTenantScope({ model, operation: "findMany", args: raw }, getTenant());
          const rows = data[model].filter((row) => matchesWhere(row, scoped.where));
          const order = record(raw.orderBy, `${model} must order its read`);
          const [orderField, direction] = Object.entries(order)[0];
          assert.equal(direction, "asc");
          rows.sort((a, b) => (a[orderField] as Date).getTime() - (b[orderField] as Date).getTime());
          queries.push({ model, raw: structuredClone(raw), scoped: structuredClone(scoped), returnedIds: rows.map((row) => String(row.id)) });
          return rows.map((row) => projectSelect(row, raw.select));
        };
      },
    }));
  }
  const prisma = new Proxy({}, {
    get(_target, delegate) {
      assert.ok(typeof delegate === "string" && delegates.has(delegate), `unexpected Prisma delegate ${String(delegate)}`);
      return delegates.get(delegate);
    },
  });
  const exports: Partial<Mapper> = {};
  new Function("require", "exports", outputText)((id: string) => {
    if (id === "@/lib/prisma") return { prisma };
    if (id === "@/lib/dates") return { formatAdminDateIso };
    throw new Error(`Unexpected mapper dependency ${id}`);
  }, exports);
  assert.equal(typeof exports.getProjectShootDays, "function");
  const mapper = exports as Mapper;
  return {
    mapper, queries,
    async run() {
      return withTenant({ tenantId, timezone: "America/Chicago", writable: false }, async () => {
        const days = await mapper.getProjectShootDays(projectId);
        assert.deepEqual(data, before, "the mapper must not mutate stored rows");
        assert.equal(queries.length, 2, "read the project's days and scoped orphan sheets");
        for (const query of queries) {
          const where = record(query.raw.where, "project where");
          const select = record(query.raw.select, "explicit select");
          assert.equal(where.projectId, projectId);
          assert.equal(select.id, true);
          const clauses = record(query.scoped.where, "tenant-scoped where").AND;
          assert.ok(Array.isArray(clauses) && clauses.some((clause) => record(clause, "scope clause").tenantId === tenantId));
          if (query.model === "ScheduleDay") {
            assert.equal(select.date, true);
            assert.equal(record(record(select.callSheet, "canonical relation").select, "canonical select").id, true);
          } else {
            assert.equal(where.scheduleDayId, null, "only orphan sheets may supply inverse attachments");
            assert.equal(select.shootDate, true);
          }
        }
        return days;
      });
    },
  };
}

test("Sep 10 plus an explicitly attached Oct 20 orphan renders 2 of 2 without a phantom advance day", async () => {
  const { mapper, run, queries } = harness(twoDayFixture());
  const days = await run();
  const label = mapper.shootDayLabel(days, "call-oct20");
  assert.equal(label, "2 of 2", `actual Sep 10 + Oct 20 example rendered ${label}; mapped keys: ${days.map((d) => d.key).join(", ")}`);
  assert.deepEqual(days.map((d) => d.key), ["day-sep10", "day-oct20"]);
  const october = mapper.findShootDayForCallSheet(days, "call-oct20");
  assert.deepEqual(october, {
    key: "day-oct20", dayNumber: 2, date: new Date("2026-10-20T12:00:00Z"), dateKey: "2026-10-20",
    scheduleDayId: "day-oct20", callSheetId: "call-oct20", callTime: "07:30", wrapTime: "18:00",
    locationName: "Call sheet location", locationAddress: "Schedule address", locationId: "schedule-location", callSheetStatus: "DRAFT",
  });
  assert.equal(mapper.shootDayLabel(days, "sheet-sep10"), "1 of 2");
  assert.deepEqual(mapper.daysAfter(days, 1), [october]);
  assert.deepEqual(mapper.daysAfter(days, october.dayNumber), []);
  const selection = record(queries.find((query) => query.model === "ScheduleDay")?.raw.select, "schedule select");
  const inverse = selection.shootDaySchedule;
  assert.ok(inverse === true || record(record(inverse, "inverse relation").select, "inverse select").callSheetId === true,
    "the real ScheduleDay query must select its inverse call-sheet ID");
});

test("an explicit inverse uses shootDayKey equality in the tenant zone, not UTC date or timestamp equality", async () => {
  const fixture = twoDayFixture({ shootDate: new Date("2026-10-21T00:00:00Z") });
  const { mapper, run } = harness(fixture);
  await withTenant({ tenantId, timezone: "America/Chicago" }, () => {
    assert.equal(mapper.shootDayKey(fixture.scheduleDays[1].date), "2026-10-20");
    assert.equal(mapper.shootDayKey(fixture.callSheets[1].shootDate), "2026-10-20");
  });
  const days = await run();
  assert.equal(mapper.shootDayLabel(days, "call-oct20"), "2 of 2");
  const mapped = mapper.findShootDayForCallSheet(days, "call-oct20");
  assert.equal(mapped?.key, "day-oct20");
  assert.equal(mapped?.date.toISOString(), "2026-10-20T12:00:00.000Z", "retain the schedule day's date");
  assert.deepEqual(mapper.daysAfter(days, 2), []);
});

test("different tenant calendar dates remain separate even with an explicit inverse ID", async () => {
  for (const shootDate of ["2026-10-21T12:00:00Z", "2026-10-20T00:00:00Z"]) {
    const { mapper, run } = harness(twoDayFixture({ shootDate: new Date(shootDate) }));
    const days = await run();
    assert.equal(days.length, 3, shootDate);
    const schedule = days.find((d) => d.key === "day-oct20");
    assert.equal(schedule?.callSheetId, null);
    assert.equal(schedule?.callTime, "08:00");
    const orphan = mapper.findShootDayForCallSheet(days, "call-oct20");
    assert.equal(orphan?.key, "call-oct20");
    assert.equal(orphan?.scheduleDayId, null);
    assert.equal(orphan?.date.toISOString(), new Date(shootDate).toISOString());
    assert.notEqual(orphan?.dateKey, schedule?.dateKey, "same UTC date is insufficient when tenant calendar dates differ");
  }
});

test("ordinary same-date and later orphan sheets, orphan-only projects, and empty projects retain their existing rows", async () => {
  const fixture = twoDayFixture();
  fixture.scheduleDays[1].shootDaySchedule = null;
  fixture.callSheets.push(sheet({ id: "later-orphan", shootDate: new Date("2026-10-22T12:00:00Z") }));
  const ordinary = harness(fixture);
  const days = await ordinary.run();
  assert.deepEqual(days.map((d) => d.key), ["day-sep10", "call-oct20", "day-oct20", "later-orphan"]);
  assert.equal(ordinary.mapper.shootDayLabel(days, "call-oct20"), "2 of 4", "same date alone must not merge rows");
  assert.equal(ordinary.mapper.shootDayLabel(days, "unknown"), null);
  const only = harness({ scheduleDays: [], callSheets: fixture.callSheets.slice(1) });
  const orphanDays = await only.run();
  assert.deepEqual(orphanDays.map((d) => d.key), ["call-oct20", "later-orphan"]);
  assert.ok(orphanDays.every((d) => d.scheduleDayId === null));
  assert.equal(only.mapper.shootDayLabel(orphanDays, "later-orphan"), "2 of 2");
  assert.deepEqual(await harness({ scheduleDays: [], callSheets: [] }).run(), []);
});

test("two distinct schedule days on the same date retain their identities and stable order", async () => {
  const first = sheet({ id: "canonical-a", scheduleDayId: "day-a" });
  const second = sheet({ id: "canonical-z", scheduleDayId: "day-z" });
  const { mapper, run } = harness({
    scheduleDays: [day({ id: "day-z", callSheet: second }), day({ id: "day-a", callSheet: first })],
    callSheets: [second, first],
  });
  const days = await run();
  assert.deepEqual(days.map((d) => [d.key, d.dayNumber, d.callSheetId]), [["day-a", 1, "canonical-a"], ["day-z", 2, "canonical-z"]]);
  assert.equal(mapper.shootDayLabel(days, "canonical-z"), "2 of 2");
  assert.deepEqual(mapper.daysAfter(days, 1), [days[1]]);
});

test("an existing canonical sheet wins and the conflicting inverse orphan remains its own row", async () => {
  const fixture = twoDayFixture();
  const canonical = sheet({
    id: "canonical-oct20", scheduleDayId: "day-oct20", callTime: "06:00", wrapTime: "17:00",
    locationName: "Canonical location", locationAddress: "Canonical address", locationId: "canonical-location", status: "SENT",
  });
  fixture.scheduleDays[1].callSheet = canonical;
  fixture.callSheets.push(canonical);
  const { mapper, run } = harness(fixture);
  const days = await run();
  assert.equal(days.length, 3);
  const mapped = mapper.findShootDayForCallSheet(days, canonical.id);
  assert.deepEqual(mapped, {
    key: "day-oct20", dayNumber: 3, date: canonical.shootDate, dateKey: "2026-10-20",
    scheduleDayId: "day-oct20", callSheetId: canonical.id,
    callTime: "06:00", wrapTime: "17:00", locationName: "Canonical location",
    locationAddress: "Canonical address", locationId: "canonical-location", callSheetStatus: "SENT",
  });
  const orphan = mapper.findShootDayForCallSheet(days, "call-oct20");
  assert.equal(orphan?.key, "call-oct20");
  assert.equal(orphan?.scheduleDayId, null);
  assert.equal(orphan?.callTime, "07:30");
});

test("missing, foreign, other-project, and non-orphan IDs cannot supply an inverse sheet or cause date-only merging", async () => {
  const references = [null, "missing-sheet", "foreign-sheet", "other-project-sheet", "already-canonical-sheet"];
  for (const callSheetId of references) {
    const fixture = twoDayFixture();
    fixture.scheduleDays[1].shootDaySchedule = { callSheetId };
    fixture.callSheets.push(
      sheet({ id: "foreign-sheet", tenantId: "foreign-tenant" }),
      sheet({ id: "other-project-sheet", projectId: "other-project" }),
      sheet({ id: "already-canonical-sheet", scheduleDayId: "day-sep10" }),
    );
    fixture.scheduleDays.push(
      day({ id: "foreign-day", tenantId: "foreign-tenant" }),
      day({ id: "other-project-day", projectId: "other-project" }),
    );
    const { mapper, run, queries } = harness(fixture);
    const days = await run();
    assert.deepEqual(days.map((d) => d.key), ["day-sep10", "call-oct20", "day-oct20"], String(callSheetId));
    assert.equal(days.find((d) => d.key === "day-oct20")?.callSheetId, null);
    assert.equal(mapper.findShootDayForCallSheet(days, "call-oct20")?.scheduleDayId, null);
    assert.deepEqual(queries.find((query) => query.model === "ScheduleDay")?.returnedIds, ["day-sep10", "day-oct20"]);
    assert.deepEqual(queries.find((query) => query.model === "CallSheet")?.returnedIds, ["call-oct20"]);
    assert.equal(mapper.findShootDayForCallSheet(days, "foreign-sheet"), null);
  }
  await assert.rejects(harness(twoDayFixture()).mapper.getProjectShootDays(projectId), /outside a tenant scope/);
});

test("editor, print preview, and crew token view consume the shared scoped day mapper and advance schedule", () => {
  const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
  const print = read("lib/call-sheet-print.tsx");
  assert.match(print, /getProjectShootDays,[\s\S]*?findShootDayForCallSheet,[\s\S]*?shootDayLabel,[\s\S]*?daysAfter,[\s\S]*?import\("@\/lib\/call-sheet-days"\)/);
  assert.match(print, /getProjectShootDays\(callSheet\.project\.id\)/);
  assert.match(print, /findShootDayForCallSheet\(shootDays, callSheet\.id\)/);
  assert.match(print, /shootDayLabel\(shootDays, callSheet\.id\)/);
  assert.match(print, /daysAfter\(shootDays, currentDay\.dayNumber\)\.map/);
  assert.match(print, /withTenant\(\{ tenantId, timezone: timeZone \}, \(\) =>\s*CallSheetPrintBodyInner/);
  const editor = read("app/app/production/projects/[id]/callsheets/[callSheetId]/page.tsx");
  assert.match(editor, /getProjectShootDays\(callSheet\.projectId\)/);
  assert.match(editor, /findShootDayForCallSheet\(shootDays, callSheet\.id\)/);
  assert.match(editor, /day: currentShootDay\.dayNumber, total: shootDays\.length/);
  for (const file of ["app/app/production/callsheets/[id]/preview/page.tsx", "app/cs/[token]/page.tsx"]) {
    const source = read(file);
    assert.match(source, /CallSheetPrintBody[\s\S]*?from "@\/lib\/call-sheet-print"/);
    assert.match(source, /<CallSheetPrintBody\s+callSheet=\{callSheet\}/);
  }
  assert.match(read("app/cs/[token]/page.tsx"), /withTenant\(\{ tenantId: resolved\.tenantId \}/);
});

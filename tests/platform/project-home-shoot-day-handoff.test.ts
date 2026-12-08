import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { isValidElement, type ReactNode } from "react";
import ts from "typescript";
import * as dates from "../../lib/dates";
import { getTenant, withTenant } from "../../lib/tenant-context";
import { projectSetupNextAction } from "../../lib/project-setup-next-action";
import type { ProjectShootDay } from "../../lib/call-sheet-days";

const runtimeRequire = createRequire(import.meta.url);
const projectId = "project-home-handoff-fixture";
const tenantId = "project-home-handoff-tenant";
const base = `/app/production/projects/${projectId}`;
const instant = "2026-09-09T02:00:00.000Z";
const pagePath = "app/app/production/projects/[id]/book/page.tsx";

function callSheet(id: string, day = "2026-09-08", status = "draft") {
  return {
    id, shootDate: new Date(`${day}T12:00:00Z`), status,
    callTime: "08:00", wrapTime: "18:00", locationName: "Fixture studio",
    locationAddress: null, locationId: null,
  };
}
type SheetRow = ReturnType<typeof callSheet>;
function scheduleDay(id: string, day = "2026-09-08", sheet: SheetRow | null = null) {
  return {
    id, date: new Date(`${day}T12:00:00Z`), startTime: "08:00", wrapTime: "18:00",
    locationName: "Fixture stage", locationAddress: null, locationId: null,
    shootDaySchedule: null as { callSheetId: string } | null, callSheet: sheet,
  };
}
type DayRow = ReturnType<typeof scheduleDay>;
function projectFixture(days: DayRow[], orphanSheets: SheetRow[]) {
  return {
    id: projectId, tenantId, name: "Project home handoff fixture", phase: "pre_pro", deletedAt: null,
    description: "A saved commercial brief" as string | null, deliverableNotes: null, notes: null,
    clientName: null, startDate: null, endDate: null,
    createdAt: new Date("2026-09-01T12:00:00Z"), budgetLowCents: null, budgetHighCents: null,
    projectEquipments: [], productionBudgets: [], projectLocations: [], projectCrew: [],
    shotLists: [], referenceItems: [], cinematographyPlans: [],
    scheduleDays: days.map((day) => ({ ...day, crewAssignments: [], equipmentAssignments: [] })),
    callSheets: [...days.flatMap((day) => day.callSheet ? [day.callSheet] : []), ...orphanSheets],
    briefs: [] as Array<{
      id: string; title: string; clientName: null; contact: null; targetStartDate: null;
      targetEndDate: null; budgetHintCents: null; updatedAt: Date; scopeCorrectionAt: null;
    }>,
  };
}
type ProjectRow = ReturnType<typeof projectFixture>;
type Snapshot = {
  nextAction: ReturnType<typeof projectSetupNextAction>;
  generatedAt: Date;
  project: { id: string };
  documentsCount: number | null;
  castCount: number | null;
  briefSnapshot: { briefId: string } | null;
};

function compileModule(relative: string, scopedRequire: (id: string) => unknown, clock: DateConstructor = Date) {
  const file = path.join(process.cwd(), relative);
  const output = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  }).outputText;
  const exports: Record<string, unknown> = {};
  // Every dependency is explicit. Evaluating the page cannot load inherited
  // provider settings, an actual Prisma client, or an unlisted integration.
  new Function("require", "exports", "Date", "process", "fetch", output)(
    scopedRequire, exports, clock, { env: {} }, () => assert.fail("server page tests must not access the network"),
  );
  return exports;
}

/** Execute the actual server page and canonical day resolver. Only I/O,
 * authentication, unrelated budget conversion, and the view boundary are
 * seams. The setup helper, date formatting, and tenant context run unchanged. */
async function renderPage(options: {
  days?: DayRow[]; orphanSheets?: SheetRow[]; project?: Partial<ProjectRow>;
  timezone?: string; failDayLookup?: boolean; failProjectRead?: boolean; signedIn?: boolean;
} = {}) {
  const days = options.days ?? [];
  const orphanSheets = options.orphanSheets ?? [];
  const project = { ...projectFixture(days, orphanSheets), ...options.project };
  const before = structuredClone({ project, days, orphanSheets });
  const timezone = options.timezone ?? "America/Chicago";
  const tenant = { tenantId, userId: "viewer-fixture", role: "VIEWER", accessibleProjectIds: [projectId], writable: false, timezone };
  const queries: string[] = [];
  const unexpectedAccess: string[] = [];
  const errors: unknown[] = [];
  let scopeEntries = 0;
  let canonicalCalls = 0;
  let clockReads = 0;
  const queryFailure = new Error("Synthetic shoot-day lookup failure");
  function assertScope() {
    assert.deepEqual(getTenant(), tenant, "all project reads must retain the authenticated tenant, project access, and timezone");
  }
  function readOnlyModel(name: string, methods: Record<string, unknown>) {
    return new Proxy(methods, {
      get(target, property) {
        if (Object.hasOwn(target, property)) return target[property as string];
        unexpectedAccess.push(`${name}.${String(property)}`);
        assert.fail(`unexpected database operation: ${unexpectedAccess.at(-1)}`);
      },
    });
  }
  const readMany = (name: string, rows: unknown[]) => async (args: { where: { projectId: string } }) => {
    assertScope(); assert.equal(args.where.projectId, projectId); queries.push(name);
    return rows;
  };
  const readCount = (name: string, count: number) => async (args: { where: { projectId: string } }) => {
    assertScope(); assert.equal(args.where.projectId, projectId); queries.push(name);
    return count;
  };
  const readFirst = (name: string, row: unknown) => async (args: { where: { projectId: string } }) => {
    assertScope(); assert.equal(args.where.projectId, projectId); queries.push(name);
    return row;
  };
  const prisma = readOnlyModel("prisma", {
    permit: readOnlyModel("permit", { findMany: readMany("permit.findMany", []) }),
    estimate: readOnlyModel("estimate", { findMany: readMany("estimate.findMany", []) }),
    document: readOnlyModel("document", { count: readCount("document.count", 2) }),
    projectCast: readOnlyModel("projectCast", { count: readCount("projectCast.count", 3) }),
    // The book page's Treatment/Safety/Deliverables/Wrap block reads these
    // eight models unconditionally alongside the brand read below; each
    // returns an empty/null shape so the page's own null-handling renders
    // rather than the test's proxy tripping on an unstubbed model.
    treatment: readOnlyModel("treatment", { findFirst: readFirst("treatment.findFirst", null) }),
    safetyPlan: readOnlyModel("safetyPlan", { findFirst: readFirst("safetyPlan.findFirst", null) }),
    deliverable: readOnlyModel("deliverable", { findMany: readMany("deliverable.findMany", []) }),
    externalLink: readOnlyModel("externalLink", { findMany: readMany("externalLink.findMany", []) }),
    wrapPacket: readOnlyModel("wrapPacket", { findFirst: readFirst("wrapPacket.findFirst", null) }),
    openIssue: readOnlyModel("openIssue", { count: readCount("openIssue.count", 0) }),
    archiveRecord: readOnlyModel("archiveRecord", { count: readCount("archiveRecord.count", 0) }),
    learningCapture: readOnlyModel("learningCapture", { count: readCount("learningCapture.count", 0) }),
    scheduleDay: readOnlyModel("scheduleDay", {
      findMany: async (args: { where: { projectId: string } }) => {
        await readMany("scheduleDay.findMany", [])(args);
        if (options.failDayLookup) throw queryFailure;
        return days;
      },
    }),
    callSheet: readOnlyModel("callSheet", {
      findMany: async (args: { where: { projectId: string; scheduleDayId: null } }) => {
        assert.equal(args.where.scheduleDayId, null, "canonical orphan lookup must retain its null day filter");
        return readMany("callSheet.findMany", orphanSheets)(args);
      },
    }),
  });
  const canonical = compileModule("lib/call-sheet-days.ts", (id) => {
    if (id === "@/lib/prisma") return { prisma };
    assert.equal(id, "@/lib/dates", `unexpected canonical resolver dependency: ${id}`);
    return dates;
  }) as { getProjectShootDays: (id: string) => Promise<ProjectShootDay[]> };
  class PageClock extends Date {
    constructor(value?: string | number | Date) {
      super(value === undefined ? instant : value instanceof Date ? value.getTime() : value);
      if (value === undefined) clockReads++;
    }
    static now() { return new Date(instant).getTime(); }
  }
  const scopedRequire = (id: string): unknown => {
    if (id === "react/jsx-runtime") return runtimeRequire(id);
    if (id === "./ProductionBookView") return { __esModule: true, default: "production-book-view" };
    if (id === "@/lib/prisma") return { prisma };
    if (id === "@/lib/logger") return { logError: (_context: unknown, error: unknown) => { assertScope(); errors.push(error); } };
    if (id === "@/lib/dates") return dates;
    if (id === "@/lib/project-setup-next-action") return runtimeRequire(path.join(process.cwd(), "lib/project-setup-next-action"));
    if (id === "@/lib/project-engine/promote-handoff" || id === "@/lib/schedule-day-cost") return runtimeRequire(path.join(process.cwd(), id.slice(2)));
    if (id === "@/lib/production-book-loader") return {
      productionBookBudgetShape: (budget: unknown) => { assert.equal(budget, undefined); return null; },
      productionBookCinematographyShape: (plans: unknown[]) => { assert.deepEqual(plans, []); return []; },
    };
    if (id === "@/lib/tenant-branding") return {
      getWorkspaceBrand: async () => ({ companyName: "Test Studio", logoUrl: null }),
    };
    if (id === "@/lib/project-utils") return {
      getReadableProject: async (id: string, args: { where: { id: string } }) => {
        assertScope(); assert.equal(id, projectId); assert.equal(args.where.id, projectId); queries.push("getReadableProject");
        if (options.failProjectRead) throw new Error("Synthetic project read failure");
        return project;
      },
    };
    if (id === "@/lib/wrap-access") return compileModule("lib/wrap-access.ts", (dependency) => {
      if (dependency === "./prisma") return { prisma };
      if (dependency === "./project-phase") {
        return compileModule("lib/project-phase.ts", (inner) =>
          assert.fail(`unexpected project-phase dependency: ${inner}`));
      }
      assert.equal(dependency, "next/server", `unexpected wrap-access dependency: ${dependency}`);
      return runtimeRequire(dependency);
    });
    if (id === "@/lib/call-sheet-days") return {
      getProjectShootDays: async (id: string) => {
        assertScope(); assert.equal(id, projectId); canonicalCalls++;
        return canonical.getProjectShootDays(id);
      },
    };
    if (id === "@/lib/page-tenant") return {
      runPageInTenantScope: async <T,>(run: () => Promise<T>) => {
        scopeEntries++;
        return options.signedIn === false ? null : withTenant(tenant, run);
      },
    };
    if (id === "next/navigation") return {
      notFound: () => { throw new Error("Unexpected notFound"); },
      redirect: (url: string) => { assert.equal(queries.length, 0); throw new Error(`Redirect: ${url}`); },
    };
    assert.fail(`unexpected server page dependency: ${id}`);
  };
  const page = compileModule(pagePath, scopedRequire, PageClock as DateConstructor) as {
    default: (props: { params: Promise<{ id: string }> }) => Promise<ReactNode>;
  };
  const node = await page.default({ params: Promise.resolve({ id: projectId }) });
  assert.equal(scopeEntries, 1, "the page must enter its existing authenticated wrapper once");
  assert.deepEqual(unexpectedAccess, [], "a read-only project home must not attempt writes even if an error is caught");
  assert.deepEqual({ project, days, orphanSheets }, before, "a page read must not change source records or canonical ordering");
  assert.ok(isValidElement<{ snapshot: Snapshot }>(node));
  assert.equal(node.type, "production-book-view");
  assert.equal(node.props.snapshot.project.id, projectId);
  assert.ok(Object.hasOwn(node.props.snapshot, "nextAction"), "the server snapshot must carry the suggestion resolved inside tenant scope");
  assert.equal(node.props.snapshot.generatedAt.toISOString(), instant);
  assert.equal(clockReads, 1, "today and the snapshot must share one generatedAt instant");
  return { snapshot: node.props.snapshot, queries, canonicalCalls, errors, queryFailure };
}

test("the actual project home keeps today's call sheet through a workspace evening and respects another workspace's tomorrow", async () => {
  const days = [scheduleDay("today", "2026-09-08", callSheet("today-sheet")), scheduleDay("tomorrow", "2026-09-09", callSheet("tomorrow-sheet", "2026-09-09"))];
  for (const [timezone, expectedSheet] of [["America/Chicago", "today-sheet"], ["Asia/Tokyo", "tomorrow-sheet"]]) {
    const result = await renderPage({ days, timezone });
    assert.equal(result.snapshot.nextAction?.href, `${base}/callsheets/${expectedSheet}`);
    assert.equal(result.snapshot.nextAction?.label, "Continue call sheet");
    assert.equal(result.canonicalCalls, 1);
    assert.equal(result.queries.filter((query) => query === "scheduleDay.findMany").length, 1);
    assert.equal(result.queries.filter((query) => query === "callSheet.findMany").length, 1);
    assert.deepEqual(result.errors, []);
  }
});

test("an explicitly attached orphan uses the canonical call sheet instead of another sheet with the same date", async () => {
  const attached = callSheet("z-attached-sheet");
  const day = scheduleDay("a-scheduled-day");
  day.shootDaySchedule = { callSheetId: attached.id };
  const result = await renderPage({ days: [day], orphanSheets: [callSheet("b-unrelated-same-date"), attached] });
  assert.equal(result.snapshot.nextAction?.href, `${base}/callsheets/${attached.id}`);
  assert.match(JSON.stringify(result.snapshot.nextAction), /Day 1 of 2/);
  assert.deepEqual(result.errors, []);
});

test("an orphan call sheet triggers canonical lookup even when the project has no ScheduleDay rows", async () => {
  const result = await renderPage({ orphanSheets: [callSheet("orphan-sheet")] });
  assert.equal(result.canonicalCalls, 1);
  assert.equal(result.snapshot.nextAction?.href, `${base}/callsheets/orphan-sheet`);
  assert.equal(result.snapshot.nextAction?.label, "Continue call sheet");
  assert.match(JSON.stringify(result.snapshot.nextAction), /Day 1 of 1/);
});

test("a canonical day without a sheet opens its exact day; a reload reads the saved sheet status", async () => {
  const days = [scheduleDay("scheduled-day")];
  const first = await renderPage({ days });
  assert.equal(first.snapshot.nextAction?.href, `${base}/schedule/scheduled-day`);
  assert.equal(first.snapshot.nextAction?.label, "Plan shoot day");
  days[0].callSheet = callSheet("saved-sheet", "2026-09-08", "sent");
  const reloaded = await renderPage({ days });
  assert.equal(reloaded.snapshot.nextAction?.href, `${base}/callsheets/saved-sheet`);
  assert.equal(reloaded.snapshot.nextAction?.label, "Review call sheet");
  assert.match(reloaded.snapshot.nextAction?.reason ?? "", /status: sent/i);
  assert.doesNotMatch(reloaded.snapshot.nextAction?.reason ?? "", /delivered|ready to shoot|sent to/i);
});

test("a failed canonical lookup logs the failure and keeps the book with an unavailable schedule fallback", async () => {
  const result = await renderPage({ days: [scheduleDay("existing-day")], failDayLookup: true });
  assert.equal(result.canonicalCalls, 1);
  assert.deepEqual(result.errors, [result.queryFailure]);
  assert.equal(result.snapshot.documentsCount, 2);
  assert.equal(result.snapshot.castCount, 3);
  assert.equal(result.snapshot.nextAction?.href, `${base}?tab=schedule`);
  assert.match(result.snapshot.nextAction?.reason ?? "", /could not|unavailable/i);
  assert.doesNotMatch(result.snapshot.nextAction?.reason ?? "", /no shoot|first shoot|ready/i);
});

test("first-day and empty-brief suggestions avoid an unnecessary canonical lookup", async () => {
  for (const [project, expectedLabel] of [
    [{}, "Plan first shoot day"],
    [{ description: " \n ", scheduleDays: [scheduleDay("existing-day")].map((day) => ({ ...day, crewAssignments: [], equipmentAssignments: [] })) }, "Add project brief"],
  ] as const) {
    const result = await renderPage({ project, failDayLookup: true });
    assert.equal(result.snapshot.nextAction?.label, expectedLabel);
    assert.equal(result.canonicalCalls, 0);
    assert.equal(result.queries.some((query) => query === "scheduleDay.findMany" || query === "callSheet.findMany"), false);
    assert.deepEqual(result.errors, []);
  }
});

test("a real promoted brief snapshot is sufficient to resume existing shoot-day work", async () => {
  const result = await renderPage({
    days: [scheduleDay("snapshot-day", "2026-09-08", callSheet("snapshot-sheet"))],
    project: { description: null, briefs: [{
      id: "origin-brief", title: "Project home handoff fixture", clientName: null, contact: null,
      targetStartDate: null, targetEndDate: null, budgetHintCents: null,
      updatedAt: new Date("2026-09-01T12:00:00Z"), scopeCorrectionAt: null,
    }] },
  });
  assert.equal(result.snapshot.briefSnapshot?.briefId, "origin-brief");
  assert.equal(result.canonicalCalls, 1);
  assert.equal(result.snapshot.nextAction?.href, `${base}/callsheets/snapshot-sheet`);
});

test("excluded phases neither query canonical days nor render an early setup suggestion", async () => {
  for (const phase of ["shoot", "post", "wrap", "closed", "unknown"]) {
    const result = await renderPage({ days: [scheduleDay("existing-day")], project: { phase }, failDayLookup: true });
    assert.equal(result.snapshot.nextAction, null, phase);
    assert.equal(result.canonicalCalls, 0, phase);
    assert.equal(result.queries.some((query) => query === "scheduleDay.findMany" || query === "callSheet.findMany"), false, phase);
    assert.deepEqual(result.errors, []);
  }
});

test("the extra lookup fallback does not swallow the existing project's read failure or unauthenticated redirect", async () => {
  await assert.rejects(renderPage({ failProjectRead: true }), /Synthetic project read failure/);
  await assert.rejects(renderPage({ signedIn: false }), /Redirect: \/sign-in/);
});

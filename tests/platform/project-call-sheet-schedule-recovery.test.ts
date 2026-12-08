import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import ts from "typescript";
import type { CallSheetDetail, CallSheetSummary, LocationOption, PrintableScheduleBlock } from "../../lib/production-types";

const directory = "app/app/production/projects/[id]/callsheets/[callSheetId]";
const sourceRoot = process.env.PE_CALL_SHEET_SCHEDULE_TEST_SOURCE_ROOT ?? process.cwd();
const runtimeRequire = createRequire(import.meta.url);
const projectId = "schedule-recovery-project";
const tenantId = "schedule-recovery-tenant";
type ScheduleSummary = { id: string; scheduleDayId: string };
type AttachedSchedule = ScheduleSummary & {
  projectId: string; tenantId: string; callSheetId: string;
  blocks: Array<Omit<PrintableScheduleBlock, "locationName"> & { track: "PRODUCTION" | "TALENT"; location: { name: string } | null }>;
};
type CallSheetRecord = Omit<CallSheetDetail, "project" | "shootDate" | "createdAt" | "updatedAt" | "weatherFetchedAt" | "lastSentAt"> & {
  tenantId: string; project: { id: string; name: string; projectCrew: [] };
  shootDate: Date; createdAt: Date; updatedAt: Date; weatherFetchedAt: Date | null; lastSentAt: Date | null;
  scheduleDay: { equipmentAssignments: []; crewAssignments: [] } | null; shootDaySchedule: AttachedSchedule | null;
};
type PageProps = {
  callSheet: CallSheetDetail; shootDaySchedule: ScheduleSummary | null;
  locations: LocationOption[]; siblingCallSheets: CallSheetSummary[];
};
type Upsert = {
  where: { scheduleDayId: string }; update: { callSheetId: string };
  create: { tenantId: string; projectId: string; scheduleDayId: string; callSheetId: string; title: string };
};
type ElementProps = {
  children?: ReactNode; href?: string; scheduleId?: string; scheduleDayId?: string; projectId?: string;
};
type Element = ReactElement<ElementProps>;

function fixture(canonicalDayId: string | null, attached: boolean): CallSheetRecord {
  const id = "existing-call-sheet";
  return {
    id, tenantId, projectId, project: { id: projectId, name: "Schedule recovery fixture", projectCrew: [] },
    shootDate: new Date("2026-10-20T12:00:00Z"), callTime: "08:00", wrapTime: "18:00", status: "draft",
    locationId: null, locationName: "Original stage", locationAddress: "100 Draft Street", parkingNotes: null,
    scheduleDayId: canonicalDayId, scheduleDay: canonicalDayId ? { equipmentAssignments: [], crewAssignments: [] } : null,
    hospitalName: null, hospitalAddress: null, hospitalPhone: null, hospitalDistance: null,
    weatherSummary: null, weatherTemp: null, sunrise: null, sunset: null,
    generalNotes: "Keep the call sheet notes", specialInstructions: "Keep these instructions",
    equipmentCamera: null, equipmentLighting: null, equipmentGrip: null, equipmentSpecialty: null,
    equipmentArriving: null, equipmentReturning: null, equipmentNotes: null,
    weatherMorningSummary: null, weatherMorningTemp: null, weatherEveningSummary: null, weatherEveningTemp: null,
    weatherFetchedAt: null, lastSentAt: null, sentCount: 0, crewCalls: [],
    createdAt: new Date("2026-09-03T00:00:00Z"), updatedAt: new Date("2026-09-03T01:00:00Z"),
    shootDaySchedule: attached ? {
      id: "attached-schedule", scheduleDayId: "attached-day", projectId, tenantId, callSheetId: id,
      blocks: [
        { id: "production-block", track: "PRODUCTION", blockType: "CUSTOM", startTime: "08:00", endTime: "09:00", title: "Existing production event", description: null, location: { name: "Run-of-day stage" } },
        { id: "talent-block", track: "TALENT", blockType: "HMU", startTime: "07:00", endTime: "08:00", title: "Talent preparation", description: null, location: null },
      ],
    } : null,
  };
}
function compile(source: string, fileName: string): string {
  return ts.transpileModule(source, {
    fileName,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
}
function declaration(relative: string, name: string, root = sourceRoot): string {
  const file = path.join(root, relative);
  const parsed = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const node = parsed.statements.find((item) => ts.isFunctionDeclaration(item) && item.name?.text === name);
  assert.ok(node, `${name} must exist in its current component`);
  return node.getText(parsed);
}
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<ElementProps>(node) ? [node, ...elements(node.props.children)] : [];
}
function textContent(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join(" ");
  return isValidElement<ElementProps>(node) ? textContent(node.props.children) : "";
}

/** Execute the actual scoped server page. Database access, Next navigation,
 * tenant entry, unrelated day-strip lookup and the client boundary are seams.
 * The page's schedule selection and serialization execute unchanged. */
async function renderPage(record: CallSheetRecord) {
  const before = structuredClone(record);
  const upserts: Upsert[] = [];
  let scopeEntries = 0;
  const prisma = {
    callSheet: {
      async findFirst(args: { where: { id: string } }) { assert.equal(args.where.id, record.id); return record; },
      async findMany(args: { where: { projectId: string } }) { assert.equal(args.where.projectId, projectId); return [record]; },
    },
    projectLocation: { async findMany(args: { where: { projectId: string } }) { assert.equal(args.where.projectId, projectId); return []; } },
    tenantConfig: { async findFirst() { return { ianaTimezone: "America/Chicago" }; } },
    shootDaySchedule: { async upsert(args: Upsert) { upserts.push(structuredClone(args)); return { id: "canonical-day-schedule" }; } },
  };
  const scopedRequire = (id: string): unknown => {
    if (id === "@/lib/prisma") return { prisma };
    if (id === "@/lib/call-sheet-editor-roster") return runtimeRequire(path.join(sourceRoot, "lib/call-sheet-editor-roster"));
    if (id === "@/lib/tenant-context") return { requireTenant: () => ({ tenantId }) };
    if (id === "@/lib/page-tenant") return { runPageInTenantScope: async <T,>(run: () => Promise<T>) => { scopeEntries++; return run(); } };
    if (id === "next/navigation") return {
      notFound: () => { throw new Error("Unexpected notFound"); },
      redirect: (url: string) => { throw new Error(`Unexpected redirect: ${url}`); },
    };
    if (id === "@/lib/call-sheet-days") return {
      getProjectShootDays: async (id: string) => { assert.equal(id, projectId); return []; },
      findShootDayForCallSheet: () => null,
    };
    if (id === "./CallSheetDetailClient") return { __esModule: true, default: "call-sheet-client" };
    assert.equal(id, "react/jsx-runtime", `unexpected server-page dependency: ${id}`);
    return runtimeRequire(id);
  };
  const file = path.join(sourceRoot, directory, "page.tsx");
  const exports: { default?: (props: { params: Promise<{ id: string; callSheetId: string }> }) => Promise<ReactNode> } = {};
  // Never consult inherited provider settings while evaluating the page.
  new Function("require", "exports", "process", compile(readFileSync(file, "utf8"), file))(scopedRequire, exports, { env: {} });
  assert.ok(exports.default);
  const node = await exports.default({ params: Promise.resolve({ id: projectId, callSheetId: record.id }) });
  assert.equal(scopeEntries, 1); assert.ok(isValidElement<PageProps>(node)); assert.equal(node.type, "call-sheet-client");
  assert.deepEqual(record, before, "display must not change either attachment or call-sheet fields");
  assert.equal(node.props.callSheet.scheduleDayId, record.scheduleDayId);
  assert.equal(node.props.callSheet.shootDate, record.shootDate.toISOString());
  assert.equal(node.props.callSheet.generalNotes, record.generalNotes);
  assert.equal(node.props.callSheet.specialInstructions, record.specialInstructions);
  return { props: node.props, upserts };
}

/** Parse only to locate current declarations, then execute their TSX. Keeping
 * ScheduleSection independent of the rest of its module permits concurrent
 * Save Draft work without freezing or mocking that unrelated implementation. */
function renderScheduleSection(props: PageProps): ReactNode {
  const source = [
    declaration(`${directory}/CallSheetEditorExtras.tsx`, "SectionFrame", process.cwd()),
    declaration(`${directory}/CallSheetEditorExtras.tsx`, "SectionAction", process.cwd()),
    declaration(`${directory}/CallSheetDetailClient.tsx`, "ScheduleSection"),
    "export { ScheduleSection };",
  ].join("\n");
  const exports: { ScheduleSection?: (props: Record<string, unknown>) => ReactNode } = {};
  new Function("require", "exports", "Link", "ShootDayScheduleEditor", "useRunOfDayAutoBuild", "useState", "useEffect", compile(source, "ScheduleSection.tsx"))(
    runtimeRequire, exports, "a", "schedule-editor", (id: string) => {
      assert.equal(id, props.callSheet.id);
      return { building: false, message: null, handleBuild: () => assert.fail("display must not auto-build schedule blocks") };
    },
    // Execute SectionFrame's actual initial render. Browser hash effects and
    // interactions are outside this schedule-selection harness.
    <T,>(initial: T | (() => T)) => [typeof initial === "function" ? (initial as () => T)() : initial, () => assert.fail("initial render must not update section state")],
    () => {},
  );
  assert.ok(exports.ScheduleSection);
  function render(node: ReactNode): ReactNode {
    if (Array.isArray(node)) return node.map(render);
    if (!isValidElement<ElementProps>(node)) return node;
    if (typeof node.type === "function") return render((node.type as (props: ElementProps) => ReactNode)(node.props));
    return cloneElement(node, { children: render(node.props.children) });
  }
  return render(exports.ScheduleSection({
    callSheetId: props.callSheet.id, shootDaySchedule: props.shootDaySchedule, projectId,
    locations: props.locations, siblings: props.siblingCallSheets,
    blocksCount: props.callSheet.scheduleBlocks?.length ?? 0, spanHours: null,
  }));
}

for (const canonicalDayId of [null, "different-canonical-day"] as const) {
  test(`an existing attachment supplies its own day when the canonical day is ${canonicalDayId ?? "absent"}`, async () => {
    const { props, upserts } = await renderPage(fixture(canonicalDayId, true));
    assert.deepEqual(props.shootDaySchedule, { id: "attached-schedule", scheduleDayId: "attached-day" });
    assert.deepEqual(upserts, [], "reading an existing attachment must not create or replace a schedule");
    assert.deepEqual(props.callSheet.scheduleBlocks?.map((block) => block.id), ["production-block"]);
    const tree = renderScheduleSection(props);
    const editor = elements(tree).find((node) => node.type === "schedule-editor"); assert.ok(editor);
    assert.equal(editor.props.scheduleId, "attached-schedule"); assert.equal(editor.props.scheduleDayId, "attached-day");
    assert.equal(editor.props.projectId, projectId); assert.ok(textContent(tree).includes("1 event"));
  });
}

test("a call sheet without either link stays empty and offers its project's Schedule tab and attachment steps", async () => {
  const { props, upserts } = await renderPage(fixture(null, false));
  assert.equal(props.shootDaySchedule, null); assert.deepEqual(upserts, []);
  const tree = renderScheduleSection(props);
  assert.equal(elements(tree).some((node) => node.type === "schedule-editor"), false);
  const link = elements(tree).find((node) => node.type === "a" && node.props.href === `/app/production/projects/${projectId}?tab=schedule`);
  assert.ok(link, "the empty section must provide a real link to this project's Schedule tab");
  assert.match(textContent(link), /schedule/i);
  assert.match(textContent(tree), /Day Schedule/i); assert.match(textContent(tree), /Attach Call Sheet/i);
});

test("the canonical day fallback still obtains the schedule when no attachment exists", async () => {
  const record = fixture("canonical-day", false);
  const { props, upserts } = await renderPage(record);
  assert.deepEqual(props.shootDaySchedule, { id: "canonical-day-schedule", scheduleDayId: "canonical-day" });
  assert.equal(upserts.length, 1);
  assert.deepEqual(upserts[0].where, { scheduleDayId: "canonical-day" });
  assert.deepEqual(upserts[0].update, { callSheetId: record.id });
  assert.deepEqual(upserts[0].create, {
    tenantId, projectId, scheduleDayId: "canonical-day", callSheetId: record.id, title: "Run of Day · 2026-10-20",
  });
  const editor = elements(renderScheduleSection(props)).find((node) => node.type === "schedule-editor"); assert.ok(editor);
  assert.equal(editor.props.scheduleId, "canonical-day-schedule"); assert.equal(editor.props.scheduleDayId, "canonical-day");
});

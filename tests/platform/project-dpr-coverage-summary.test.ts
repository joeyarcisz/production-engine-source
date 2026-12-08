import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { cloneElement, isValidElement, type ReactElement, type ReactNode, type SetStateAction } from "react";
import ts from "typescript";
import { getTenant, withTenant } from "../../lib/tenant-context";
import { applyTenantScope } from "../../lib/tenant-scope";

const tenantId = "coverage-tenant";
const projectId = "coverage-project";
const detailPage = "app/app/production/projects/[id]/shoot/dprs/[dprId]/page.tsx";
const postPage = "app/app/production/projects/[id]/traffic/page.tsx";
const sourceRoot = process.env.PE_DPR_COVERAGE_TEST_SOURCE_ROOT ?? process.cwd();
const runtimeRequire = createRequire(import.meta.url);
type Row = Record<string, unknown>;
type Shot = { id: string; description: string; completed: boolean; sortOrder: number; createdAt: Date };
type ShotList = { id: string; title: string; tenantId: string; projectId: string; updatedAt: Date; shots: Shot[] };
type Props = { children?: ReactNode; href?: string; onClick?: () => void; "aria-expanded"?: boolean };
type Element = ReactElement<Props>;
type Read = { model: string; operation: string; args: Row };

function shot(id: string, completed = false): Shot {
  return { id, description: `Description of ${id}`, completed, sortOrder: 0, createdAt: new Date("2026-10-20T12:00:00Z") };
}
function list(overrides: Partial<ShotList> = {}): ShotList {
  return { id: "selected-list", title: "Selected shot list", tenantId, projectId, updatedAt: new Date("2026-10-20T12:00:00Z"), shots: [], ...overrides };
}
function record(value: unknown): Row {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Row;
}
function matches(row: Row, where: unknown): boolean {
  return Object.entries(record(where ?? {})).every(([key, value]) => {
    if (key === "AND" || key === "OR") {
      const clauses = Array.isArray(value) ? value : [value];
      return key === "AND" ? clauses.every((clause) => matches(row, clause)) : clauses.some((clause) => matches(row, clause));
    }
    // A to-one relation filter (`project: { OR: [...] }`) matches its row.
    if (value !== null && typeof value === "object" && !(value instanceof Date)) {
      const related = row[key];
      return related !== null && typeof related === "object" && matches(record(related), value);
    }
    return value === undefined || row[key] === value;
  });
}
function selectRow(row: Row, args: Row): Row {
  const result: Row = args.select ? {} : structuredClone(row);
  for (const [key, selection] of Object.entries(record(args.select ?? args.include ?? {}))) {
    if (!selection) continue;
    assert.ok(Object.hasOwn(row, key), `fixture must implement selected field ${key}`);
    const value = row[key];
    result[key] = selection === true || value === null ? structuredClone(value)
      : Array.isArray(value) ? selectRows(value.map(record), record(selection))
      : selectRow(record(value), record(selection));
  }
  return result;
}
function selectRows(rows: Row[], args: Row): Row[] {
  const selected = rows.filter((row) => matches(row, args.where));
  const orders = args.orderBy ? (Array.isArray(args.orderBy) ? args.orderBy : [args.orderBy]) : [];
  selected.sort((a, b) => {
    for (const order of orders) {
      const [key, direction] = Object.entries(record(order))[0];
      const difference = Number(a[key]) - Number(b[key]);
      if (difference) return difference * (direction === "desc" ? -1 : 1);
    }
    return 0;
  });
  return selected.map((row) => selectRow(row, args));
}
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<Props>(node) ? [node, ...elements(node.props.children)] : [];
}
function textContent(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join(" ").replace(/\s+/g, " ").trim();
  return isValidElement<Props>(node) ? textContent(node.props.children) : "";
}
function coverageCard(tree: ReactNode): Element {
  const cards = elements(tree).filter((node) => node.type === "div" && elements(node.props.children).some((child) => child.type === "h3" && textContent(child) === "Coverage gaps"));
  assert.ok(cards.length > 0, "the real shared coverage card must be rendered");
  // The inner title row also contains h3; its nearest enclosing card includes it.
  const titleRow = cards.at(-1)!;
  const card = cards.findLast((node) => node !== titleRow && elements(node.props.children).includes(titleRow));
  assert.ok(card, "coverage title must be inside its card");
  return card;
}

/** Actual server pages, nested coverage RSC, pure coverage helper and Post
 * disclosure run here. Only unrelated UI/auth and read storage are replaced.
 * Reads apply the real tenant transform and select/include/orderBy semantics;
 * nested RSC reads occur after the page scope unwinds. No DB or fetch can write. */
function harness(shotLists: ShotList[]) {
  const project = { id: projectId, tenantId, name: "Coverage Project", status: "production", deletedAt: null };
  const data: Record<string, Row[]> = {
    Project: [project], ShotList: structuredClone(shotLists), ProjectLocation: [], Deliverable: [],
    DailyProductionReport: [{
      id: "coverage-report", tenantId, projectId, project, callSheet: null,
      shootDate: new Date("2026-10-20T12:00:00Z"), status: "draft", startedAt: null, wrappedAt: null,
      setups: [], mealEvents: [], companyMoves: [], hotCosts: [], issues: [], weatherEvents: [],
      morningNotes: null, lunchCheckNotes: null, wrapNotes: null,
    }],
  };
  const before = structuredClone(data);
  const reads: Read[] = [];
  const modules = new Map<string, Row>();
  let postOpen = false;
  const modelNames: Record<string, string> = { project: "Project", shotList: "ShotList", dailyProductionReport: "DailyProductionReport", projectLocation: "ProjectLocation", deliverable: "Deliverable" };
  const prisma = new Proxy({}, { get(_target, delegate) {
    const model = modelNames[String(delegate)]; assert.ok(model, `unexpected delegate ${String(delegate)}`);
    return new Proxy({}, { get(_client, method) {
      const operation = String(method);
      assert.ok(["findFirst", "findMany"].includes(operation), `unexpected database operation ${model}.${operation}`);
      return async (args: Row) => {
        const scoped = applyTenantScope({ model, operation, args }, getTenant());
        reads.push({ model, operation, args: structuredClone(args) });
        const rows = selectRows(data[model], scoped);
        return operation === "findMany" ? rows : rows[0] ?? null;
      };
    } });
  } });
  function evaluate(relative: string): Row {
    const cached = modules.get(relative); if (cached) return cached;
    const file = path.join(sourceRoot, relative);
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
      fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    });
    const exports: Row = {}; modules.set(relative, exports);
    new Function("require", "exports", "fetch", outputText)(scopedRequire, exports, () => { throw new Error("Coverage must not issue requests"); });
    return exports;
  }
  function scopedRequire(id: string): unknown {
    if (id === "react") return { ...runtimeRequire(id), useState: () => [postOpen, (next: SetStateAction<boolean>) => { postOpen = typeof next === "function" ? next(postOpen) : next; }] };
    if (id === "react/jsx-runtime") return runtimeRequire(id);
    if (id === "next/link") return { __esModule: true, default: "a" };
    if (id === "next/server") return runtimeRequire(id);
    if (id === "next/navigation") return { notFound: () => { throw new Error("Not found"); }, redirect: () => { throw new Error("Unexpected redirect"); } };
    if (id === "@/lib/prisma" || id === "./prisma") return { prisma };
    if (id === "@/lib/page-tenant") return { runPageInTenantScope: <T,>(callback: () => T) => withTenant({ tenantId, timezone: "America/Chicago", writable: false }, callback) };
    if (["@/lib/coverage-gap", "@/lib/project-utils", "@/lib/project-phase", "@/lib/wrap-access"].includes(id)) return evaluate(`${id.slice(2)}.ts`);
    if (id === "./project-phase") return evaluate("lib/project-phase.ts");
    if (["@/components/admin/shoot/CoverageGapList", "@/components/admin/traffic/CoverageGapsCollapsible"].includes(id)) return evaluate(`${id.slice(2)}.tsx`);
    if (["@/lib/dates", "@/lib/money", "@/lib/printable-helpers", "@/lib/call-time"].includes(id)) return runtimeRequire(path.join(process.cwd(), id.slice(2)));
    if (id === "@/components/admin/AdminPaper") return { AdminPaperPage: "main" };
    if (id === "@/components/app/EmptyState") return { EmptyState: () => null };
    if (id.startsWith("@/components/admin/shoot/") || id.startsWith("@/components/admin/traffic/")) return { __esModule: true, default: () => null };
    throw new Error(`Unexpected source dependency ${id}`);
  }
  async function renderNode(node: ReactNode): Promise<ReactNode> {
    if (Array.isArray(node)) return Promise.all(node.map(renderNode));
    if (!isValidElement<Props>(node)) return node;
    if (typeof node.type === "function") return renderNode(await (node.type as (props: Props) => ReactNode | Promise<ReactNode>)(node.props));
    return cloneElement(node, { children: await renderNode(node.props.children) });
  }
  return {
    reads,
    async render(surface: "dpr" | "post" = "dpr") {
      const page = evaluate(surface === "dpr" ? detailPage : postPage).default as (props: { params: Promise<Row> }) => Promise<ReactNode>;
      const pageTree = await page({ params: Promise.resolve({ id: projectId, dprId: "coverage-report" }) });
      const tree = await renderNode(pageTree);
      assert.deepEqual(data, before, "coverage is read-only and must retain every stored completion flag");
      return tree;
    },
  };
}

function assertListLink(tree: ReactNode, selected: ShotList) {
  const link = elements(tree).find((node) => node.type === "a" && node.props.href === `/app/production/projects/${selected.projectId}/shotlists/${selected.id}`);
  assert.ok(link, "the selected list must have its existing project detail link");
  assert.ok(textContent(link).includes(selected.title), "the link must identify the selected list by title");
}
function assertRemaining(tree: ReactNode, remaining: number, total: number) {
  assert.match(textContent(tree), new RegExp(`\\b${remaining} of ${total} shots? remaining\\b`, "i"));
  assert.doesNotMatch(textContent(tree), /\bcaptured\b/i, "completion flags do not prove shoot-day capture");
}
function assertNoPlanned(tree: ReactNode) {
  assert.match(textContent(tree), /\bno (?:planned shots|shots (?:are )?planned)\b/i);
  assert.doesNotMatch(textContent(tree), /\bcaptured\b|\ball\b.*\bmarked complete\b/i);
}

test("DPR explains its latest updated list and identifies an empty newest list without borrowing older or foreign shots", async () => {
  const selected = list({ id: "latest-empty", title: "Newest empty list" });
  const h = harness([
    list({ id: "older-populated", title: "Older populated list", updatedAt: new Date("2026-10-19T12:00:00Z"), shots: [shot("older-uncaptured")] }),
    selected,
    list({ id: "other-project", projectId: "other-project", title: "Other project private list", updatedAt: new Date("2026-10-22T12:00:00Z"), shots: [shot("other-project-secret")] }),
    list({ id: "foreign-tenant", tenantId: "foreign-tenant", title: "Other tenant private list", updatedAt: new Date("2026-10-23T12:00:00Z"), shots: [shot("foreign-tenant-secret")] }),
  ]);
  const tree = await h.render();
  const selection = h.reads.find((read) => read.model === "ShotList" && record(read.args.where).projectId === projectId);
  assert.deepEqual(selection?.args, { where: { projectId }, orderBy: { updatedAt: "desc" }, select: { id: true } });
  assert.deepEqual(h.reads.filter((read) => read.model === "ShotList" && record(read.args.where).id).map((read) => record(read.args.where).id), [selected.id]);
  assert.doesNotMatch(textContent(tree), /Older populated list|older-uncaptured|Other project private|other-project-secret|Other tenant private|foreign-tenant-secret/);
  assert.match(textContent(tree), /most recently updated shot list|latest updated shot list|newest shot list/i);
  const card = coverageCard(tree);
  assertListLink(card, selected);
  assertRemaining(card, 0, 0);
  assertNoPlanned(card);
});

test("DPR without a project shot list stays unplanned and does not render a completion card", async () => {
  const h = harness([]);
  const tree = await h.render();
  assert.match(textContent(tree), /no shot list on this project yet/i);
  assert.equal(elements(tree).some((node) => node.type === "h3" && textContent(node) === "Coverage gaps"), false);
  assert.equal(h.reads.filter((read) => read.model === "ShotList").length, 1);
  assert.doesNotMatch(textContent(tree), /captured|all.*marked complete|0 of 0/);
});

test("a nonempty completed list reports zero remaining and describes marked-complete flags", async () => {
  const selected = list({ shots: [shot("completed-one", true), shot("completed-two", true)] });
  const card = coverageCard(await harness([selected]).render());
  assertListLink(card, selected);
  assertRemaining(card, 0, 2);
  assert.match(textContent(card), /\ball\b.*\bmarked complete\b/i);
  assert.doesNotMatch(textContent(card), /no (?:planned shots|shots planned)|Description of completed/);
});

test("a partially completed list reports only the remaining shots with unchanged editorial priority", async () => {
  const selected = list({ shots: [shot("completed-one", true), shot("remaining-one"), shot("remaining-two")] });
  const card = coverageCard(await harness([selected]).render());
  assertListLink(card, selected);
  assertRemaining(card, 2, 3);
  assert.ok(textContent(card).includes("Description of remaining-one"));
  assert.ok(textContent(card).includes("Description of remaining-two"));
  assert.match(textContent(card), /\bEditorial\s*:\s*2\b/);
  assert.doesNotMatch(textContent(card), /Description of completed-one|\ball\b.*\bmarked complete\b/i);
});

test("Post uses truthful coverage summaries and expands the same shared card for empty, completed and partial lists", async () => {
  const fixtures = [
    { kind: "no-list", lists: [], remaining: 0, total: 0 },
    { kind: "empty", lists: [list()], remaining: 0, total: 0 },
    { kind: "completed", lists: [list({ shots: [shot("done", true)] })], remaining: 0, total: 1 },
    { kind: "partial", lists: [list({ shots: [shot("done", true), shot("remaining")] })], remaining: 1, total: 2 },
  ];
  const rendered: Array<{ fixture: (typeof fixtures)[number]; collapsed: ReactNode; card?: Element }> = [];
  for (const fixture of fixtures) {
    const h = harness(fixture.lists);
    const collapsed = await h.render("post");
    const button = elements(collapsed).find((node) => node.type === "button" && textContent(node) === "Show details");
    if (fixture.kind === "no-list") {
      assert.match(textContent(collapsed), /no shot lists yet/i);
      assert.equal(button, undefined);
      rendered.push({ fixture, collapsed });
      continue;
    }
    assert.ok(button?.props.onClick);
    assert.equal(button.props["aria-expanded"], false);
    button.props.onClick();
    const expanded = await h.render("post");
    const card = coverageCard(expanded);
    const hide = elements(expanded).find((node) => node.type === "button" && textContent(node) === "Hide details");
    assert.ok(hide?.props.onClick);
    assert.equal(hide.props["aria-expanded"], true);
    hide.props.onClick();
    const closed = await h.render("post");
    assert.equal(elements(closed).some((node) => node.type === "h3" && textContent(node) === "Coverage gaps"), false);
    rendered.push({ fixture, collapsed, card });
  }
  for (const { fixture, collapsed, card } of rendered) {
    const copy = textContent(collapsed);
    assert.doesNotMatch(copy, /\bcaptured\b|coverage gaps from shoot/i, fixture.kind);
    if (fixture.kind === "no-list") continue;
    if (fixture.kind === "empty") assertNoPlanned(collapsed);
    if (fixture.kind === "completed") assert.match(copy, /\ball 1\b.*\bmarked complete\b/i);
    if (fixture.kind === "partial") assertRemaining(collapsed, fixture.remaining, fixture.total);
    assert.ok(card);
    assertListLink(card, fixture.lists[0]);
    assertRemaining(card, fixture.remaining, fixture.total);
    if (fixture.kind === "empty") assertNoPlanned(card);
  }
});

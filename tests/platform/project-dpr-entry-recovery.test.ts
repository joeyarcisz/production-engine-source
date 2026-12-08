import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import {
  cloneElement,
  isValidElement,
  type DependencyList,
  type EffectCallback,
  type ReactElement,
  type ReactNode,
  type SetStateAction,
} from "react";
import ts from "typescript";
import * as dates from "../../lib/dates";
import { getTenant, withTenant } from "../../lib/tenant-context";
import { applyTenantScope } from "../../lib/tenant-scope";

const projectId = "dpr-entry-project";
const tenantId = "dpr-entry-tenant";
const newPagePath = "app/app/production/projects/[id]/shoot/dprs/new/page.tsx";
const detailPagePath =
  "app/app/production/projects/[id]/shoot/dprs/[dprId]/page.tsx";
const formPath = "components/admin/shoot/StartDPRForm.tsx";
const sourceRoot = process.env.PE_DPR_ENTRY_TEST_SOURCE_ROOT ?? process.cwd();
const runtimeRequire = createRequire(import.meta.url);
type Row = Record<string, unknown>;
type Sheet = Row & {
  id: string;
  tenantId: string;
  projectId: string;
  shootDate: Date;
  callTime: string | null;
};
type Report = Row & {
  id: string;
  tenantId: string;
  projectId: string;
  callSheetId: string | null;
  shootDate: Date;
  status: "draft" | "in_progress" | "wrapped";
  startedAt: Date | null;
  wrappedAt: Date | null;
};
type Fixture = { sheets: Sheet[]; reports: Report[] };
type Props = {
  children?: ReactNode;
  type?: string;
  value?: string;
  disabled?: boolean;
  role?: string;
  "aria-label"?: string;
  onChange?: (event: { target: { value: string } }) => unknown;
  onSubmit?: (event: { preventDefault(): void }) => unknown;
};
type Element = ReactElement<Props>;
type Frame = { index: number; slots: unknown[] };
type EffectSlot = { deps?: DependencyList; cleanup?: () => void };
type Outcome =
  { kind: "page" } | { kind: "not-found" } | { kind: "redirect"; url: string };

class Navigation extends Error {
  constructor(readonly outcome: Exclude<Outcome, { kind: "page" }>) {
    super(outcome.kind);
  }
}
function record(value: unknown): Row {
  assert.ok(
    value !== null && typeof value === "object" && !Array.isArray(value),
  );
  return value as Row;
}
function sheet(overrides: Partial<Sheet> = {}): Sheet {
  return {
    id: "sheet-oct20",
    tenantId,
    projectId,
    shootDate: new Date("2026-10-20T12:00:00Z"),
    callTime: "09:00",
    ...overrides,
  };
}
function report(overrides: Partial<Report> = {}): Report {
  return {
    id: "report-oct20",
    tenantId,
    projectId,
    callSheetId: "sheet-oct20",
    shootDate: new Date("2026-10-20T12:00:00Z"),
    status: "draft",
    startedAt: null,
    wrappedAt: null,
    setups: [],
    mealEvents: [],
    companyMoves: [],
    hotCosts: [],
    issues: [],
    weatherEvents: [],
    morningNotes: null,
    lunchCheckNotes: null,
    wrapNotes: null,
    ...overrides,
  };
}
function fixture(reports: Report[] = []): Fixture {
  return {
    sheets: [
      sheet({ id: "sheet-sep10", shootDate: new Date("2026-09-10T12:00:00Z") }),
      sheet(),
    ],
    reports,
  };
}
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<Props>(node)
    ? [node, ...elements(node.props.children)]
    : [];
}
function textContent(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join(" ");
  return isValidElement<Props>(node) ? textContent(node.props.children) : "";
}
const equalValue = (a: unknown, b: unknown) =>
  a instanceof Date && b instanceof Date
    ? a.getTime() === b.getTime()
    : a === b;
function matches(row: Row, where: unknown): boolean {
  return Object.entries(record(where ?? {})).every(([key, value]) => {
    if (key === "AND" || key === "OR") {
      const clauses = Array.isArray(value) ? value : [value];
      return key === "AND"
        ? clauses.every((clause) => matches(row, clause))
        : clauses.some((clause) => matches(row, clause));
    }
    if (value === undefined) return true;
    if (value === null || value instanceof Date || typeof value !== "object")
      return equalValue(row[key], value);
    const condition = record(value);
    if ("is" in condition)
      return condition.is === null
        ? row[key] === null
        : matches(record(row[key]), condition.is);
    if ("equals" in condition) return equalValue(row[key], condition.equals);
    if ("in" in condition) {
      assert.ok(Array.isArray(condition.in));
      return condition.in.some((item) => equalValue(row[key], item));
    }
    if ("gte" in condition || "lt" in condition || "lte" in condition) {
      const current = row[key] as Date;
      assert.ok(current instanceof Date);
      return (
        (!condition.gte || current >= (condition.gte as Date)) &&
        (!condition.lt || current < (condition.lt as Date)) &&
        (!condition.lte || current <= (condition.lte as Date))
      );
    }
    return matches(record(row[key]), condition);
  });
}
function project(row: Row, args: Row): Row {
  const selection = args.select ?? args.include;
  if (!selection) return structuredClone(row);
  const result: Row = args.select ? {} : structuredClone(row);
  for (const [key, selected] of Object.entries(record(selection))) {
    if (!selected) continue;
    assert.ok(
      Object.hasOwn(row, key),
      `fixture must implement selected field ${key}`,
    );
    const value = row[key];
    result[key] =
      selected === true || value === null
        ? structuredClone(value)
        : Array.isArray(value)
          ? value.map((item) => project(record(item), record(selected)))
          : project(record(value), record(selected));
  }
  return result;
}
const sameDeps = (a?: DependencyList, b?: DependencyList) =>
  !!a &&
  !!b &&
  a.length === b.length &&
  a.every((value, index) => Object.is(value, b[index]));

/** Run the actual server pages, project helper, form and lifecycle controls.
 * The page-auth seam supplies one synthetic tenant. All database reads use the
 * real scope transform and requested select/include, with writes rejected.
 * Client hook frames honor React keys and effect cleanup across page updates;
 * fetch captures creation intent only and never reaches a database/provider. */
function harness(input: Fixture) {
  const ownProject = {
    id: projectId,
    tenantId,
    name: "DPR Entry Project",
    status: "production",
    phase: "shoot",
    deletedAt: null,
    closedAt: null,
  };
  const raw = structuredClone(input);
  const data: Record<string, Row[]> = {
    Project: [ownProject],
    CallSheet: raw.sheets.map((s) => ({
      ...s,
      dpr: raw.reports.find((d) => d.callSheetId === s.id) ?? null,
    })),
    DailyProductionReport: raw.reports.map((d) => ({
      ...d,
      project: ownProject,
      callSheet: raw.sheets.find((s) => s.id === d.callSheetId) ?? null,
    })),
    ShotList: [],
    ProjectLocation: [],
  };
  const before = structuredClone(data);
  const reads: Array<{
    model: string;
    operation: string;
    args: Row;
    scoped: Row;
  }> = [];
  const writes: Array<{ url: string; method: string; body: Row }> = [];
  const navigations: string[] = [];
  const frames = new Map<string, Frame>();
  const effects: Array<() => void> = [];
  const modules = new Map<string, Row>();
  let frame: Frame | undefined;
  let visited = new Set<string>();
  let dirty = false;
  let tree: ReactNode = null;
  let serverTree: ReactNode = null;
  let outcome: Outcome = { kind: "page" };
  function slot() {
    assert.ok(frame, "hooks must run in a mounted component");
    return { current: frame, index: frame.index++ };
  }
  function useState<T>(
    initial: T | (() => T),
  ): [T, (next: SetStateAction<T>) => void] {
    const { current, index } = slot();
    if (!(index in current.slots))
      current.slots[index] =
        typeof initial === "function" ? (initial as () => T)() : initial;
    return [
      current.slots[index] as T,
      (next) => {
        const value =
          typeof next === "function"
            ? (next as (previous: T) => T)(current.slots[index] as T)
            : next;
        if (!Object.is(value, current.slots[index])) dirty = true;
        current.slots[index] = value;
      },
    ];
  }
  function useRef<T>(initial: T): { current: T } {
    const { current, index } = slot();
    if (!(index in current.slots)) current.slots[index] = { current: initial };
    return current.slots[index] as { current: T };
  }
  function memoSlot<T>(factory: () => T, deps: DependencyList): T {
    const { current, index } = slot();
    const prior = current.slots[index] as
      { value: T; deps: DependencyList } | undefined;
    if (!prior || !sameDeps(prior.deps, deps))
      current.slots[index] = { value: factory(), deps };
    return (current.slots[index] as { value: T }).value;
  }
  function useEffect(effect: EffectCallback, deps?: DependencyList) {
    const { current, index } = slot();
    const prior = current.slots[index] as EffectSlot | undefined;
    if (prior && sameDeps(prior.deps, deps)) return;
    effects.push(() => {
      prior?.cleanup?.();
      const cleanup = effect();
      current.slots[index] = {
        deps,
        cleanup: typeof cleanup === "function" ? cleanup : undefined,
      };
    });
  }
  const modelNames: Record<string, string> = {
    project: "Project",
    callSheet: "CallSheet",
    dailyProductionReport: "DailyProductionReport",
    shotList: "ShotList",
    projectLocation: "ProjectLocation",
  };
  const prisma = new Proxy(
    {},
    {
      get(_target, delegate) {
        const model = modelNames[String(delegate)];
        assert.ok(model, `unexpected delegate ${String(delegate)}`);
        return new Proxy(
          {},
          {
            get(_client, op) {
              const operation = String(op);
              assert.ok(
                ["findMany", "findFirst", "findUnique"].includes(operation),
                `unexpected database write ${model}.${operation}`,
              );
              return async (args: Row) => {
                const scoped = applyTenantScope(
                  { model, operation, args },
                  getTenant(),
                );
                reads.push({
                  model,
                  operation,
                  args: structuredClone(args),
                  scoped: structuredClone(scoped),
                });
                const rows = data[model].filter((row) =>
                  matches(row, scoped.where),
                );
                if (args.orderBy) {
                  const order = Array.isArray(args.orderBy)
                    ? args.orderBy[0]
                    : args.orderBy;
                  const [field, direction] = Object.entries(record(order))[0];
                  rows.sort(
                    (a, b) =>
                      ((a[field] as Date).getTime() -
                        (b[field] as Date).getTime()) *
                      (direction === "desc" ? -1 : 1),
                  );
                }
                return operation === "findMany"
                  ? rows.map((row) => project(row, args))
                  : rows[0]
                    ? project(rows[0], args)
                    : null;
              };
            },
          },
        );
      },
    },
  );
  const fetchSeam: typeof fetch = async (url, init) => {
    const request = {
      url: String(url),
      method: init?.method ?? "GET",
      body:
        typeof init?.body === "string" ? (JSON.parse(init.body) as Row) : {},
    };
    assert.equal(
      request.url,
      "/api/shoot/dprs",
      "creation must not start or wrap the day",
    );
    assert.equal(request.method, "POST");
    writes.push(request);
    return Response.json(
      {
        id: "created-draft",
        status: "draft",
        startedAt: null,
        wrappedAt: null,
      },
      { status: 201 },
    );
  };
  function evaluate(relative: string): Row {
    const cached = modules.get(relative);
    if (cached) return cached;
    const root = [newPagePath, detailPagePath, formPath].includes(relative)
      ? sourceRoot
      : process.cwd();
    const file = path.join(root, relative);
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
      fileName: file,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    });
    const exports: Row = {};
    modules.set(relative, exports);
    new Function("require", "exports", "fetch", outputText)(
      scopedRequire,
      exports,
      fetchSeam,
    );
    return exports;
  }
  function scopedRequire(id: string): unknown {
    if (id === "react")
      return {
        ...runtimeRequire("react"),
        useState,
        useRef,
        useMemo: memoSlot,
        useEffect,
        useLayoutEffect: useEffect,
        useCallback: <T>(callback: T, deps: DependencyList) =>
          memoSlot(() => callback, deps),
      };
    if (id === "react/jsx-runtime") return runtimeRequire(id);
    if (id === "next/navigation")
      return {
        notFound: () => {
          throw new Navigation({ kind: "not-found" });
        },
        redirect: (url: string) => {
          throw new Navigation({ kind: "redirect", url });
        },
        useRouter: () => ({
          push: (url: string) => navigations.push(url),
          replace: (url: string) => navigations.push(url),
          refresh: () => undefined,
        }),
      };
    if (id === "next/link") return { __esModule: true, default: "a" };
    if (id === "@/lib/prisma" || id === "./prisma") return { prisma };
    if (id === "@/lib/project-utils") return evaluate("lib/project-utils.ts");
    if (id === "@/lib/wrap-access") return evaluate("lib/wrap-access.ts");
    if (id === "@/lib/project-phase" || id === "./project-phase")
      return evaluate("lib/project-phase.ts");
    if (id === "next/server") return runtimeRequire(id);
    // An open job never reaches the closed notice; a closed one is covered by
    // tests/platform/closed-project-read-pages.integration.test.ts.
    if (id === "@/components/wrap/ClosedProjectNotice")
      return { __esModule: true, default: () => null };
    if (id === "@/lib/page-tenant")
      return {
        runPageInTenantScope: <T>(callback: () => T) =>
          withTenant(
            { tenantId, timezone: "America/Chicago", writable: false },
            callback,
          ),
      };
    if (id === "@/lib/dates") return dates;
    if (
      [
        "@/lib/printable-helpers",
        "@/lib/money",
        "@/lib/call-time",
        "@/lib/safe-error",
      ].includes(id)
    )
      return runtimeRequire(path.join(process.cwd(), id.slice(2)));
    if (id === "@/components/admin/AdminPaper")
      return { AdminPaperPage: "main" };
    if (id === "@/components/app/EmptyState") return { EmptyState: () => null };
    if (id.startsWith("@/components/admin/shoot/")) {
      const name = id.split("/").at(-1);
      return [
        "StartDPRForm",
        "DPRStatusChip",
        "DPRStartButton",
        "DPRWrapButton",
      ].includes(name ?? "")
        ? evaluate(`${id.slice(2)}.tsx`)
        : { __esModule: true, default: () => null };
    }
    throw new Error(`Unexpected page dependency ${id}`);
  }
  function renderNode(node: ReactNode, at: string): ReactNode {
    if (Array.isArray(node))
      return node.map((child, index) => renderNode(child, `${at}/${index}`));
    if (!isValidElement<Props>(node)) return node;
    const key = `${at}:${String(node.key ?? "")}`;
    if (typeof node.type === "function") {
      const componentKey = `${key}/${node.type.name}`;
      visited.add(componentKey);
      const previous = frame;
      frame = frames.get(componentKey) ?? { index: 0, slots: [] };
      frames.set(componentKey, frame);
      frame.index = 0;
      const result = (node.type as (props: Props) => ReactNode)(node.props);
      frame = previous;
      return renderNode(result, `${componentKey}/result`);
    }
    return cloneElement(node, {
      children: renderNode(node.props.children, `${key}/children`),
    });
  }
  function render() {
    let passes = 0;
    do {
      dirty = false;
      visited = new Set();
      tree = renderNode(serverTree, "page");
      for (const [key, old] of frames) {
        if (visited.has(key)) continue;
        for (const value of old.slots)
          if (value && typeof value === "object" && "cleanup" in value)
            (value as EffectSlot).cleanup?.();
        frames.delete(key);
      }
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 12, "page/form effects must settle");
    } while (dirty);
  }
  async function open(callSheetId?: string, dprId?: string) {
    const page = evaluate(dprId ? detailPagePath : newPagePath).default as (
      props: Row,
    ) => Promise<ReactNode>;
    outcome = { kind: "page" };
    try {
      serverTree = await page({
        params: Promise.resolve({ id: projectId, ...(dprId ? { dprId } : {}) }),
        searchParams: Promise.resolve({ callSheetId }),
      });
    } catch (error) {
      if (!(error instanceof Navigation)) throw error;
      outcome = error.outcome;
      serverTree = null;
    }
    render();
    assert.deepEqual(
      data,
      before,
      "entry/read recovery must not mutate stored rows",
    );
    return outcome;
  }
  function find(
    predicate: (node: Element) => boolean,
    description: string,
  ): Element {
    const node = elements(tree).find(predicate);
    assert.ok(node, description);
    return node;
  }
  function change(node: Element, value: string) {
    assert.ok(node.props.onChange);
    node.props.onChange({ target: { value } });
    render();
  }
  return {
    open,
    writes,
    reads,
    navigations,
    get outcome() {
      return outcome;
    },
    text: () => textContent(tree).replace(/\s+/g, " ").trim(),
    guidance: () =>
      elements(tree)
        .filter((node) => node.type === "p")
        .map(textContent)
        .join(" ")
        .replace(/\s+/g, " "),
    selected: () =>
      elements(tree).find((node) => node.type === "select")?.props.value,
    buttons: () =>
      elements(tree)
        .filter((node) => node.type === "button")
        .map((node) => ({
          text: textContent(node).trim(),
          disabled: !!node.props.disabled,
        })),
    options: () =>
      elements(tree)
        .filter((node) => node.type === "option")
        .map((node) => node.props.value),
    choose(value: string) {
      change(
        find(
          (node) => node.type === "select",
          "call-sheet selection must be available",
        ),
        value,
      );
    },
    date(value: string) {
      change(
        find(
          (node) => node.type === "input" && node.props.type === "date",
          "manual shoot date must remain available",
        ),
        value,
      );
    },
    async submit() {
      const form = find(
        (node) => node.type === "form",
        "a creation form must be mounted",
      );
      assert.ok(form.props.onSubmit);
      await form.props.onSubmit({ preventDefault() {} });
      render();
    },
    assertUnavailable() {
      if (outcome.kind === "not-found") return;
      assert.equal(
        outcome.kind,
        "page",
        "an invalid request must not navigate to an unrelated report",
      );
      assert.ok(
        elements(tree).some(
          (node) => node.props.role === "alert" && textContent(node).trim(),
        ),
        "an unavailable requested sheet needs a visible refusal, never a silent first-option fallback",
      );
      assert.ok(
        !elements(tree).some(
          (node) =>
            node.type === "button" &&
            node.props.type === "submit" &&
            !node.props.disabled,
        ),
        "a refused request cannot submit a substitute sheet",
      );
    },
  };
}

test("returning from the requested October call sheet opens its exact project-scoped report", async () => {
  for (const linkedDate of ["2026-10-20", "2026-10-22"]) {
    const linked = report({ shootDate: new Date(`${linkedDate}T12:00:00Z`) });
    const reports =
      linkedDate === "2026-10-20"
        ? [linked]
        : [linked, report({ id: "date-only-report", callSheetId: null })];
    const h = harness(fixture(reports));
    assert.deepEqual(
      await h.open("sheet-oct20"),
      {
        kind: "redirect",
        url: `/app/production/projects/${projectId}/shoot/dprs/report-oct20`,
      },
      "an existing requested report must open; do not silently select September 10 or replace its existing date binding",
    );
    assert.deepEqual(h.writes, []);
  }
});

test("an existing project/date report opens when the requested sheet's day is already taken", async () => {
  for (const callSheetId of [null, "different-oct20-sheet"]) {
    const existing = report({ id: "existing-date-report", callSheetId });
    const input = fixture([
      report({
        id: "foreign-date-report",
        tenantId: "other-tenant",
        callSheetId: null,
      }),
      report({
        id: "other-project-date-report",
        projectId: "other-project",
        callSheetId: null,
      }),
      existing,
    ]);
    if (callSheetId) input.sheets.push(sheet({ id: callSheetId }));
    const h = harness(input);
    assert.deepEqual(await h.open("sheet-oct20"), {
      kind: "redirect",
      url: `/app/production/projects/${projectId}/shoot/dprs/existing-date-report`,
    });
    assert.deepEqual(h.writes, []);
  }
});

test("missing, foreign-tenant, and other-project requested call sheets never silently substitute September 10", async () => {
  const input = fixture([
    report({
      id: "foreign-report",
      tenantId: "other-tenant",
      callSheetId: "foreign-sheet",
    }),
    report({
      id: "other-project-report",
      projectId: "other-project",
      callSheetId: "other-project-sheet",
    }),
  ]);
  input.sheets.push(
    sheet({ id: "foreign-sheet", tenantId: "other-tenant" }),
    sheet({ id: "other-project-sheet", projectId: "other-project" }),
  );
  for (const requested of [
    "missing-sheet",
    "foreign-sheet",
    "other-project-sheet",
  ]) {
    const h = harness(input);
    await h.open(requested);
    h.assertUnavailable();
    assert.deepEqual(h.writes, []);
  }
});

test("a valid unused requested sheet creates only its exact date and ID, then opens the returned draft", async () => {
  const h = harness(fixture());
  assert.deepEqual(await h.open("sheet-oct20"), { kind: "page" });
  assert.equal(h.selected(), "sheet-oct20");
  await h.submit();
  assert.deepEqual(h.writes, [
    {
      url: "/api/shoot/dprs",
      method: "POST",
      body: { projectId, callSheetId: "sheet-oct20", shootDate: "2026-10-20" },
    },
  ]);
  assert.deepEqual(h.navigations, [
    `/app/production/projects/${projectId}/shoot/dprs/created-draft`,
  ]);
  assert.ok(
    h.buttons().find((button) => button.disabled),
    "successful submission stays disabled while navigation completes",
  );
});

test("changing the requested query cannot retain an old choice or lose the exact requested sheet to date deduplication", async () => {
  const observed = [];
  for (const sameDateAlternative of [false, true]) {
    const input = fixture();
    if (sameDateAlternative)
      input.sheets.splice(1, 0, sheet({ id: "earlier-option-oct20" }));
    const h = harness(input);
    await h.open("sheet-sep10");
    assert.equal(h.selected(), "sheet-sep10");
    assert.deepEqual(await h.open("sheet-oct20"), { kind: "page" });
    const selected = h.selected();
    await h.submit();
    assert.equal(h.writes.length, 1);
    observed.push({ sameDateAlternative, selected, body: h.writes[0].body });
  }
  assert.deepEqual(
    observed,
    [false, true].map((sameDateAlternative) => ({
      sameDateAlternative,
      selected: "sheet-oct20",
      body: { projectId, callSheetId: "sheet-oct20", shootDate: "2026-10-20" },
    })),
    "the current query owns the selection and submission, including a second unused sheet on that date",
  );
});

test("ordinary entry keeps both no-call-sheet manual date creation and existing occupied-date filtering usable", async () => {
  for (const sheetsAvailable of [false, true]) {
    const input = fixture([report()]);
    if (!sheetsAvailable) input.sheets = [];
    const h = harness(input);
    assert.deepEqual(await h.open(), { kind: "page" });
    if (sheetsAvailable) {
      assert.ok(h.options().includes("sheet-sep10"));
      assert.ok(
        !h.options().includes("sheet-oct20"),
        "ordinary entry must still exclude a day that already has a report",
      );
      h.choose("");
    }
    h.date("2026-11-05");
    await h.submit();
    assert.deepEqual(h.writes, [
      {
        url: "/api/shoot/dprs",
        method: "POST",
        body: { projectId, shootDate: "2026-11-05" },
      },
    ]);
  }
});

test("the real detail page preserves draft, started, and wrapped controls without inventing a lifecycle transition", async () => {
  for (const status of ["draft", "in_progress", "wrapped"] as const) {
    const dpr = report({
      status,
      startedAt: status === "draft" ? null : new Date("2026-10-20T14:00:00Z"),
      wrappedAt: status === "wrapped" ? new Date("2026-10-21T00:00:00Z") : null,
    });
    const h = harness(fixture([dpr]));
    assert.deepEqual(await h.open(undefined, dpr.id), { kind: "page" });
    assert.equal(
      h.buttons().some((button) => button.text === "Start day"),
      status === "draft",
    );
    assert.equal(
      h.buttons().some((button) => button.text === "Wrap DPR"),
      status === "in_progress",
    );
    assert.equal(
      h
        .buttons()
        .some((button) => button.text === "DPR wrapped" && button.disabled),
      status === "wrapped",
    );
    assert.match(
      h.text(),
      status === "draft"
        ? /Draft/
        : status === "in_progress"
          ? /In progress/
          : /Wrapped/,
    );
    assert.deepEqual(h.writes, []);
  }
});

test("entry and draft detail visibly explain that creating the report precedes Start day", async () => {
  const h = harness(fixture());
  await h.open("sheet-oct20");
  assert.match(
    h.guidance(),
    /draft/i,
    "entry must explain that the new report is a draft",
  );
  assert.match(
    h.guidance(),
    /start day/i,
    "entry must name the separate Start day action",
  );
  const detail = harness(fixture([report()]));
  await detail.open(undefined, "report-oct20");
  assert.match(
    detail.guidance(),
    /draft|not started|hasn.t started/i,
    "the draft page needs explanation beyond its status chip",
  );
  assert.match(
    detail.guidance(),
    /start day/i,
    "the draft page must explain its next action",
  );
  assert.deepEqual(h.writes, []);
  assert.deepEqual(detail.writes, []);
});

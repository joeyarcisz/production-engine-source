import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { cloneElement, isValidElement, type DependencyList, type EffectCallback, type ReactElement, type ReactNode, type SetStateAction } from "react";
import ts from "typescript";
import type { CrewTabProps } from "../../app/app/production/projects/[id]/tabs/CrewTab";
import type { BudgetLineItemEntry, ProjectCrewMember } from "../../lib/production-types";

const componentPath = "app/app/production/projects/[id]/tabs/CrewTab.tsx";
const runtimeRequire = createRequire(import.meta.url);
const projectId = "crew-recovery-project-a";
const projectB = "crew-recovery-project-b";
const authoredRefusal = "This crew edit could not be saved. Review the booking and try again.";
type Field = "dayRate" | "kitFee" | "notes";
const fields: Field[] = ["dayRate", "kitFee", "notes"];
const fieldLabels: Record<Field, string> = { dayRate: "Day rate", kitFee: "Kit fee", notes: "Notes" };
const drafts: Record<Field, string> = { dayRate: "725.35", kitFee: "85.75", notes: "  Keep this exact unsaved note  " };
const accepted: Record<Field, string | number> = { dayRate: 725.35, kitFee: 85.75, notes: "Keep this exact unsaved note" };
const originalCrew: ProjectCrewMember[] = [
  { id: "crew-booking-a", crewMemberId: "crew-person-a", name: "Synthetic Alex", role: "Gaffer", dayRate: 450.5, kitFee: 25.25, notes: "Original booking note", bookingStatus: "booked" },
  { id: "crew-booking-b", crewMemberId: null, name: "Synthetic Blair", role: "Sound", dayRate: 625.25, kitFee: 75.5, notes: "Other booking stays intact", bookingStatus: "held" },
];

type UiEvent = {
  key?: string;
  target: Host;
  currentTarget: Host;
  relatedTarget: Host | null;
  preventDefault(): void;
  stopPropagation(): void;
};
type ElementProps = {
  children?: ReactNode;
  value?: string | number;
  type?: string;
  role?: string;
  href?: string;
  disabled?: boolean;
  readOnly?: boolean;
  "aria-label"?: string;
  ariaLabel?: string;
  rawValue?: string;
  crew?: ProjectCrewMember[];
  projectId?: string;
  ref?: { current: Host | null } | ((host: Host | null) => void);
  onClick?: (event: UiEvent) => unknown;
  onChange?: (event: UiEvent) => unknown;
  onBlur?: (event: UiEvent) => unknown;
  onKeyDown?: (event: UiEvent) => unknown;
  onSubmit?: (event: UiEvent) => unknown;
};
type Element = ReactElement<ElementProps>;
type Component = (props: ElementProps) => ReactNode;
type EffectSlot = { deps?: DependencyList; cleanup?: () => void };
type HookFrame = { slots: unknown[]; effects: Map<number, EffectSlot>; index: number; mounted: boolean };
type Host = {
  node: Element;
  parentElement: Host | null;
  value: string;
  contains(other: unknown): boolean;
  focus(): void;
  blur(): void;
};
type RequestRecord = {
  url: string;
  method: string;
  credentials: RequestCredentials | undefined;
  contentType: string | null;
  body: Record<string, unknown>;
  resolve(response: Response): void;
  reject(error: Error): void;
};

function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<ElementProps>(node) ? [node, ...elements(node.props.children)] : [];
}
function textContent(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join(" ");
  return isValidElement<ElementProps>(node) ? textContent(node.props.children) : "";
}
const normalize = (node: ReactNode) => textContent(node).replace(/\s+/g, " ").trim();
const sameDeps = (a: DependencyList | undefined, b: DependencyList | undefined) =>
  !!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
const labelFor = (field: Field) => `${fieldLabels[field]} for Synthetic Alex`;

function line(category: string, rate: number, actual: number | null = null): BudgetLineItemEntry {
  return {
    id: `line-${category}`, budgetId: "crew-budget", category, description: `${category} fixture`,
    rate, rateType: "day", quantity: 1, days: 1, otRate: 0, otHours: 0, markupPercent: 0,
    actual, notes: null, sortOrder: 0, sourceProjectCrewId: null,
    createdAt: "2026-09-03T00:00:00Z", updatedAt: "2026-09-03T00:00:00Z",
  };
}
const budget = (rate = 1500, actual: number | null = 200) => ({
  id: "crew-budget", lineItems: [line("B", rate, actual), line("D", 900, 100)], burdenProfile: null,
});

/** Execute CrewTab, its real inline editors and labor band, and the actual
 * LoadFailureNotice. Only network timing and unrelated child boundaries are
 * supplied. Real safe-error, money and budget helpers remain in the path.
 * Stable component frames run dependency cleanup on replacement/unmount.
 * Assertions inspect controls, row props, requests and visible feedback, not
 * hook-slot positions or a second implementation of the save algorithm.
 * The small host seam models blur bubbling/relatedTarget and Enter's native
 * currentTarget.blur(), including repeated pre-render event closures. */
function mountCrew() {
  const frames = new Map<string, HookFrame>();
  const hosts = new Map<string, Host>();
  const nodeHosts = new WeakMap<Element, Host>();
  const cellTrees = new Map<string, ReactNode>();
  const effects: Array<() => void> = [];
  const activeFrames = new Set<string>();
  const reads: RequestRecord[] = [];
  const writes: RequestRecord[] = [];
  const notices: string[] = [];
  let current: HookFrame | undefined;
  let tree: ReactNode;
  let dirty = false;
  let mounted = true;
  let updates = 0;
  let lateStateWrites = 0;
  const props: CrewTabProps = {
    projectId,
    project: { title: "Crew recovery fixture", projectType: null, shootLocation: null, startDate: null, endDate: null, description: null, deliverableNotes: null },
    crew: structuredClone(originalCrew), crewMembers: [], onUpdate: () => { updates += 1; },
  };
  function slot() {
    assert.ok(current, "hooks must execute inside the live component tree");
    return { frame: current, index: current.index++ };
  }
  function useState<T>(initial: T | (() => T)): [T, (next: SetStateAction<T>) => void] {
    const { frame, index } = slot();
    if (!(index in frame.slots)) frame.slots[index] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [frame.slots[index] as T, (next) => {
      if (!frame.mounted) { lateStateWrites += 1; return; }
      const value = typeof next === "function" ? (next as (previous: T) => T)(frame.slots[index] as T) : next;
      if (!Object.is(value, frame.slots[index])) dirty = true;
      frame.slots[index] = value;
    }];
  }
  function useRef<T>(initial: T): { current: T } {
    const { frame, index } = slot();
    if (!(index in frame.slots)) frame.slots[index] = { current: initial };
    return frame.slots[index] as { current: T };
  }
  function useMemo<T>(create: () => T, deps: DependencyList): T {
    const { frame, index } = slot();
    const prior = frame.slots[index] as { value: T; deps: DependencyList } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) frame.slots[index] = { value: create(), deps };
    return (frame.slots[index] as { value: T }).value;
  }
  function useCallback<T>(callback: T, deps: DependencyList): T {
    const { frame, index } = slot();
    const prior = frame.slots[index] as { value: T; deps: DependencyList } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) frame.slots[index] = { value: callback, deps };
    return (frame.slots[index] as { value: T }).value;
  }
  function useEffect(effect: EffectCallback, deps?: DependencyList) {
    const { frame, index } = slot();
    const prior = frame.effects.get(index);
    if (prior && sameDeps(prior.deps, deps)) return;
    effects.push(() => {
      if (!frame.mounted) return;
      prior?.cleanup?.();
      const cleanup = effect();
      frame.effects.set(index, { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined });
    });
  }
  const fetchSeam: typeof fetch = (input, init) => {
    const method = init?.method ?? "GET";
    const url = String(input);
    assert.ok(method === "GET" || method === "PATCH", "this checker must not trigger booking, payment, or destructive requests");
    // The availability worklist is its own read (see loadAvailability); an
    // empty answer keeps it out of the budget/booking sequences under test.
    if (method === "GET" && /^\/api\/production\/projects\/crew-recovery-project-[ab]\/crew\/availability$/.test(url)) {
      return Promise.resolve(new Response(JSON.stringify({ requests: [] }), { status: 200, headers: { "Content-Type": "application/json" } }));
    }
    // Start packet status is another independent read; answer it empty too.
    if (method === "GET" && /^\/api\/production\/projects\/crew-recovery-project-[ab]\/crew\/start-packet$/.test(url)) {
      return Promise.resolve(new Response(JSON.stringify({ statuses: [] }), { status: 200, headers: { "Content-Type": "application/json" } }));
    }
    assert.match(url, method === "GET" ? /^\/api\/production\/projects\/crew-recovery-project-[ab]\/budget$/ : /^\/api\/production\/projects\/crew-recovery-project-a\/crew\/crew-booking-a$/);
    return new Promise<Response>((resolve, reject) => (method === "GET" ? reads : writes).push({
      url, method, credentials: init?.credentials, contentType: new Headers(init?.headers).get("Content-Type"),
      body: typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {}, resolve, reject,
    }));
  };
  function compile(file: string) {
    return ts.transpileModule(readFileSync(file, "utf8"), {
      fileName: file,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText;
  }
  const moduleCache = new Map<string, unknown>();
  const scopedRequire = (id: string): unknown => {
    if (id === "react") return { ...runtimeRequire("react"), useState, useRef, useEffect, useMemo, useCallback, useId: () => useRef("crew-load-notice").current };
    if (id === "sonner") return { toast: { error: (message: string) => notices.push(message) } };
    if (id === "next/link") return { __esModule: true, default: "a" };
    if (id === "@/components/admin/ConfirmDialog") return { useConfirmDialog: () => ({ confirm: async () => false, ConfirmDialogEl: null }) };
    if (id === "@/components/crew/CrewBotPanel") return { __esModule: true, default: "crew-bot-panel" };
    if (id === "@/components/admin/ai/AssistRow") return { __esModule: true, default: () => null };
    if (id === "./BookingsTab") return { __esModule: true, default: "bookings-tab" };
    if (id === "@/components/production/TimecardsPanel") return { __esModule: true, default: "timecards-panel" };
    if (id === "@/components/admin/production/CrewSelector" || id === "@/components/admin/production/ProjectPersonSearchField") return { __esModule: true, default: () => null };
    // The "+ Add crew" sheet: closed in every case here, and it calls the real
    // React hooks, which this hand-rolled renderer cannot host.
    if (id === "@/components/admin/DialogShell") return { __esModule: true, default: () => null };
    if (id === "@/components/app/LoadFailureNotice" || id === "@/components/app/EmptyState") {
      if (!moduleCache.has(id)) {
        const output = {};
        new Function("require", "exports", compile(path.resolve(`${id.slice(2)}.tsx`)))(scopedRequire, output);
        moduleCache.set(id, output);
      }
      return moduleCache.get(id);
    }
    return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
  };
  const output: { default?: (input: CrewTabProps) => ReactNode } = {};
  new Function("require", "exports", "fetch", compile(componentPath))(scopedRequire, output, fetchSeam);
  assert.ok(output.default);
  const component = output.default;

  function blurHost(host: Host, relatedTarget: Host | null = null) {
    let stopped = false;
    for (let currentHost: Host | null = host; currentHost && !stopped; currentHost = currentHost.parentElement) {
      currentHost.node.props.onBlur?.({ target: host, currentTarget: currentHost, relatedTarget, preventDefault() {}, stopPropagation() { stopped = true; } });
    }
  }
  function renderComponent(fn: Component, input: ElementProps, key: string, parent: Host | null): ReactNode {
    const previous = current;
    const frame = frames.get(key) ?? { slots: [], effects: new Map(), index: 0, mounted: true };
    frames.set(key, frame); activeFrames.add(key);
    frame.index = 0; frame.mounted = true; current = frame;
    const value = fn(input);
    current = previous;
    const result = renderNode(value, `${key}/render`, parent);
    if (input.ariaLabel && typeof input.rawValue === "string") cellTrees.set(input.ariaLabel, result);
    return result;
  }
  function renderNode(node: ReactNode, key: string, parent: Host | null): ReactNode {
    if (Array.isArray(node)) return node.map((child, index) => renderNode(child, `${key}/${isValidElement(child) ? child.key ?? index : index}`, parent));
    if (!isValidElement<ElementProps>(node)) return node;
    if (typeof node.type === "function") return renderComponent(node.type as Component, node.props, `${key}:${node.type.name}`, parent);
    if (typeof node.type !== "string") return cloneElement(node, { children: renderNode(node.props.children, `${key}/children`, parent) });
    let host = hosts.get(key);
    if (!host) {
      host = {
        node, parentElement: parent, value: "",
        contains(other: unknown) {
          for (let candidate = other as Host | null; candidate; candidate = candidate.parentElement) if (candidate === this) return true;
          return false;
        },
        focus() {}, blur() { blurHost(this); },
      };
      hosts.set(key, host);
    }
    host.parentElement = parent; host.value = String(node.props.value ?? "");
    const rendered = cloneElement(node, { children: renderNode(node.props.children, `${key}/children`, host) });
    host.node = rendered; nodeHosts.set(rendered, host);
    if (typeof node.props.ref === "function") node.props.ref(host);
    else if (node.props.ref) node.props.ref.current = host;
    return rendered;
  }
  function cleanFrame(frame: HookFrame) {
    for (const effect of frame.effects.values()) effect.cleanup?.();
    frame.effects.clear(); frame.mounted = false;
  }
  function render() {
    if (!mounted) return;
    let passes = 0;
    do {
      dirty = false; activeFrames.clear(); cellTrees.clear();
      tree = renderComponent(() => component(props), {}, "root", null);
      for (const [key, frame] of frames) if (!activeFrames.has(key) && frame.mounted) cleanFrame(frame);
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 12, "the live component render must settle");
    } while (dirty);
  }
  const cell = (field: Field) => cellTrees.get(labelFor(field));
  const input = (field: Field) => elements(cell(field)).find((node) => (node.type === "input" || node.type === "textarea") && node.props["aria-label"] === labelFor(field));
  const control = (field: Field, kind: "save" | "cancel") => elements(cell(field)).find((node) => node.type === "button" && (kind === "save" ? /^(save\b|saving\b|retry\b|try again\b)/i : /^cancel\b/i).test(normalize(node)));
  function hostFor(node: Element): Host { const host = nodeHosts.get(node); assert.ok(host, "rendered controls must have a host"); return host; }
  function keyOn(node: Element, key: string) {
    const host = hostFor(node);
    node.props.onKeyDown?.({ key, target: host, currentTarget: host, relatedTarget: null, preventDefault() {}, stopPropagation() {} });
  }
  function clickOn(node: Element) {
    if (node.props.disabled) return;
    const host = hostFor(node);
    let prevented = false;
    const event: UiEvent = { target: host, currentTarget: host, relatedTarget: null, preventDefault() { prevented = true; }, stopPropagation() {} };
    node.props.onClick?.(event);
    if (!prevented && node.type === "button" && node.props.type !== "button") {
      for (let parent = host.parentElement; parent; parent = parent.parentElement) {
        if (parent.node.type === "form") { parent.node.props.onSubmit?.({ ...event, currentTarget: parent }); break; }
      }
    }
  }
  async function flush() { await new Promise<void>((resolve) => setImmediate(resolve)); render(); }
  render();
  const toggle = elements(tree).find((node) => node.type === "button" && normalize(node).includes("Project Crew"));
  assert.ok(toggle, "the actual roster disclosure must exist"); clickOn(toggle); render();
  return {
    reads, writes, notices,
    updates: () => updates,
    lateStateWrites: () => lateStateWrites,
    text: () => normalize(tree),
    snapshot() {
      const rows = elements(tree).find((node) => node.type === "crew-bot-panel")?.props.crew;
      assert.ok(rows, "the real parent must expose its current crew to CrewBotPanel");
      return structuredClone(rows);
    },
    invariantControls() {
      return elements(tree).filter((node) => node.type === "a" && /Memo|Invoice|Documents|Payment closeout/.test(normalize(node))).map((node) => ({ label: normalize(node), href: node.props.href }));
    },
    rowStatuses: () => elements(tree).filter((node) => node.type === "select").map((node) => node.props.value),
    paymentActions: () => elements(tree).filter((node) => node.type === "button" && /^(Mark paid|Remove)$/.test(normalize(node))).map(normalize),
    value: (field: Field) => input(field)?.props.value,
    inlineErrors: (field: Field) => elements(cell(field)).filter((node) => node.props.role === "alert").map(normalize),
    alerts: () => elements(tree).filter((node) => node.props.role === "alert").map(normalize),
    budgetLinks: () => elements(tree).filter((node) => node.type === "a" && node.props.href?.includes("tab=budget")).map((node) => node.props.href),
    budgetText: () => elements(tree).filter((node) => node.type === "a" && node.props.href?.includes("tab=budget")).map(normalize).join(" "),
    control,
    open(field: Field) {
      const node = elements(cell(field)).find((entry) => entry.type === "button" && entry.props["aria-label"] === labelFor(field));
      assert.ok(node, "the actual field display must expose its editor"); clickOn(node); render();
    },
    change(field: Field, value: string) {
      const node = input(field); assert.ok(node?.props.onChange, "the inline draft input must remain mounted");
      const host = hostFor(node); host.value = value;
      node.props.onChange({ target: host, currentTarget: host, relatedTarget: null, preventDefault() {}, stopPropagation() {} }); render();
    },
    key(field: Field, key: string) { const node = input(field); assert.ok(node?.props.onKeyDown); keyOn(node, key); render(); },
    blur(field: Field, target?: "save" | "cancel") {
      const node = input(field); assert.ok(node);
      const related = target ? control(field, target) : undefined;
      if (target) assert.ok(related, `the editor needs its own ${target} control`);
      blurHost(hostFor(node), related ? hostFor(related) : null); render();
    },
    burst(field: Field) {
      const node = input(field); assert.ok(node?.props.onKeyDown);
      const save = control(field, "save");
      keyOn(node, "Enter"); keyOn(node, "Enter"); blurHost(hostFor(node));
      if (save) clickOn(save);
      render();
    },
    escapeAndBlur(field: Field) {
      const node = input(field); assert.ok(node?.props.onKeyDown);
      keyOn(node, "Escape"); blurHost(hostFor(node)); render();
    },
    click(field: Field, kind: "save" | "cancel") {
      const node = control(field, kind); assert.ok(node, `a visible ${kind} control must be available`);
      assert.ok(!node.props.disabled, `${kind} must be enabled when no save is pending`); clickOn(node); render();
    },
    retryBudget() {
      const node = elements(tree).find((entry) => entry.type === "button" && /^(?:retry\b|load\b.*labor budget.*again\b)/i.test(normalize(entry)));
      assert.ok(node, "a failed labor read must expose its real Retry control"); clickOn(node); render();
    },
    setProject(next: string) { props.projectId = next; render(); },
    unmount() { for (const frame of frames.values()) if (frame.mounted) cleanFrame(frame); mounted = false; tree = null; },
    async respondWrite(index: number, status = 200, body?: unknown) {
      const request = writes[index]; assert.ok(request, `write ${index} must exist`);
      request.resolve(Response.json(body ?? { ...originalCrew[0], ...request.body }, { status })); await flush();
    },
    async rejectWrite(index: number) { assert.ok(writes[index]); writes[index].reject(new TypeError("Failed to fetch: private runtime detail")); await flush(); },
    async respondRead(index: number, status: number, body: unknown) { assert.ok(reads[index]); reads[index].resolve(Response.json(body, { status })); await flush(); },
    async invalidReadJson(index: number) { assert.ok(reads[index]); reads[index].resolve(new Response("not-json", { status: 200 })); await flush(); },
    async rejectRead(index: number) { assert.ok(reads[index]); reads[index].reject(new TypeError("Failed to fetch: private runtime detail")); await flush(); },
  };
}

function editing(field: Field, draft = drafts[field]) {
  const ui = mountCrew(); ui.open(field); ui.change(field, draft); return ui;
}
function expectedRows(field: Field, value: number | string | null = accepted[field]) {
  return [{ ...originalCrew[0], [field]: value }, originalCrew[1]];
}

for (const field of fields) {
  test(`${field}: pending save retains the editor and confirmed row until success`, async () => {
    const ui = editing(field); const links = ui.invariantControls();
    ui.key(field, "Enter");
    assert.equal(ui.writes.length, 1);
    assert.equal(ui.writes[0].url, `/api/production/projects/${projectId}/crew/crew-booking-a`);
    assert.equal(ui.writes[0].method, "PATCH");
    assert.equal(ui.writes[0].credentials, "include");
    assert.equal(ui.writes[0].contentType, "application/json");
    assert.deepEqual(ui.writes[0].body, { [field]: accepted[field] });
    assert.equal(ui.value(field), drafts[field], "pending is not saved; keep the exact draft mounted");
    assert.deepEqual(ui.snapshot(), originalCrew, "the confirmed row must not change optimistically");
    assert.equal(ui.updates(), 0);
    await ui.respondWrite(0);
    assert.equal(ui.value(field), undefined, "close the editor only after acceptance");
    assert.deepEqual(ui.snapshot(), expectedRows(field));
    assert.equal(ui.updates(), 1);
    assert.deepEqual(ui.invariantControls(), links);
    assert.deepEqual(ui.rowStatuses(), ["booked", "held"]);
    assert.deepEqual(ui.paymentActions(), ["Mark paid", "Remove", "Mark paid", "Remove"]);
  });

  test(`${field}: authored refusal retains draft, safe toast, retry and cancel; retry can succeed`, async () => {
    const ui = editing(field); ui.key(field, "Enter");
    await ui.respondWrite(0, 409, { error: authoredRefusal });
    assert.equal(ui.value(field), drafts[field], "a refused save must not discard the draft");
    assert.ok(ui.notices.includes(authoredRefusal), "keep the existing failed-write toast");
    assert.ok(ui.inlineErrors(field).some((error) => error.includes(authoredRefusal)), "the open editor needs persistent authored feedback");
    assert.ok(ui.control(field, "save")); assert.ok(ui.control(field, "cancel"));
    assert.deepEqual(ui.snapshot(), originalCrew); assert.equal(ui.updates(), 0);
    ui.click(field, "save");
    assert.equal(ui.writes.length, 2); assert.deepEqual(ui.writes[1].body, ui.writes[0].body);
    assert.equal(ui.value(field), drafts[field]);
    await ui.respondWrite(1);
    assert.deepEqual(ui.snapshot(), expectedRows(field)); assert.equal(ui.updates(), 1);
    assert.equal(ui.value(field), undefined); assert.deepEqual(ui.inlineErrors(field), []);
  });

  test(`${field}: network failure keeps the exact draft and exposes safe recovery`, async () => {
    const ui = editing(field); ui.key(field, "Enter"); await ui.rejectWrite(0);
    assert.equal(ui.value(field), drafts[field]);
    assert.ok(ui.notices.some((message) => /could not save|could not reach/i.test(message)));
    assert.match(ui.inlineErrors(field).join(" "), /could not save|could not reach/i);
    assert.doesNotMatch([...ui.notices, ...ui.inlineErrors(field)].join(" "), /Failed to fetch|TypeError|private runtime detail/i);
    assert.ok(ui.control(field, "save")); assert.ok(ui.control(field, "cancel"));
    assert.deepEqual(ui.snapshot(), originalCrew); assert.equal(ui.updates(), 0);
  });

  test(`${field}: repeated Enter, blur and Save submit once while pending`, async () => {
    const ui = editing(field); ui.burst(field);
    assert.equal(ui.writes.length, 1, "pre-render callbacks must share a synchronous pending guard");
    assert.equal(ui.value(field), drafts[field]);
    await ui.respondWrite(0); assert.equal(ui.updates(), 1);
  });

  test(`${field}: Escape and its blur discard without saving`, () => {
    const ui = editing(field); ui.escapeAndBlur(field);
    assert.equal(ui.writes.length, 0); assert.equal(ui.value(field), undefined);
    assert.deepEqual(ui.snapshot(), originalCrew);
    ui.open(field); assert.equal(ui.value(field), String(originalCrew[0][field]));
  });

  test(`${field}: unchanged input closes without a write`, () => {
    const ui = mountCrew(); ui.open(field); ui.key(field, "Enter");
    assert.equal(ui.writes.length, 0); assert.equal(ui.value(field), undefined);
    assert.deepEqual(ui.snapshot(), originalCrew);
  });

  for (const target of ["save", "cancel"] as const) {
    test(`${field}: focusing its own ${target} control must not submit on blur`, async () => {
      const ui = editing(field); ui.blur(field, target);
      assert.equal(ui.writes.length, 0, "internal editor focus is not a save action");
      assert.equal(ui.value(field), drafts[field]);
      ui.click(field, target);
      if (target === "save") {
        assert.equal(ui.writes.length, 1); await ui.respondWrite(0);
        assert.deepEqual(ui.snapshot(), expectedRows(field));
      } else {
        assert.equal(ui.writes.length, 0); assert.deepEqual(ui.snapshot(), originalCrew);
      }
      assert.equal(ui.value(field), undefined);
    });
  }

  test(`${field}: leaving the editor still saves the changed value`, async () => {
    const ui = editing(field); ui.blur(field);
    assert.equal(ui.writes.length, 1); assert.equal(ui.value(field), drafts[field]);
    await ui.respondWrite(0); assert.deepEqual(ui.snapshot(), expectedRows(field));
  });
}

for (const field of ["dayRate", "kitFee"] as const) {
  for (const draft of ["-5", "-0.01", "not-a-number", "75oops", "1.2.3", "Infinity"]) {
    test(`${field}: invalid money ${JSON.stringify(draft)} stays editable without a write`, () => {
      const ui = editing(field, draft); ui.key(field, "Enter");
      assert.equal(ui.writes.length, 0, "invalid money must not reach the existing API");
      assert.equal(ui.value(field), draft, "validation must not silently close the editor");
      assert.match(ui.inlineErrors(field).join(" "), /valid|number|amount|non-negative|zero|positive|format/i);
      assert.ok(ui.control(field, "save")); assert.ok(ui.control(field, "cancel"));
      assert.deepEqual(ui.snapshot(), originalCrew);
    });
  }
  // Currency symbols/separators exercise the existing parser's compatibility
  // path. They do not claim a native number input lets a user type those glyphs.
  for (const [draft, value] of [["$1,234.56", 1234.56], ["73.19", 73.19], ["0", 0], ["", null], ["  ", null]] as const) {
    test(`${field}: compatible draft ${JSON.stringify(draft)} keeps the dollar/null payload`, async () => {
      const ui = editing(field, draft); ui.key(field, "Enter");
      assert.equal(ui.writes.length, 1); assert.deepEqual(ui.writes[0].body, { [field]: value });
      await ui.respondWrite(0); assert.deepEqual(ui.snapshot(), expectedRows(field, value));
    });
  }
}

test("a blank note clears to null without changing the booking", async () => {
  const ui = editing("notes", "   "); ui.key("notes", "Enter");
  assert.deepEqual(ui.writes[0].body, { notes: null });
  await ui.respondWrite(0); assert.deepEqual(ui.snapshot(), expectedRows("notes", null));
});

test("Cancel after a refusal discards the draft and leaves the saved value available to edit", async () => {
  const ui = editing("notes"); ui.key("notes", "Enter"); await ui.respondWrite(0, 409, { error: authoredRefusal });
  ui.click("notes", "cancel");
  assert.equal(ui.writes.length, 1); assert.equal(ui.value("notes"), undefined);
  assert.deepEqual(ui.snapshot(), originalCrew); assert.equal(ui.updates(), 0);
  ui.open("notes"); assert.equal(ui.value("notes"), originalCrew[0].notes);
  assert.deepEqual(ui.inlineErrors("notes"), []);
});

for (const refused of fields) {
  for (const saved of fields.filter((field) => field !== refused)) {
    test(`late ${refused} refusal cannot roll back a successfully saved ${saved}`, async () => {
      const ui = editing(refused); ui.key(refused, "Enter");
      ui.open(saved); ui.change(saved, drafts[saved]); ui.key(saved, "Enter");
      assert.equal(ui.writes.length, 2);
      await ui.respondWrite(1); await ui.respondWrite(0, 409, { error: authoredRefusal });
      assert.deepEqual(ui.snapshot(), expectedRows(saved), "a field failure owns no other field's rollback");
      assert.equal(ui.value(refused), drafts[refused]); assert.equal(ui.value(saved), undefined);
      assert.equal(ui.updates(), 1);
    });
  }
}

test("budget 404 explains the first budget and links to this project's real controls", async () => {
  const ui = mountCrew(); await ui.respondRead(0, 404, { error: "Not found" });
  assert.deepEqual(ui.alerts(), [], "a missing first budget is not a failed request");
  assert.match(ui.text(), /no (?:labor )?budget/i);
  assert.match(ui.text(), /Create Blank Budget/);
  assert.match(ui.text(), /Import from Estimate/);
  assert.match(ui.text(), /available|existing estimate|if .*estimate|when .*estimate/i);
  assert.match(ui.text(), /(?:crew.*(?:continue|still|keep)|(?:continue|keep|still).*crew)/i);
  assert.ok(ui.budgetLinks().length > 0);
  assert.ok(ui.budgetLinks().every((href) => href === `/app/production/projects/${projectId}?tab=budget`));
  assert.doesNotMatch(ui.text(), /Not Loaded|failed request|left in budget|\$0\b/i);
  assert.deepEqual(ui.snapshot(), originalCrew); assert.equal(ui.writes.length, 0);
});

for (const status of [401, 403, 409, 500]) {
  test(`budget ${status} remains an authored load failure with retry`, async () => {
    const ui = mountCrew(); await ui.respondRead(0, status, { error: "The labor budget is temporarily unavailable." });
    assert.match(ui.alerts().join(" "), /Not Loaded.*temporarily unavailable/i);
    assert.doesNotMatch(ui.text(), /no (?:labor )?budget|Create Blank Budget|left in budget/i);
    ui.retryBudget(); assert.equal(ui.reads.length, 2);
    assert.equal(ui.reads[1].url, `/api/production/projects/${projectId}/budget`);
    assert.equal(ui.reads[1].credentials, "include");
    await ui.respondRead(1, 200, budget());
    assert.deepEqual(ui.alerts(), []); assert.match(ui.budgetText(), /Budget \$1,500/);
    assert.match(ui.budgetText(), /Actual so far \$200/); assert.match(ui.budgetText(), /Left in budget \$1,300/);
  });
}

test("budget network failure uses safe load copy and retry, never a fake empty budget", async () => {
  const ui = mountCrew(); await ui.rejectRead(0);
  assert.match(ui.alerts().join(" "), /Not Loaded.*could not be loaded/i);
  assert.doesNotMatch(ui.text(), /Failed to fetch|private runtime detail|no (?:labor )?budget|left in budget/i);
  ui.retryBudget(); assert.equal(ui.reads.length, 2);
});

for (const [name, body] of [
  ["null", null], ["empty object", {}], ["array", []], ["null lines", { lineItems: null }],
  ["null line", { lineItems: [null] }],
  ["nonnumeric labor rate", { lineItems: [{ ...line("B", 100), rate: "not-a-number" }] }],
] as const) {
  test(`budget invalid response (${name}) is a retryable failure, not invented totals`, async () => {
    const ui = mountCrew(); await ui.respondRead(0, 200, body);
    assert.match(ui.alerts().join(" "), /Not Loaded|could not be loaded/i);
    assert.doesNotMatch(ui.text(), /no (?:labor )?budget|Left in budget|\$NaN|Create Blank Budget/i);
    ui.retryBudget(); assert.equal(ui.reads.length, 2);
  });
}

test("invalid budget JSON is a visible safe load failure", async () => {
  const ui = mountCrew(); await ui.invalidReadJson(0);
  assert.match(ui.alerts().join(" "), /Not Loaded|could not be loaded/i);
  assert.doesNotMatch(ui.text(), /SyntaxError|Unexpected token|not-json|no (?:labor )?budget/i);
  ui.retryBudget(); assert.equal(ui.reads.length, 2);
});

test("successful labor context retains real category totals and the project Budget link", async () => {
  const ui = mountCrew(); await ui.respondRead(0, 200, { lineItems: [line("B", 1000, 200), line("C", 500), line("D", 900, 100)], burdenProfile: null });
  assert.deepEqual(ui.alerts(), []);
  assert.match(ui.budgetText(), /Budget \$1,500/);
  assert.match(ui.budgetText(), /Actual so far \$200/);
  assert.match(ui.budgetText(), /Left in budget \$1,300/);
  assert.deepEqual(ui.budgetLinks(), [`/app/production/projects/${projectId}?tab=budget`]);
});

for (const lineItems of [[], [line("D", 900, 100)]]) {
  test(`an existing budget with ${lineItems.length ? "only non-labor" : "no"} lines does not invent headroom or claim it is missing`, async () => {
    const ui = mountCrew(); await ui.respondRead(0, 200, { lineItems, burdenProfile: null });
    assert.deepEqual(ui.alerts(), []);
    assert.doesNotMatch(ui.text(), /Left in budget|\$0\b|no (?:labor )?budget|Create Blank Budget|Not Loaded/i);
  });
}

for (const outcome of ["success", "missing", "http-error", "network-error", "invalid"] as const) {
  test(`old project's late budget ${outcome} cannot replace the current project's totals`, async () => {
    const ui = mountCrew(); ui.setProject(projectB); assert.equal(ui.reads.length, 2);
    await ui.respondRead(1, 200, budget(2500, 500));
    const current = ui.budgetText(); assert.match(current, /Budget \$2,500/);
    if (outcome === "success") await ui.respondRead(0, 200, budget(1500, 200));
    else if (outcome === "missing") await ui.respondRead(0, 404, { error: "Not found" });
    else if (outcome === "http-error") await ui.respondRead(0, 500, { error: "Old project failure" });
    else if (outcome === "network-error") await ui.rejectRead(0);
    else await ui.invalidReadJson(0);
    assert.equal(ui.budgetText(), current); assert.deepEqual(ui.alerts(), []);
    assert.deepEqual(ui.budgetLinks(), [`/app/production/projects/${projectB}?tab=budget`]);
    assert.equal(ui.reads.length, 2); assert.equal(ui.writes.length, 0);
  });
}

for (const outcome of ["success", "missing", "http-error", "network-error"] as const) {
  test(`unmounted labor band ignores its late ${outcome} response`, async () => {
    const ui = mountCrew(); ui.unmount();
    if (outcome === "success") await ui.respondRead(0, 200, budget());
    else if (outcome === "missing") await ui.respondRead(0, 404, { error: "Not found" });
    else if (outcome === "http-error") await ui.respondRead(0, 500, { error: "Old load failure" });
    else await ui.rejectRead(0);
    assert.equal(ui.lateStateWrites(), 0, "effect cleanup must prevent post-unmount updates");
    assert.equal(ui.reads.length, 1); assert.equal(ui.updates(), 0); assert.equal(ui.text(), "");
  });
}

for (const field of ["dayRate", "kitFee"] as const) {
  test(`successful ${field} save refreshes labor context; refusal preserves its accepted totals`, async () => {
    const ui = mountCrew(); await ui.respondRead(0, 200, budget(1500, 200));
    ui.open(field); ui.change(field, drafts[field]); ui.key(field, "Enter");
    assert.equal(ui.reads.length, 1, "an unaccepted draft is not a new budget total");
    await ui.respondWrite(0);
    assert.equal(ui.reads.length, 2, "a count-preserving rate/fee save must reload its synced labor budget");
    assert.equal(ui.reads[1].url, `/api/production/projects/${projectId}/budget`);
    await ui.respondRead(1, 200, budget(2000, 200));
    assert.match(ui.budgetText(), /Budget \$2,000/); assert.match(ui.budgetText(), /Left in budget \$1,800/);
    const confirmed = ui.budgetText();
    ui.open(field); ui.change(field, "999.99"); ui.key(field, "Enter");
    await ui.respondWrite(1, 409, { error: authoredRefusal });
    assert.equal(ui.reads.length, 2, "refused writes must not claim or refetch new totals");
    assert.equal(ui.budgetText(), confirmed); assert.equal(ui.value(field), "999.99");
  });
}

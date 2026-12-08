import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import {
  cloneElement, createElement, isValidElement, type DependencyList, type EffectCallback,
  type ReactElement, type ReactNode, type SetStateAction,
} from "react";
import ts from "typescript";

const directory = "app/app/production/projects/[id]/callsheets/[callSheetId]";
const clientPath = directory + "/CallSheetDetailClient.tsx";
const selectorPath = "components/admin/production/CrewSelector.tsx";
const extrasPath = directory + "/CallSheetEditorExtras.tsx";
const noticePath = "components/app/LoadFailureNotice.tsx";
const sourceRoot = process.env.PE_CALL_SHEET_CREW_RECOVERY_TEST_SOURCE_ROOT ?? process.cwd();
const runtimeRequire = createRequire(import.meta.url);
const sheetId = "crew-recovery-sheet";
const endpoint = "/api/production/callsheets/" + sheetId;
const refusal = "This project is closed. Reopen it before changing its call sheet.";
const refreshRefusal = "The updated crew list could not be loaded. Please retry the refresh.";
const choices = [
  { id: "fictional-avery", name: "Avery Fixture", role: "Gaffer", dayRate: 500, phone: "555-0101", email: "avery@example.invalid" },
  { id: "fictional-casey", name: "Casey Fixture", role: "Sound Mixer", dayRate: 600, phone: "555-0102", email: "casey@example.invalid" },
];
type Choice = (typeof choices)[number];
type InheritedRow = { id: string; crewMemberId: string | null; name: string; role: string; callTime: string | null; notes: null; phone: string | null; email: string | null };
type CrewRow = {
  id: string; crewMemberId: string | null; name: string; role: string; callTime: string;
  notes: string | null; phone?: string | null; email?: string | null;
  crewMember?: { id: string; name: string; phone: string; email: string };
};
const initialSheet = {
  id: sheetId, projectId: "crew-recovery-project", callTime: "07:00", status: "draft",
  project: { id: "crew-recovery-project", title: "Fictional crew recovery project" },
  shootDate: "2026-10-03T12:00:00.000Z", crewCalls: [] as CrewRow[], inheritedCrew: [] as InheritedRow[],
  dayIndicator: { day: 2, total: 3 },
  scheduleBlocks: [{ id: "fixture-block", blockType: "scene", startTime: "08:00", endTime: "09:00", title: "Fictional scene", description: null, locationName: "Fixture stage" }],
  equipmentNotes: "Original equipment notes", parkingNotes: "Original parking notes",
};
type Sheet = typeof initialSheet;
type Props = {
  children?: ReactNode; id?: string; htmlFor?: string; role?: string; type?: string;
  value?: string; checked?: boolean; disabled?: boolean;
  onClick?: () => unknown; onChange?: (event: { target: { value: string } }) => unknown;
  onSubmit?: (event: { preventDefault(): void }) => unknown;
  [key: string]: unknown;
};
type Element = ReactElement<Props>;
type Component = (props: Props) => ReactNode;
type Frame = { slots: unknown[]; index: number };
type Request = {
  method: string; url: string; body: unknown; settled: boolean;
  resolve(response: Response): void; reject(error: Error): void;
};
const compiled = new Map([clientPath, selectorPath, extrasPath, noticePath].map((relative) => {
  const file = path.join(sourceRoot, relative);
  // Expose the unchanged private component only inside this test's compiled module.
  const source = readFileSync(file, "utf8") + (relative === clientPath ? "\nexport { CrewListSection as __CrewListSection };\n" : "");
  return [relative, ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText];
}));
const liveComponents = new Set(["CrewListSection", "CrewSelector", "SectionFrame", "SectionAction", "PullStrip", "LoadFailureNotice"]);
const sameDeps = (a: DependencyList | undefined, b: DependencyList | undefined) =>
  !!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Props>(node)) return [];
  return [node, ...elements(node.props.children)];
}
function textContent(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(textContent).join("");
  if (isValidElement<Props>(node)) return textContent(node.props.children);
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}
function rawCrew(choice: Choice, id = "call-" + choice.id): CrewRow {
  return { id, crewMemberId: choice.id, name: choice.name, role: choice.role, callTime: "07:00", notes: null };
}

// This recovery harness disables semantic provider calls and preserves the
// component's literal fallback. Real JEV behavior is covered by the dedicated
// search tests and browser checks.
function literalSearch() {
  return {
    filter<T>(rows: readonly T[], _id: (row: T) => string, literal: (row: T) => boolean): T[] {
      return rows.filter(literal);
    },
    matches(_id: string, literal: boolean): boolean {
      return literal;
    },
  };
}

/**
 * Real CrewListSection and CrewSelector modules, hooks, effects, rendered controls,
 * callbacks, and section/notice wrappers run together. Only React scheduling,
 * the parent state fixture, dialog focus, unrelated imports, and fetch are seams.
 * A rejection observer on the actual cross-component callback returns its original
 * promise unchanged; it prevents the known discarded promise from aborting Node
 * before the gate can assert the visible refusal state. It supplies no success.
 * No API handler, browser, provider, database, or collection delete is invoked.
 */
async function mountCrew(options: { legacy?: "void" | "async-void" | "single"; crewCalls?: CrewRow[]; inheritedCrew?: InheritedRow[] } = {}) {
  const frames = new Map<string, Frame>();
  const effects: Array<() => void> = [];
  const requests: Request[] = [];
  const unexpected: string[] = [];
  const callbackErrors: unknown[] = [];
  const legacySelections: unknown[] = [];
  let legacyCloseCount = 0;
  let finishLegacy: (() => void) | undefined;
  const legacyPending = new Promise<void>((resolve) => { finishLegacy = resolve; });
  let current: Frame | undefined;
  let tree: ReactNode;
  let dirty = false;
  let idCounter = 0;
  let activeFrames = new Set<string>();
  let sheet = { ...structuredClone(initialSheet), crewCalls: structuredClone(options.crewCalls ?? []), inheritedCrew: structuredClone(options.inheritedCrew ?? []) };
  let updateSheet: (next: SetStateAction<Sheet>) => void;
  function slot() {
    assert.ok(current, "hooks must execute inside an actual mounted component");
    return { frame: current, index: current.index++ };
  }
  function useState<T>(initial: T | (() => T)): [T, (next: SetStateAction<T>) => void] {
    const { frame, index } = slot();
    if (!(index in frame.slots)) frame.slots[index] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [frame.slots[index] as T, (next) => {
      const value = typeof next === "function" ? (next as (prior: T) => T)(frame.slots[index] as T) : next;
      if (!Object.is(value, frame.slots[index])) dirty = true;
      frame.slots[index] = value;
    }];
  }
  function useRef<T>(initial: T): { current: T } {
    const { frame, index } = slot();
    if (!(index in frame.slots)) frame.slots[index] = { current: initial };
    return frame.slots[index] as { current: T };
  }
  function memoized<T>(factory: () => T, deps: DependencyList): T {
    const { frame, index } = slot();
    const prior = frame.slots[index] as { value: T; deps: DependencyList } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) frame.slots[index] = { value: factory(), deps };
    return (frame.slots[index] as { value: T }).value;
  }
  function useEffect(effect: EffectCallback, deps?: DependencyList) {
    const { frame, index } = slot();
    const prior = frame.slots[index] as { deps?: DependencyList; cleanup?: () => void } | undefined;
    if (prior && sameDeps(prior.deps, deps)) return;
    effects.push(() => {
      prior?.cleanup?.();
      const cleanup = effect();
      frame.slots[index] = { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined };
    });
  }
  function useId() {
    const { frame, index } = slot();
    if (!(index in frame.slots)) frame.slots[index] = "fixture-label-" + ++idCounter;
    return frame.slots[index] as string;
  }
  const fetchSeam: typeof fetch = (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (method === "GET" && url === "/api/people/crew") return Promise.resolve(Response.json(choices));
    const allowed = (method === "POST" && (url === endpoint + "/crew" || url === endpoint + "/import-crew"))
      || (method === "GET" && url === endpoint)
      || (method === "PATCH" && url.startsWith(endpoint + "/crew/"));
    if (!allowed) unexpected.push(method + " " + url);
    if (init?.credentials !== "include") unexpected.push("crew request lost session credentials");
    if ((method === "PATCH" || url === endpoint + "/crew") && new Headers(init?.headers).get("Content-Type") !== "application/json") {
      unexpected.push("crew write lost its JSON contract");
    }
    const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    return new Promise<Response>((resolve, reject) => requests.push({ method, url, body, resolve, reject, settled: false }));
  };
  const moduleCache = new Map<string, Record<string, unknown>>();
  function evaluate(relative: string): Record<string, unknown> {
    const cached = moduleCache.get(relative);
    if (cached) return cached;
    const output = compiled.get(relative);
    assert.ok(output, "the gate may evaluate only its named live modules");
    const exports: Record<string, unknown> = {};
    moduleCache.set(relative, exports);
    new Function("require", "exports", "fetch", "console", "window", "document", output)(scopedRequire, exports, fetchSeam, { ...console, error() {} }, { location: { hash: "" }, addEventListener() {}, removeEventListener() {} }, { addEventListener() {}, removeEventListener() {} });
    return exports;
  }
  function scopedRequire(id: string): unknown {
    if (id === "react") return {
      ...runtimeRequire("react"), useState, useRef, useEffect, useId, useMemo: memoized,
      useCallback: <T,>(callback: T, deps: DependencyList) => memoized(() => callback, deps),
    };
    if (id === "./CallSheetEditorExtras") return evaluate(extrasPath);
    if (id === "@/components/admin/production/CrewSelector") return evaluate(selectorPath);
    if (id === "@/components/app/LoadFailureNotice") return evaluate(noticePath);
    if (id === "@/lib/search/use-jev-search") return { useJevSearch: literalSearch };
    if (id === "@/lib/use-dialog-a11y") return { useDialogA11y() {} };
    if (id === "next/navigation") return { useRouter: () => ({ push: () => unexpected.push("router.push"), refresh: () => unexpected.push("router.refresh") }) };
    if (id === "next/link") return { __esModule: true, default: "a" };
    if (id === "@/components/admin/ConfirmDialog") return {
      useConfirmDialog: () => ({ confirm: async () => false, ConfirmDialogEl: null }),
    };
    if (id.startsWith("@/components/")) return { __esModule: true, default: "unrelated-component", ShareDocPanel: "unrelated-share", AdminPaperPage: "main" };
    return runtimeRequire(id.startsWith("@/") ? path.resolve(process.cwd(), id.slice(2)) : id);
  }
  const crewList = evaluate(clientPath).__CrewListSection as Component;
  const selector = evaluate(selectorPath).default as Component;
  assert.equal(typeof crewList, "function");
  assert.equal(typeof selector, "function");
  function FixtureRoot() {
    const [value, setValue] = useState(sheet);
    const [legacyOpen, setLegacyOpen] = useState(true);
    sheet = value; updateSheet = setValue;
    if (!options.legacy) return createElement(crewList, { callSheet: value, setCallSheet: setValue });
    if (!legacyOpen) return null;
    const onClose = () => { legacyCloseCount++; setLegacyOpen(false); };
    const onSelect = (selection: unknown) => { legacySelections.push(selection); };
    const onSelectMultiple = (selection: unknown) => {
      legacySelections.push(selection);
      return options.legacy === "async-void" ? legacyPending : undefined;
    };
    // No deferred-completion prop: existing consumers retain their default behavior.
    return createElement(selector, options.legacy === "single" ? { onSelect, onClose } : { onSelectMultiple, onClose });
  }
  function renderComponent(fn: Component, props: Props, key: string): ReactNode {
    const frameKey = key + ":" + fn.name;
    activeFrames.add(frameKey);
    const frame = frames.get(frameKey) ?? { slots: [], index: 0 };
    frames.set(frameKey, frame); frame.index = 0;
    const prior = current; current = frame;
    let result: ReactNode;
    try { result = fn(props); } finally { current = prior; }
    return renderNode(result, frameKey);
  }
  function renderNode(node: ReactNode, key: string): ReactNode {
    if (Array.isArray(node)) return node.map((child, index) => renderNode(child, key + "/" + (isValidElement(child) ? child.key ?? index : index)));
    if (!isValidElement<Props>(node)) return node;
    if (typeof node.type === "function") {
      const fn = node.type as Component;
      if (!liveComponents.has(fn.name)) return null;
      let props = node.props;
      if (fn.name === "CrewSelector" && typeof props.onSelectMultiple === "function") {
        const actual = props.onSelectMultiple as (items: unknown) => unknown;
        props = { ...props, onSelectMultiple: (items: unknown) => {
          const pending = actual(items);
          void Promise.resolve(pending).catch(() => undefined);
          return pending;
        } };
      }
      return renderComponent(fn, props, key);
    }
    return cloneElement(node, { children: renderNode(node.props.children, key + "/children") });
  }
  function render() {
    let passes = 0;
    do {
      dirty = false; activeFrames = new Set();
      tree = renderComponent(FixtureRoot, {}, "root");
      for (const [key, frame] of frames) if (!activeFrames.has(key)) {
        for (const item of frame.slots) (item as { cleanup?: () => void } | null)?.cleanup?.();
        frames.delete(key);
      }
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 15, "the actual crew render and effects must settle");
    } while (dirty);
  }
  function invoke(callback: () => unknown) {
    try { void Promise.resolve(callback()).catch((error: unknown) => callbackErrors.push(error)); }
    catch (error) { callbackErrors.push(error); }
    render();
  }
  function findButton(label: string | RegExp, scope = tree): Element {
    const found = elements(scope).find((node) => node.type === "button" && (typeof label === "string" ? textContent(node).trim() === label : label.test(textContent(node).trim())));
    assert.ok(found, "the actual UI must expose the action " + String(label));
    return found;
  }
  function clickNode(node: Element) {
    if (node.props.disabled) return false;
    assert.ok(node.props.onClick, "the actual control must have its callback");
    invoke(node.props.onClick);
    return true;
  }
  function form() { return elements(tree).find((node) => node.type === "form"); }
  function field(label: string) {
    const nodes = elements(form());
    const found = nodes.find((node) => node.type === "label" && textContent(node).trim() === label);
    assert.ok(found?.props.htmlFor, "the manual draft must retain its " + label + " control");
    const control = nodes.find((node) => node.props.id === found.props.htmlFor);
    assert.ok(control); return control;
  }
  function row(id: string) {
    const found = elements(tree).find((node) => (node.key === id || node.key === "cc:" + id));
    assert.ok(found, "the accepted crew row must remain rendered"); return found;
  }
  async function flush() {
    for (let turn = 0; turn < 2; turn++) {
      await new Promise<void>((resolve) => setImmediate(resolve)); render();
    }
    assert.deepEqual(unexpected, [], "crew recovery cannot invoke unrelated writes, reload/navigation, providers, or sends");
  }
  render(); await flush();
  return {
    requests, flush, legacySelections,
    sheet: () => sheet, text: () => textContent(tree),
    alerts: () => elements(tree).filter((node) => node.props.role === "alert").map(textContent).join(" "),
    dialog: () => elements(tree).find((node) => node.props.role === "dialog"),
    selectedCount: () => elements(tree).filter((node) => node.type === "input" && node.props.type === "checkbox" && node.props.checked).length,
    hasManualDraft: () => !!form(),
    manualValue: (label: string) => field(label).props.value,
    click: (label: string | RegExp) => clickNode(findButton(label)),
    select(name: string) {
      const found = elements(tree).find((node) => node.props.role === "button" && textContent(node).includes(name));
      assert.ok(found, "the actual selector must load the fictional existing crew member");
      clickNode(found);
    },
    editManual(label: string, value: string) {
      const control = field(label); assert.ok(control.props.onChange);
      control.props.onChange({ target: { value } }); render();
    },
    submitManual() {
      const currentForm = form(); assert.ok(currentForm?.props.onSubmit);
      const submit = elements(currentForm).find((node) => node.type === "button" && node.props.type === "submit");
      assert.ok(submit); if (submit.props.disabled) return false;
      invoke(() => currentForm.props.onSubmit?.({ preventDefault() {} })); return true;
    },
    editCallTime(id: string, value: string) {
      const scope = row(id);
      let control = elements(scope).find((node) => node.type === "input" && node.props.type === "time");
      if (!control) {
        clickNode(findButton(/\d.*:|Set call time/, scope));
        control = elements(row(id)).find((node) => node.type === "input" && node.props.type === "time");
      }
      assert.ok(control?.props.onChange); control.props.onChange({ target: { value } }); render();
    },
    callTimeDraft: (id: string) => elements(row(id)).find((node) => node.type === "input" && node.props.type === "time")?.props.value,
    saveCallTime: (id: string) => clickNode(findButton(/^Sav(?:e|ing)/, row(id))),
    changeOtherManualValues() {
      updateSheet((prev) => ({ ...prev, equipmentNotes: "Keep this newer equipment draft", parkingNotes: "Keep this newer parking draft" }));
      render();
    },
    assertHandled() { assert.deepEqual(callbackErrors, [], "crew callbacks must handle network failures without escaping rejection"); },
    finishLegacy() { finishLegacy?.(); },
    legacyCloseCount: () => legacyCloseCount,
    async respond(index: number, status: number | "network", body: unknown = {}) {
      await flush(); const request = requests[index];
      assert.ok(request, "the producer action must issue its actual request");
      assert.equal(request.settled, false, "a response must answer exactly one request"); request.settled = true;
      if (status === "network") request.reject(new TypeError("Fictional connection loss"));
      else request.resolve(Response.json(body, { status }));
      await flush();
    },
  };
}
type UI = Awaited<ReturnType<typeof mountCrew>>;
function assertRequest(ui: UI, index: number, method: string, suffix: string, body?: unknown) {
  const request = ui.requests[index]; assert.ok(request, "the expected crew request must actually occur");
  assert.equal(request.method, method); assert.equal(request.url, endpoint + suffix);
  if (body !== undefined) assert.deepEqual(request.body, body);
}
function assertPreservedSheet(ui: UI) {
  assert.deepEqual(ui.sheet().project, initialSheet.project);
  assert.deepEqual(ui.sheet().dayIndicator, initialSheet.dayIndicator);
  assert.deepEqual(ui.sheet().scheduleBlocks, initialSheet.scheduleBlocks);
  assert.equal(ui.sheet().equipmentNotes, "Keep this newer equipment draft");
  assert.equal(ui.sheet().parkingNotes, "Keep this newer parking draft");
}
function fillManual(ui: UI) {
  ui.click("Add crew manually");
  ui.editManual("Name *", "Morgan Manual"); ui.editManual("Role *", "1st AC");
  ui.editManual("Call Time *", "08:15"); ui.editManual("Notes", "Bring the fictional slate");
}
const manualBody = { crewMemberId: null, name: "Morgan Manual", role: "1st AC", callTime: "08:15", notes: "Bring the fictional slate" };
function assertManualDraft(ui: UI) {
  assert.equal(ui.hasManualDraft(), true, "a refused manual add must leave its form open");
  assert.equal(ui.manualValue("Name *"), manualBody.name); assert.equal(ui.manualValue("Role *"), manualBody.role);
  assert.equal(ui.manualValue("Call Time *"), manualBody.callTime); assert.equal(ui.manualValue("Notes"), manualBody.notes);
}

test("accepted manual add waits for its request and inserts one crew row", async () => {
  const ui = await mountCrew(); fillManual(ui);
  assert.equal(ui.submitManual(), true); await ui.flush();
  assertManualDraft(ui); assert.equal(ui.sheet().crewCalls.length, 0);
  assert.equal(ui.submitManual(), false, "a pending manual add must block a duplicate submit");
  assert.equal(ui.requests.length, 1); assertRequest(ui, 0, "POST", "/crew", manualBody);
  await ui.respond(0, 201, { id: "manual-call", ...manualBody });
  assert.equal(ui.hasManualDraft(), false); assert.equal(ui.sheet().crewCalls.length, 1);
  assert.equal(ui.sheet().crewCalls[0].name, manualBody.name); assert.equal(ui.alerts(), "");
  ui.editCallTime("manual-call", "08:45"); ui.saveCallTime("manual-call"); await ui.flush();
  assert.equal(ui.callTimeDraft("manual-call"), "08:45"); assert.equal(ui.sheet().crewCalls[0].callTime, "08:15");
  assertRequest(ui, 1, "PATCH", "/crew/manual-call", { callTime: "08:45" });
  await ui.respond(1, 200, { id: "manual-call", ...manualBody, callTime: "08:45" });
  assert.equal(ui.callTimeDraft("manual-call"), undefined); assert.equal(ui.sheet().crewCalls[0].callTime, "08:45");
  assert.equal(ui.requests.length, 2); ui.assertHandled();
});

test("CRM add remains pending once, then closes with each selected contact available without reload", async () => {
  const ui = await mountCrew(); ui.click("Choose saved crew"); await ui.flush();
  choices.forEach((choice) => ui.select(choice.name));
  ui.click(/^Add Selected/); await ui.flush();
  assert.ok(ui.dialog(), "the selector cannot close before its accepted response");
  assert.equal(ui.selectedCount(), 2); assert.equal(ui.sheet().crewCalls.length, 0);
  ui.click(/^(Add Selected|Adding)/); await ui.flush();
  assert.equal(ui.requests.length, 1, "repeated activation while pending must not create duplicate crew");
  assertRequest(ui, 0, "POST", "/crew", choices.map((choice) => ({ crewMemberId: choice.id, name: choice.name, role: choice.role, callTime: "07:00", notes: null })));
  // The existing POST returns raw rows. Return them in a different order to
  // require contacts to remain attached to the correct crew identity.
  await ui.respond(0, 201, choices.slice().reverse().map((choice) => rawCrew(choice)));
  assert.equal(ui.dialog(), undefined); assert.equal(ui.sheet().crewCalls.length, 2);
  for (const choice of choices) {
    const row = ui.sheet().crewCalls.find((entry) => entry.crewMemberId === choice.id);
    assert.equal(row?.phone, choice.phone); assert.equal(row?.email, choice.email);
  }
  assert.equal(ui.requests.length, 1, "accepted selected contacts must not require another read or navigation");
  assert.equal(ui.alerts(), ""); ui.assertHandled();
});

test("CRM HTTP and network refusals retain the selection for an explicit accepted retry", async () => {
  const ui = await mountCrew(); ui.click("Choose saved crew"); await ui.flush(); ui.select(choices[0].name);
  ui.click(/^Add Selected/); await ui.respond(0, 409, { error: refusal });
  assert.ok(ui.dialog(), "HTTP refusal must retain the real open selector");
  assert.equal(ui.selectedCount(), 1); assert.equal(ui.sheet().crewCalls.length, 0); assert.match(ui.alerts(), /project is closed/i);
  assert.equal(ui.requests.length, 1, "a refused create cannot auto-retry");
  ui.click(/^Add Selected/); await ui.respond(1, "network");
  assert.ok(ui.dialog()); assert.equal(ui.selectedCount(), 1); assert.equal(ui.sheet().crewCalls.length, 0);
  assert.ok(ui.alerts().trim(), "network refusal must be visible");
  assert.doesNotMatch(ui.alerts(), /Fictional connection loss/, "raw runtime errors must not be shown");
  ui.assertHandled(); assert.equal(ui.requests.length, 2);
  ui.click(/^Add Selected/); await ui.respond(2, 201, [rawCrew(choices[0])]);
  assert.equal(ui.dialog(), undefined); assert.equal(ui.sheet().crewCalls.length, 1); assert.equal(ui.alerts(), "");
  assert.deepEqual(ui.requests.map((request) => request.body), Array(3).fill(ui.requests[0].body));
  assert.equal(ui.requests.length, 3); ui.assertHandled();
});

test("manual and call-time drafts survive HTTP or network refusal and accepted retries clear prior errors", async () => {
  const ui = await mountCrew(); fillManual(ui); ui.submitManual();
  await ui.respond(0, 409, { error: refusal }); assertManualDraft(ui); assert.equal(ui.sheet().crewCalls.length, 0);
  assert.match(ui.alerts(), /project is closed/i); assert.equal(ui.requests.length, 1);
  ui.submitManual(); await ui.respond(1, "network"); assertManualDraft(ui);
  assert.ok(ui.alerts().trim()); assert.doesNotMatch(ui.alerts(), /Fictional connection loss/); ui.assertHandled();
  assert.equal(ui.requests.length, 2, "a refused manual create cannot auto-retry");
  ui.submitManual(); await ui.respond(2, 201, { id: "manual-call", ...manualBody });
  assert.equal(ui.hasManualDraft(), false); assert.equal(ui.sheet().crewCalls.length, 1); assert.equal(ui.alerts(), "");
  for (let index = 0; index < 3; index++) assertRequest(ui, index, "POST", "/crew", manualBody);
  ui.editCallTime("manual-call", "09:10"); ui.saveCallTime("manual-call"); await ui.respond(3, "network");
  assert.equal(ui.callTimeDraft("manual-call"), "09:10"); assert.equal(ui.sheet().crewCalls[0].callTime, "08:15");
  assert.ok(ui.alerts().trim(), "the retained call-time edit needs a visible network refusal"); ui.assertHandled();
  assert.equal(ui.requests.length, 4); ui.saveCallTime("manual-call"); await ui.flush();
  assertRequest(ui, 4, "PATCH", "/crew/manual-call", { callTime: "09:10" });
  await ui.respond(4, 200, { id: "manual-call", ...manualBody, callTime: "09:10" });
  assert.equal(ui.callTimeDraft("manual-call"), undefined); assert.equal(ui.sheet().crewCalls[0].callTime, "09:10");
  assert.equal(ui.alerts(), ""); assert.equal(ui.requests.length, 5); ui.assertHandled();
});

test("an accepted import with a refused refresh offers only a GET retry and preserves unrelated editor state", async () => {
  const ui = await mountCrew(); ui.click("Import Project Crew"); await ui.respond(0, 201, { imported: 1 });
  assertRequest(ui, 0, "POST", "/import-crew"); assertRequest(ui, 1, "GET", "");
  ui.changeOtherManualValues(); await ui.respond(1, 500, { error: refreshRefusal });
  assert.match(ui.text(), /Imported 1 crew/i, "the accepted import must remain distinct from its failed refresh");
  assert.ok(ui.alerts().trim(), "the stale crew list must show its refresh failure");
  assert.doesNotMatch(ui.text(), /Error: Import failed/i); assertPreservedSheet(ui);
  assert.equal(ui.sheet().crewCalls.length, 0); assert.equal(ui.requests.length, 2);
  ui.click(/retry|again|refresh|reload/i); await ui.flush();
  assertRequest(ui, 2, "GET", "");
  assert.equal(ui.requests.filter((request) => request.method === "POST").length, 1, "retrying a read must never repeat the accepted import");
  // A real GET contains nested contacts and older manual fields, and omits the
  // page-derived fields. Crew refresh must merge just its crew list.
  await ui.respond(2, 200, {
    id: sheetId, projectId: initialSheet.projectId, callTime: "07:00",
    project: { id: initialSheet.projectId, title: "Stale server title" },
    equipmentNotes: "Older server equipment notes", parkingNotes: "Older server parking notes",
    crewCalls: [{ ...rawCrew(choices[0]), crewMember: { id: choices[0].id, name: choices[0].name, phone: choices[0].phone, email: choices[0].email } }],
  });
  assertPreservedSheet(ui); assert.equal(ui.sheet().crewCalls.length, 1);
  assert.equal(ui.sheet().crewCalls[0].phone, choices[0].phone); assert.equal(ui.sheet().crewCalls[0].email, choices[0].email);
  assert.equal(ui.alerts(), ""); assert.equal(ui.requests.length, 3); ui.assertHandled();
});

test("legacy selectors keep immediate void, pending Promise<void>, and single-selection completion", async () => {
  for (const legacy of ["void", "async-void", "single"] as const) {
    const ui = await mountCrew({ legacy }); ui.select(choices[0].name);
    if (legacy !== "single") ui.click(/^Add Selected/);
    assert.equal(ui.dialog(), undefined, "consumers without the opt-in must keep their existing immediate close");
    assert.equal(ui.legacyCloseCount(), 1); assert.equal(ui.legacySelections.length, 1);
    assert.deepEqual(ui.legacySelections[0], legacy === "single"
      ? { id: choices[0].id, name: choices[0].name, role: choices[0].role, dayRate: choices[0].dayRate }
      : [choices[0]]);
    assert.equal(ui.requests.length, 0); ui.finishLegacy(); await ui.flush(); ui.assertHandled();
  }
});

const dayCrew: InheritedRow = { id: "sca:day-alex", crewMemberId: "alex", name: "Alex Day Fixture", role: "Camera", callTime: "07:30", notes: null, phone: "555-0190", email: "alex@example.invalid" };

test("day crew is visible without import and a chosen call time creates an explicit override", async () => {
  const ui = await mountCrew({ inheritedCrew: [dayCrew] });
  assert.match(ui.text(), /1 assigned/); assert.match(ui.text(), /Alex Day Fixture/); assert.match(ui.text(), /Shoot day/);
  assert.equal(ui.sheet().crewCalls.length, 0, "rendering inherited crew cannot enroll raw send recipients");
  ui.editCallTime(dayCrew.id, "07:45"); ui.saveCallTime(dayCrew.id); await ui.flush();
  assert.equal(ui.saveCallTime(dayCrew.id), false, "pending override cannot be submitted twice");
  assertRequest(ui, 0, "POST", "/crew", { crewMemberId: "alex", name: dayCrew.name, role: dayCrew.role, callTime: "07:45", notes: null });
  await ui.respond(0, 201, { id: "alex-override", crewMemberId: "alex", name: dayCrew.name, role: dayCrew.role, callTime: "07:45", notes: null });
  assert.equal(ui.sheet().crewCalls.length, 1); assert.equal(ui.sheet().crewCalls[0].email, dayCrew.email);
  assert.match(ui.text(), /1 assigned/); assert.match(ui.text(), /Remove override/);
  ui.editCallTime("alex-override", "08:00"); ui.saveCallTime("alex-override"); await ui.flush();
  assertRequest(ui, 1, "PATCH", "/crew/alex-override", { callTime: "08:00" });
  await ui.respond(1, 200, { ...ui.sheet().crewCalls[0], callTime: "08:00" }); ui.assertHandled();
});

test("unknown override creation reconciles saved crew before retry, preserving the chosen value", async () => {
  const ui = await mountCrew({ inheritedCrew: [dayCrew] });
  ui.editCallTime(dayCrew.id, "07:45"); ui.saveCallTime(dayCrew.id); await ui.respond(0, "network");
  assert.equal(ui.callTimeDraft(dayCrew.id), "07:45");
  ui.saveCallTime(dayCrew.id); await ui.flush(); assertRequest(ui, 1, "GET", "");
  await ui.respond(1, 503, { error: refreshRefusal });
  assert.equal(ui.requests.length, 2, "failed reconciliation cannot issue another create");
  assert.equal(ui.callTimeDraft(dayCrew.id), "07:45");
  ui.saveCallTime(dayCrew.id); await ui.flush(); assertRequest(ui, 2, "GET", "");
  await ui.respond(2, 200, { crewCalls: [{ id: "accepted-override", crewMemberId: "alex", name: dayCrew.name, role: dayCrew.role, callTime: "07:45", notes: null }], inheritedCrew: [dayCrew] });
  assertRequest(ui, 3, "PATCH", "/crew/accepted-override", { callTime: "07:45" });
  await ui.respond(3, 200, { id: "accepted-override", crewMemberId: "alex", name: dayCrew.name, role: dayCrew.role, callTime: "07:45", notes: null });
  assert.equal(ui.requests.filter((r) => r.method === "POST").length, 1);
  assert.equal(ui.sheet().crewCalls.length, 1); assert.equal(ui.alerts(), ""); ui.assertHandled();
});


test("project-only crew starts without a call time and a refused override preserves the draft", async () => {
  const projectCrew = { ...dayCrew, id: "pc:project-alex", callTime: null };
  const ui = await mountCrew({ inheritedCrew: [projectCrew] });
  assert.match(ui.text(), /Project crew/); assert.match(ui.text(), /Set call time/);
  ui.editCallTime(projectCrew.id, "08:15"); ui.saveCallTime(projectCrew.id);
  await ui.respond(0, 409, { error: refusal });
  assert.equal(ui.callTimeDraft(projectCrew.id), "08:15"); assert.equal(ui.sheet().crewCalls.length, 0);
  assert.match(ui.alerts(), /project is closed/i); assert.equal(ui.requests.length, 1); ui.assertHandled();
});

test("crew refresh replaces inherited sources while keeping unrelated draft fields", async () => {
  const ui = await mountCrew({ inheritedCrew: [dayCrew] });
  ui.click("Import Project Crew"); await ui.respond(0, 200, { imported: 0, message: "No project crew to import. Add crew manually or choose saved crew." });
  ui.changeOtherManualValues();
  await ui.respond(1, 200, { crewCalls: [], inheritedCrew: [{ ...dayCrew, name: "Renamed day crew" }] });
  assertPreservedSheet(ui); assert.match(ui.text(), /Renamed day crew/); assert.doesNotMatch(ui.text(), /Alex Day Fixture/);
  assert.match(ui.text(), /No project crew to import/); assert.equal(ui.sheet().crewCalls.length, 0); ui.assertHandled();
});

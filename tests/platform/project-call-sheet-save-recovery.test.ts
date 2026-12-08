import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import {
  cloneElement, isValidElement, type DependencyList, type EffectCallback,
  type ReactElement, type ReactNode, type SetStateAction,
} from "react";
import ts from "typescript";

const directory = "app/app/production/projects/[id]/callsheets/[callSheetId]";
const clientPath = directory + "/CallSheetDetailClient.tsx";
const extrasPath = directory + "/CallSheetEditorExtras.tsx";
const sourceRoot = process.env.PE_CALL_SHEET_SAVE_RECOVERY_TEST_SOURCE_ROOT ?? process.cwd();
const runtimeRequire = createRequire(import.meta.url);
const callSheetId = "save-recovery-sheet";
const endpoint = "/api/production/callsheets/" + callSheetId;
const refusal = "This project is closed. Reopen it before saving this call sheet.";
const initialSaved = "2026-01-01T12:00:00.000Z";
const compiled = new Map([clientPath, extrasPath].map((relative) => {
  const file = path.join(sourceRoot, relative);
  return [relative, ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  }).outputText];
}));

type Props = {
  children?: ReactNode; id?: string; htmlFor?: string; role?: string;
  value?: string; disabled?: boolean;
  onChange?: (event: { target: { value: string } }) => unknown;
  onBlur?: () => unknown; onClick?: () => unknown;
  [key: string]: unknown;
};
type Element = ReactElement<Props>;
type Component = (props: Props) => ReactNode;
type HookFrame = { slots: unknown[]; index: number };
type Write = {
  url: string; method: string; body: Record<string, string | null>;
  settled: boolean; resolve(response: Response): void; reject(error: Error): void;
};
const liveComponents = new Set([
  "CallSheetDetailClient", "StickyFooter", "GeneralCrewCallSection",
  "IdentityMetaSection", "LocationsSection",
  "WeatherSection", "HospitalSection", "EquipmentNotesSection",
  "SectionFrame", "SectionAction", "PullStrip", "FieldInput",
]);
const fieldKeys = new Set([
  "callTime", "wrapTime", "sunrise", "sunset", "shootDate", "parkingNotes",
  "weatherMorningSummary", "weatherMorningTemp", "weatherSummary", "weatherTemp",
  "weatherEveningSummary", "weatherEveningTemp",
  "hospitalName", "hospitalAddress", "hospitalPhone", "hospitalDistance",
  "equipmentCamera", "equipmentLighting", "equipmentGrip", "equipmentSpecialty",
  "equipmentArriving", "equipmentReturning", "equipmentNotes",
]);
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
const sameDeps = (a: DependencyList | undefined, b: DependencyList | undefined) =>
  !!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

/**
 * Execute the complete live parent and Extras modules. The selected sections,
 * their FieldInput/SectionFrame children, hooks/effects, footer, and callbacks
 * run together, so a missing parent/child save connection remains observable.
 * Only hook scheduling, unrelated rendered sections, Next/shell dependencies,
 * focus/timers, and fetch are seams. No API handler or database is invoked.
 */
async function mountEditor() {
  const frames = new Map<string, HookFrame>();
  const effects: Array<() => void> = [];
  const subtrees = new Map<string, ReactNode>();
  const componentProps = new Map<string, Props>();
  const writes: Write[] = [];
  const unexpected: string[] = [];
  const callbackErrors: unknown[] = [];
  const timers = new Map<number, () => void>();
  let current: HookFrame | undefined;
  let tree: ReactNode;
  let dirty = false;
  let nextTimer = 0;
  function slot() {
    assert.ok(current, "hooks must run within the live component");
    return { frame: current, index: current.index++ };
  }
  function useState<T>(initial: T | (() => T)): [T, (next: SetStateAction<T>) => void] {
    const { frame, index } = slot();
    if (!(index in frame.slots)) frame.slots[index] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [frame.slots[index] as T, (next) => {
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
  function useMemo<T>(factory: () => T, deps: DependencyList): T {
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
  function invoke(callback: () => unknown) {
    void Promise.resolve(callback()).catch((error: unknown) => callbackErrors.push(error));
  }
  class FocusedElement {
    constructor(private readonly getControl: () => Element) {}
    blur() {
      documentSeam.activeElement = null;
      const handler = this.getControl().props.onBlur;
      assert.ok(handler, "the actual field must keep its blur callback");
      invoke(handler);
    }
  }
  const documentSeam = { activeElement: null as FocusedElement | null, addEventListener() {}, removeEventListener() {} };
  const windowSeam = {
    location: { hash: "" },
    addEventListener() {},
    removeEventListener() {},
    setTimeout(callback: () => void) { timers.set(++nextTimer, callback); return nextTimer; },
    clearTimeout(id: number) { timers.delete(id); },
    open() { unexpected.push("preview or provider navigation"); },
  };
  const fetchSeam: typeof fetch = (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as Write["body"] : {};
    if (url !== endpoint || method !== "PATCH" || Object.keys(body).some((key) => !fieldKeys.has(key))) {
      unexpected.push(method + " " + url + " " + JSON.stringify(body));
    }
    if (new Headers(init?.headers).get("Content-Type") !== "application/json" || init?.credentials !== "include") {
      unexpected.push("manual save lost its JSON or session contract");
    }
    return new Promise<Response>((resolve, reject) => {
      writes.push({ url, method, body, resolve, reject, settled: false });
    });
  };
  const moduleCache = new Map<string, Record<string, unknown>>();
  function evaluate(relative: string): Record<string, unknown> {
    const cached = moduleCache.get(relative);
    if (cached) return cached;
    const output = compiled.get(relative);
    assert.ok(output, "only the two frozen product modules may be evaluated through this seam");
    const exports: Record<string, unknown> = {};
    moduleCache.set(relative, exports);
    new Function("require", "exports", "fetch", "document", "window", "HTMLElement", "console", output)(
      scopedRequire, exports, fetchSeam, documentSeam, windowSeam, FocusedElement,
      { ...console, error() {} },
    );
    return exports;
  }
  function scopedRequire(id: string): unknown {
    if (id === "react") return {
      ...runtimeRequire("react"), useState, useRef, useEffect, useMemo,
      useLayoutEffect: useEffect,
      useCallback: <T,>(callback: T, deps: DependencyList) => useMemo(() => callback, deps),
    };
    if (id === "./CallSheetEditorExtras") return evaluate(extrasPath);
    if (id === "next/navigation") return { useRouter: () => ({
      push: () => unexpected.push("router.push"), refresh: () => unexpected.push("router.refresh"),
    }) };
    if (id === "next/link") return { __esModule: true, default: "a" };
    if (id === "@/components/admin/ConfirmDialog") return {
      useConfirmDialog: () => ({ confirm: async () => false, ConfirmDialogEl: null }),
    };
    if (id === "@/components/admin/AdminPaper") return { AdminPaperPage: "main" };
    if (id.startsWith("@/components/")) return {
      __esModule: true, default: "unrelated-component",
      LoadFailureNotice: "unrelated-notice", ShareDocPanel: "unrelated-share-panel",
    };
    return runtimeRequire(id.startsWith("@/") ? path.resolve(process.cwd(), id.slice(2)) : id);
  }
  const component = evaluate(clientPath).default as Component;
  assert.equal(typeof component, "function");
  const initial = {
    id: callSheetId, projectId: "save-recovery-project",
    project: { id: "save-recovery-project", title: "Recovery fixture", clientName: "Fixture client" },
    shootDate: "2026-10-03T12:00:00.000Z", callTime: "07:00", wrapTime: "18:00",
    updatedAt: initialSaved, status: "draft", crewCalls: [], scheduleBlocks: [],
    locationId: null, locationName: "Fixture stage", locationAddress: "10 Fixture Lane",
    parkingNotes: "Original parking",
    hospitalName: "Initial hospital", equipmentNotes: "Initial equipment notes",
    weatherMorningSummary: "Clear", weatherFetchedAt: null,
  };
  function renderComponent(fn: Component, props: Props, key: string): ReactNode {
    const frameKey = key + ":" + fn.name;
    const previous = current;
    const frame = frames.get(frameKey) ?? { slots: [], index: 0 };
    frames.set(frameKey, frame);
    frame.index = 0; current = frame;
    let result: ReactNode;
    try { result = fn(props); } finally { current = previous; }
    const rendered = renderNode(result, frameKey);
    subtrees.set(fn.name, rendered);
    componentProps.set(fn.name, props);
    return rendered;
  }
  function renderNode(node: ReactNode, key: string): ReactNode {
    if (Array.isArray(node)) return node.map((child, index) =>
      renderNode(child, key + "/" + (isValidElement(child) ? child.key ?? index : index)));
    if (!isValidElement<Props>(node)) return node;
    if (typeof node.type === "function") {
      const fn = node.type as Component;
      return liveComponents.has(fn.name) ? renderComponent(fn, node.props, key) : null;
    }
    return cloneElement(node, { children: renderNode(node.props.children, key + "/children") });
  }
  function render() {
    let passes = 0;
    do {
      dirty = false;
      tree = renderComponent(component, {
        callSheet: initial, scheduleDayEquipment: null, shootDaySchedule: null,
        locations: [], siblingCallSheets: [], shootDays: [],
        apiKeys: { weather: false, hospital: false }, workspaceTimeZone: "America/Chicago",
      }, "root");
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 15, "the live render/effects must settle");
    } while (dirty);
  }
  function field(section: string, labelText: string, occurrence = 0): Element {
    const nodes = elements(subtrees.get(section));
    const label = nodes.filter((node) => node.type === "label" && textContent(node).trim() === labelText)[occurrence];
    assert.ok(label, section + " must render its " + labelText + " label");
    let control: Element | undefined;
    if (label.props.htmlFor) control = nodes.find((node) => node.props.id === label.props.htmlFor);
    else {
      const parent = nodes.find((node) => {
        const children = Array.isArray(node.props.children) ? node.props.children : [node.props.children];
        return children.includes(label);
      });
      control = elements(parent).find((node) => node.type === "input" || node.type === "textarea");
    }
    assert.ok(control, section + " must retain the labeled input");
    return control;
  }
  function saveButton(): Element {
    const button = elements(subtrees.get("StickyFooter")).find((node) =>
      node.type === "button" && /^(Save Draft|Saving…|Saved)$/.test(textContent(node)));
    assert.ok(button, "the actual footer Save Draft action must remain available");
    return button;
  }
  async function flush() {
    await new Promise<void>((resolve) => setImmediate(resolve));
    render();
    assert.deepEqual(unexpected, [], "Save Draft may only issue the manual base PATCH, never collection/provider/send/status actions");
    assert.deepEqual(callbackErrors, [], "the live callbacks must settle without uncaught failures");
  }
  render(); await flush();
  return {
    writes, flush,
    saved: () => textContent(saveButton()) === "Saved",
    lastSaved: () => componentProps.get("StickyFooter")?.lastSavedIso,
    alerts: () => elements(tree).filter((node) => node.props.role === "alert").map(textContent).join(" "),
    value: (section: string, label: string) => field(section, label).props.value,
    edit(section: string, label: string, value: string) {
      const control = field(section, label);
      assert.ok(control.props.onChange, "the actual controlled field must accept typing");
      control.props.onChange({ target: { value } });
      render();
      documentSeam.activeElement = new FocusedElement(() => field(section, label));
    },
    blur() { documentSeam.activeElement?.blur(); render(); },
    save() {
      const button = saveButton();
      if (button.props.disabled) return false;
      assert.ok(button.props.onClick);
      invoke(button.props.onClick);
      render();
      return true;
    },
    async respond(index: number, outcome: 200 | 409 | "network") {
      await flush();
      const write = writes[index];
      assert.ok(write, "the expected PATCH must have actually been requested");
      assert.equal(write.settled, false, "each simulated server response answers one request");
      write.settled = true;
      if (outcome === "network") write.reject(new TypeError("Network connection failed"));
      else write.resolve(Response.json(outcome === 200 ? { ...write.body, updatedAt: "2026-09-03T20:00:00.000Z" } : { error: refusal }, { status: outcome }));
      await flush();
    },
  };
}

type Editor = Awaited<ReturnType<typeof mountEditor>>;
const crewSection = "GeneralCrewCallSection";
function assertPayload(ui: Editor, index: number, key: string, value: string) {
  assert.ok(ui.writes[index], "Save Draft must issue a real retry for the retained edit");
  assert.equal(ui.writes[index].body[key], value, "the request must carry the latest typed value");
}

test("accepted focused blur confirms Saved only after its PATCH completes", async () => {
  const ui = await mountEditor();
  ui.edit(crewSection, "General Crew Call", "08:15");
  assert.equal(ui.save(), true); await ui.flush();
  assert.equal(ui.writes.length, 1); assertPayload(ui, 0, "callTime", "08:15");
  assert.equal(ui.saved(), false); assert.equal(ui.lastSaved(), initialSaved);
  await ui.respond(0, 200);
  assert.equal(ui.saved(), true); assert.notEqual(ui.lastSaved(), initialSaved);
  assert.equal(ui.value(crewSection, "General Crew Call"), "08:15");
  for (const field of [
    { section: crewSection, label: "General Crew Call", value: "08:15" },
    { section: "IdentityMetaSection", label: "Date", value: "2026-10-03" },
    { section: "LocationsSection", label: "Parking · Basecamp · Load-In", value: "Original parking" },
  ]) {
    ui.edit(field.section, field.label, field.value); ui.blur(); await ui.flush();
    assert.equal(ui.writes.length, 1, "an unchanged blur with no failed edit must remain write-free");
  }
});

test("a settled 409 retains its payload and each Save Draft retries without confirming another refusal", async () => {
  const ui = await mountEditor();
  ui.edit(crewSection, "General Crew Call", "08:40"); ui.blur();
  await ui.respond(0, 409);
  assert.equal(ui.value(crewSection, "General Crew Call"), "08:40");
  assert.match(ui.alerts(), /closed/i); assert.equal(ui.saved(), false);
  assert.equal(ui.save(), true); await ui.flush();
  assertPayload(ui, 1, "callTime", "08:40"); assert.equal(ui.saved(), false);
  await ui.respond(1, 409);
  assert.equal(ui.saved(), false); assert.equal(ui.lastSaved(), initialSaved);
  assert.equal(ui.value(crewSection, "General Crew Call"), "08:40");
  assert.equal(ui.save(), true); await ui.flush();
  assertPayload(ui, 2, "callTime", "08:40"); assert.equal(ui.saved(), false);
  await ui.respond(2, 200); assert.equal(ui.saved(), true);
});

test("a settled network failure stays editable and Save Draft retries the retained field", async () => {
  const ui = await mountEditor();
  ui.edit(crewSection, "Est. Wrap", "19:20"); ui.blur();
  await ui.respond(0, "network");
  assert.ok(ui.alerts().length > 0); assert.equal(ui.saved(), false);
  assert.equal(ui.value(crewSection, "Est. Wrap"), "19:20");
  assert.equal(ui.save(), true); await ui.flush();
  assertPayload(ui, 1, "wrapTime", "19:20"); assert.equal(ui.saved(), false);
  await ui.respond(1, 200); assert.equal(ui.saved(), true);
});

test("one accepted field cannot confirm another still-pending or refused field", async () => {
  const ui = await mountEditor();
  ui.edit(crewSection, "General Crew Call", "08:20"); ui.blur();
  ui.edit(crewSection, "Est. Wrap", "19:35"); ui.blur();
  await ui.flush();
  // Both edits are pending user work. A client may send them concurrently
  // or serialize them; neither strategy may hide the remaining field.
  const concurrent = ui.writes.length === 2;
  assert.ok(ui.writes.length >= 1 && ui.writes.length <= 2);
  await ui.respond(concurrent ? 1 : 0, 200);
  assert.equal(ui.writes.length, 2, "both blurred fields must reach the manual save path");
  const refusedIndex = concurrent ? 0 : 1;
  const refusedKey = concurrent ? "callTime" : "wrapTime";
  const refusedValue = concurrent ? "08:20" : "19:35";
  ui.save(); await ui.flush();
  assert.equal(ui.saved(), false, "one success cannot hide another in-flight field");
  await ui.respond(refusedIndex, 409);
  assert.equal(ui.saved(), false, "one accepted result cannot erase another field's refusal");
  assert.equal(ui.value(crewSection, "General Crew Call"), "08:20");
  assert.equal(ui.value(crewSection, "Est. Wrap"), "19:35");
  assert.equal(ui.save(), true); await ui.flush();
  assertPayload(ui, 2, refusedKey, refusedValue); assert.equal(ui.saved(), false);
  await ui.respond(2, 200); assert.equal(ui.saved(), true);
});

test("newer edits and original-value reversions supersede the older failed payload", async () => {
  const ui = await mountEditor();
  ui.edit(crewSection, "General Crew Call", "08:10"); ui.blur();
  ui.edit(crewSection, "General Crew Call", "09:25"); ui.blur();
  await ui.flush();
  const concurrent = ui.writes.length === 2;
  assert.ok(ui.writes.length >= 1 && ui.writes.length <= 2);
  if (concurrent) {
    await ui.respond(1, 409);
    await ui.respond(0, 409);
  } else {
    await ui.respond(0, 409);
    await ui.respond(1, 409);
  }
  assertPayload(ui, 0, "callTime", "08:10"); assertPayload(ui, 1, "callTime", "09:25");
  assert.equal(ui.value(crewSection, "General Crew Call"), "09:25");
  assert.equal(ui.save(), true); await ui.flush();
  assertPayload(ui, 2, "callTime", "09:25");
  assert.ok(ui.writes.slice(2).every((write) => write.body.callTime !== "08:10"), "retry must never restore the superseded text");
  await ui.respond(2, 200);
  assert.equal(ui.saved(), true); assert.equal(ui.value(crewSection, "General Crew Call"), "09:25");
  assert.ok(ui.writes.slice(2).every((write) => write.body.callTime !== "08:10"));
  // These three existing manual blur handlers suppress values equal to the
  // accepted prop. Reverting after refusal must nevertheless clear or replace
  // the retained failed value; Save Draft must never resurrect that value.
  for (const field of [
    { section: crewSection, label: "General Crew Call", key: "callTime", accepted: "09:25", rejected: "10:35" },
    { section: "IdentityMetaSection", label: "Date", key: "shootDate", accepted: "2026-10-03", rejected: "2026-10-05" },
    { section: "LocationsSection", label: "Parking · Basecamp · Load-In", key: "parkingNotes", accepted: "Original parking", rejected: "Refused parking change" },
  ]) {
    const failureIndex = ui.writes.length;
    ui.edit(field.section, field.label, field.rejected); ui.blur();
    await ui.respond(failureIndex, 409);
    assert.equal(ui.saved(), false, "a new refusal must invalidate the previous Saved confirmation");
    ui.edit(field.section, field.label, field.accepted);
    assert.equal(ui.save(), true); await ui.flush();
    const retries = ui.writes.slice(failureIndex + 1);
    assert.ok(retries.every((write) => write.body[field.key] !== field.rejected), field.section + " must never retry text that the producer reverted");
    assert.ok(retries.length <= 1, "one explicit save may clear the edit or send its reverted value once");
    if (retries.length === 1) {
      assertPayload(ui, failureIndex + 1, field.key, field.accepted);
      assert.equal(ui.saved(), false);
      await ui.respond(failureIndex + 1, 200);
    }
    assert.equal(ui.value(field.section, field.label), field.accepted);
    assert.equal(ui.saved(), true);
  }
});

for (const manual of [
  { section: "WeatherSection", label: "Conditions", key: "weatherMorningSummary", value: "Rain clearing after call", outcome: 409 },
  { section: "HospitalSection", label: "Hospital", key: "hospitalName", value: "Updated emergency department", outcome: 409 },
  { section: "EquipmentNotesSection", label: "Notes", key: "equipmentNotes", value: "Keep two verified media backups", outcome: "network" },
] as const) {
  test(manual.section + " manual blur participates in Save Draft waiting, refusal, and retry", async () => {
    const ui = await mountEditor();
    ui.edit(manual.section, manual.label, manual.value);
    assert.equal(ui.save(), true); await ui.flush();
    assertPayload(ui, 0, manual.key, manual.value);
    assert.equal(ui.saved(), false, manual.section + " cannot confirm Saved while its own PATCH is pending");
    await ui.respond(0, manual.outcome);
    assert.equal(ui.saved(), false); assert.ok(ui.alerts().length > 0);
    assert.equal(ui.value(manual.section, manual.label), manual.value);
    assert.equal(ui.save(), true); await ui.flush();
    assertPayload(ui, 1, manual.key, manual.value); assert.equal(ui.saved(), false);
    await ui.respond(1, 200);
    assert.equal(ui.saved(), true); assert.equal(ui.value(manual.section, manual.label), manual.value);
    assert.notEqual(ui.lastSaved(), initialSaved, "the shared saved stamp must include the accepted manual section");
  });
}

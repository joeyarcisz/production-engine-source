import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test, { after, before } from "node:test";
import {
  cloneElement, isValidElement, type DependencyList, type EffectCallback,
  type ReactElement, type ReactNode, type SetStateAction,
} from "react";
import ts from "typescript";

const componentPath = "components/admin/shoot/DPRSetupLog.tsx";
const emptyStatePath = "components/app/EmptyState.tsx";
const sourceRoot = process.env.PE_DPR_SETUP_UI_TEST_SOURCE_ROOT ?? process.cwd();
const runtimeRequire = createRequire(import.meta.url);
const dprId = "fictional-dpr-setup-recovery";
const endpoint = "/api/shoot/dprs/" + dprId + "/setups";
const refusal = "This project is closed. Reopen it before changing its daily report.";
const rawNetworkError = "fixture transport internals must remain private";
const failureWords = /could not|unable to|try again|retry|failed|not (?:saved|added|updated)|cannot (?:save|add|update|modify)/i;
const previousTimezone = process.env.TZ;
before(() => { process.env.TZ = "America/Chicago"; });
after(() => {
  if (previousTimezone === undefined) delete process.env.TZ;
  else process.env.TZ = previousTimezone;
});

type Setup = {
  id: string; sortOrder: number; label: string; completed: boolean;
  plannedAt: Date | string | null; actualStartAt: Date | string | null; actualEndAt: Date | string | null;
};
const original: Setup = {
  id: "fixture-existing-setup", sortOrder: 0, label: "Fictional interview wide", completed: false,
  plannedAt: "2026-10-20T12:15:00.000Z", actualStartAt: null, actualEndAt: null,
};
const other: Setup = { ...original, id: "fixture-other-setup", sortOrder: 1, label: "Fictional second setup" };
type Props = {
  children?: ReactNode; id?: string; htmlFor?: string; role?: string; type?: string;
  value?: string; checked?: boolean; disabled?: boolean; "aria-label"?: string;
  onClick?: () => unknown;
  onChange?: (event: { target: { value: string; checked?: boolean } }) => unknown;
  onSubmit?: (event: { preventDefault(): void }) => unknown;
  [key: string]: unknown;
};
type Element = ReactElement<Props>;
type Component = (props: Props) => ReactNode;
type Frame = { slots: unknown[]; index: number };
type Write = {
  method: string; url: string; body: Record<string, unknown>; settled: boolean;
  resolve(response: Response): void; reject(error: Error): void;
};
const compiled = new Map([componentPath, emptyStatePath].map((relative) => {
  const file = path.join(sourceRoot, relative);
  return [relative, ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText];
}));
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<Props>(node) ? [node, ...elements(node.props.children)] : [];
}
function textContent(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(textContent).join(" ");
  if (isValidElement<Props>(node)) return textContent(node.props.children);
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}
const sameDeps = (a?: DependencyList, b?: DependencyList) =>
  !!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
const labels = {
  label: /^(?:Setup )?label$/i,
  plannedAt: /^Planned(?: at)?$/i,
  actualStartAt: /^(?:Actual )?start(?:ed)?(?: at)?$/i,
  actualEndAt: /^(?:Actual )?end(?:ed)?(?: at)?$/i,
  completed: /^Complete(?:d)?$/i,
};
type Field = keyof typeof labels;
const addAction = /^(?:Add setup|Adding)/i;
const saveAction = /^(?:Save\b|Saving\b)/i;

/**
 * Execute the complete live DPRSetupLog and EmptyState with real rendered
 * controls, callbacks, hooks and effects. React scheduling, router refresh,
 * and deferred fetch are the only runtime seams. Native Date runs in a real
 * non-UTC timezone; no date conversion or desired product behavior is mocked.
 * A router refresh is observed, never supplied fabricated updated props.
 * No API handler, database, browser, provider or other DPR action is called.
 */
async function mountLog(options: { setups?: Setup[]; disabled?: boolean } = {}) {
  const frames = new Map<string, Frame>();
  const effects: Array<() => void> = [];
  const identities = new WeakMap<Component, number>();
  const writes: Write[] = [];
  const unexpected: string[] = [];
  const callbackErrors: unknown[] = [];
  const initialSetups = structuredClone(options.setups ?? [other, original]);
  let disabled = options.disabled ?? false;
  let current: Frame | undefined;
  let tree: ReactNode;
  let dirty = false;
  let nextIdentity = 0;
  let activeFrames = new Set<string>();
  let refreshes = 0;
  function slot() { assert.ok(current, "hooks must execute inside the live component"); return { frame: current, index: current.index++ }; }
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
  function memoized<T>(factory: () => T, deps: DependencyList): T {
    const { frame, index } = slot();
    const prior = frame.slots[index] as { deps: DependencyList; value: T } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) frame.slots[index] = { deps, value: factory() };
    return (frame.slots[index] as { value: T }).value;
  }
  function useEffect(effect: EffectCallback, deps?: DependencyList) {
    const { frame, index } = slot();
    const prior = frame.slots[index] as { deps?: DependencyList; cleanup?: () => void } | undefined;
    if (prior && sameDeps(prior.deps, deps)) return;
    effects.push(() => {
      prior?.cleanup?.(); const cleanup = effect();
      frame.slots[index] = { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined };
    });
  }
  const router = { refresh: () => { refreshes++; }, push: () => unexpected.push("router.push"), replace: () => unexpected.push("router.replace") };
  const fetchSeam: typeof fetch = (input, init) => {
    const url = String(input); const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
    if (!((method === "POST" && url === endpoint) || (method === "PATCH" && initialSetups.some((setup) => url === endpoint + "/" + setup.id)))) {
      unexpected.push(method + " " + url);
    }
    const allowed = method === "PATCH" ? new Set(Object.keys(labels)) : new Set(["label", "plannedAt", "sortOrder"]);
    if (Object.keys(body).some((key) => !allowed.has(key))) unexpected.push("unexpected setup fields: " + Object.keys(body).join(","));
    if (new Headers(init?.headers).get("Content-Type") !== "application/json") unexpected.push("setup request lost its JSON contract");
    return new Promise<Response>((resolve, reject) => writes.push({ method, url, body, settled: false, resolve, reject }));
  };
  const moduleCache = new Map<string, Record<string, unknown>>();
  function evaluate(relative: string): Record<string, unknown> {
    const cached = moduleCache.get(relative); if (cached) return cached;
    const output = compiled.get(relative); assert.ok(output);
    const exports: Record<string, unknown> = {}; moduleCache.set(relative, exports);
    new Function("require", "exports", "fetch", "console", output)(scopedRequire, exports, fetchSeam, { ...console, error() {} });
    return exports;
  }
  function scopedRequire(id: string): unknown {
    if (id === "react") return {
      ...runtimeRequire("react"), useState, useRef, useEffect, useLayoutEffect: useEffect, useMemo: memoized,
      useCallback: <T,>(callback: T, deps: DependencyList) => memoized(() => callback, deps),
    };
    if (id === "next/navigation") return { useRouter: () => router };
    if (id === "next/link") return { __esModule: true, default: "a" };
    if (id === "@/components/app/EmptyState") return evaluate(emptyStatePath);
    return runtimeRequire(id.startsWith("@/") ? path.resolve(process.cwd(), id.slice(2)) : id);
  }
  const component = evaluate(componentPath).default as Component;
  assert.equal(typeof component, "function");
  function renderComponent(fn: Component, props: Props, key: string): ReactNode {
    if (!identities.has(fn)) identities.set(fn, ++nextIdentity);
    const frameKey = key + ":" + identities.get(fn); activeFrames.add(frameKey);
    const frame = frames.get(frameKey) ?? { slots: [], index: 0 }; frames.set(frameKey, frame); frame.index = 0;
    const prior = current; current = frame;
    let result: ReactNode;
    try { result = fn(props); } finally { current = prior; }
    return renderNode(result, frameKey);
  }
  function renderNode(node: ReactNode, key: string): ReactNode {
    if (Array.isArray(node)) return node.map((child, index) => renderNode(child, key + "/" + (isValidElement(child) ? child.key ?? index : index)));
    if (!isValidElement<Props>(node)) return node;
    if (typeof node.type === "function") return renderComponent(node.type as Component, node.props, key);
    return cloneElement(node, { children: renderNode(node.props.children, key + "/children") });
  }
  function render() {
    let passes = 0;
    do {
      dirty = false; activeFrames = new Set();
      tree = renderComponent(component, { dprId, initialSetups, disabled }, "root");
      for (const [key, frame] of frames) if (!activeFrames.has(key)) {
        for (const item of frame.slots) (item as { cleanup?: () => void } | null)?.cleanup?.();
        frames.delete(key);
      }
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 15, "live setup render/effects must settle");
    } while (dirty);
  }
  const name = (node: Element) => (node.props["aria-label"] ?? textContent(node)).trim();
  function button(pattern: RegExp, scope = tree): Element | undefined {
    return elements(scope).find((node) => node.type === "button" && pattern.test(name(node)));
  }
  function form(pattern: RegExp) {
    return elements(tree).find((node) => node.type === "form" && !!button(pattern, node));
  }
  function control(scope: ReactNode, key: Field) {
    const nodes = elements(scope);
    const label = nodes.find((node) => node.type === "label" && labels[key].test(textContent(node).replace(/\s*\*$/, "").trim()));
    const field = label?.props.htmlFor ? nodes.find((node) => node.props.id === label.props.htmlFor)
      : elements(label).find((node) => node.type === "input" || node.type === "textarea");
    const found = field ?? nodes.find((node) => (node.type === "input" || node.type === "textarea") && labels[key].test(node.props["aria-label"] ?? ""));
    assert.ok(found, "the real setup form needs its labeled " + key + " field");
    if (key.endsWith("At")) assert.equal(found.props.type, "datetime-local", "setup times retain the browser local date/time input");
    if (key === "completed") assert.equal(found.props.type, "checkbox");
    return found;
  }
  function invoke(callback: () => unknown) {
    try { void Promise.resolve(callback()).catch((error: unknown) => callbackErrors.push(error)); }
    catch (error) { callbackErrors.push(error); }
    render();
  }
  function submit(pattern: RegExp, force = false) {
    const currentForm = form(pattern); assert.ok(currentForm?.props.onSubmit, "the actual setup save form must remain available");
    const action = button(pattern, currentForm); assert.ok(action);
    if (action.props.disabled && !force) return false;
    invoke(() => currentForm.props.onSubmit?.({ preventDefault() {} })); return true;
  }
  function row(id: string) {
    const found = elements(tree).find((node) => node.key === id);
    assert.ok(found, "the existing setup must remain readable"); return found;
  }
  async function flush() {
    for (let turn = 0; turn < 2; turn++) { await new Promise<void>((resolve) => setImmediate(resolve)); render(); }
    assert.deepEqual(unexpected, [], "setup edit cannot change report lifecycle, other setups, notes, order, shots or other capture surfaces");
  }
  render(); await flush();
  return {
    writes, flush, text: () => textContent(tree), rowText: (id: string) => textContent(row(id)),
    refreshes: () => refreshes, editing: () => !!form(saveAction),
    addValue: (key: "label" | "plannedAt") => control(form(addAction), key).props.value,
    editValue: (key: Field) => key === "completed" ? control(form(saveAction), key).props.checked : control(form(saveAction), key).props.value,
    canAdd: () => !button(addAction)?.props.disabled,
    editAdd(key: "label" | "plannedAt", value: string) {
      const field = control(form(addAction), key); assert.ok(field.props.onChange);
      field.props.onChange({ target: { value } }); render();
    },
    openEdit(id = original.id) {
      const action = button(/^Edit\b/i, row(id));
      assert.ok(action?.props.onClick, "an existing setup needs a real Edit action");
      assert.equal(!!action.props.disabled, false); invoke(action.props.onClick);
      assert.ok(form(saveAction), "Edit must expose the actual setup save form");
    },
    edit(key: Field, value: string | boolean) {
      const field = control(form(saveAction), key); assert.ok(field.props.onChange);
      field.props.onChange({ target: { value: typeof value === "string" ? value : "on", checked: typeof value === "boolean" ? value : undefined } }); render();
    },
    submitAdd: (force = false) => submit(addAction, force),
    save: (force = false) => submit(saveAction, force),
    cancel() {
      const action = button(/^Cancel$/i, form(saveAction)); assert.ok(action?.props.onClick);
      invoke(action.props.onClick);
    },
    setDisabled(value: boolean) { disabled = value; render(); },
    assertCaptureDisabled() {
      const controls = elements(tree).filter((node) => ["input", "textarea", "select"].includes(String(node.type)));
      assert.ok(controls.length > 0, "the capture form remains readable while disabled");
      assert.equal(controls.every((node) => node.props.disabled === true), true);
      for (const action of elements(tree).filter((node) => node.type === "button" && /^(?:Edit|Save|Saving|Add setup|Adding)\b/i.test(name(node)))) {
        assert.equal(action.props.disabled, true, "wrapped capture actions must be disabled or absent");
      }
    },
    assertHandled() { assert.deepEqual(callbackErrors, [], "setup request failures must be handled by the actual component"); },
    async respond(index: number, status: number | "network", body: unknown = {}) {
      await flush(); const write = writes[index]; assert.ok(write, "the explicit setup action must issue its request");
      assert.equal(write.settled, false); write.settled = true;
      if (status === "network") write.reject(new TypeError(rawNetworkError));
      else write.resolve(Response.json(body, { status }));
      await flush();
    },
  };
}
type UI = Awaited<ReturnType<typeof mountLog>>;
function request(ui: UI, index: number, method: string, id?: string) {
  const write = ui.writes[index]; assert.ok(write, "the expected setup write must occur");
  assert.equal(write.method, method); assert.equal(write.url, endpoint + (id ? "/" + id : ""));
  return write.body;
}
function explicitInstant(value: unknown, expected: string) {
  assert.equal(typeof value, "string", "a changed local time must be sent as an explicit instant");
  assert.match(value as string, /(?:Z|[+-]\d{2}:\d{2})$/);
  assert.equal(new Date(value as string).toISOString(), expected);
}
const draft = { label: "Fictional revised camera setup", plannedAt: "2026-10-20T08:30", actualStartAt: "2026-10-20T08:37", actualEndAt: "2026-10-20T09:12", completed: true };
function fillEdit(ui: UI) { for (const key of Object.keys(draft) as Field[]) ui.edit(key, draft[key]); }
function assertEdit(ui: UI, expected = draft) {
  assert.equal(ui.editing(), true, "a refused save must keep its setup edit open");
  for (const key of Object.keys(expected) as Field[]) assert.equal(ui.editValue(key), expected[key], "retain the typed " + key);
}
function assertEditedPayload(body: Record<string, unknown>, label = draft.label) {
  assert.equal(body.label, label); assert.equal(body.completed, true);
  explicitInstant(body.plannedAt, "2026-10-20T13:30:00.000Z");
  explicitInstant(body.actualStartAt, "2026-10-20T13:37:00.000Z");
  explicitInstant(body.actualEndAt, "2026-10-20T14:12:00.000Z");
}
const accepted: Setup = {
  ...original, label: "Fictional server-accepted setup", completed: true,
  plannedAt: "2026-10-20T13:30:00.000Z", actualStartAt: "2026-10-20T13:37:00.000Z", actualEndAt: "2026-10-20T14:12:00.000Z",
};

test("accepted add uses native local time and clears the form only after acceptance", async () => {
  assert.equal(new Date("2026-10-20T08:30").getTimezoneOffset(), 300, "the gate must exercise a non-UTC browser timezone");
  const ui = await mountLog(); ui.editAdd("label", "Fictional added close-up"); ui.editAdd("plannedAt", "2026-10-20T08:30");
  ui.submitAdd(); await ui.flush();
  assert.equal(ui.addValue("label"), "Fictional added close-up"); assert.equal(ui.addValue("plannedAt"), "2026-10-20T08:30");
  assert.equal(ui.submitAdd(), false); assert.equal(ui.writes.length, 1); assert.equal(ui.refreshes(), 0);
  const body = request(ui, 0, "POST"); assert.equal(body.label, "Fictional added close-up"); assert.equal(body.sortOrder, 2);
  explicitInstant(body.plannedAt, "2026-10-20T13:30:00.000Z");
  await ui.respond(0, 201, { ...original, id: "fixture-added-setup", label: body.label, plannedAt: body.plannedAt, sortOrder: 2 });
  assert.equal(ui.addValue("label"), ""); assert.equal(ui.addValue("plannedAt"), "");
  assert.ok(ui.refreshes() > 0 || ui.text().includes("Fictional added close-up"), "accepted add must update the list or request its existing route refresh");
  assert.match(ui.rowText(other.id), /Fictional second setup/); assert.equal(ui.writes.length, 1); ui.assertHandled();
});

test("existing setup edit prefills local times and renders the accepted returned row", async () => {
  const ui = await mountLog({ setups: [other, { ...original, plannedAt: new Date(original.plannedAt as string), actualStartAt: "2026-10-20T12:20:00.000Z" }] });
  ui.openEdit(); assert.equal(ui.editValue("label"), original.label);
  assert.equal(String(ui.editValue("plannedAt")).slice(0, 16), "2026-10-20T07:15");
  assert.equal(String(ui.editValue("actualStartAt")).slice(0, 16), "2026-10-20T07:20");
  assert.equal(ui.editValue("actualEndAt"), ""); assert.equal(ui.editValue("completed"), false);
  fillEdit(ui); assert.equal(ui.writes.length, 0); ui.save(); await ui.flush();
  assertEdit(ui); assertEditedPayload(request(ui, 0, "PATCH", original.id));
  await ui.respond(0, 200, accepted);
  assert.equal(ui.editing(), false); assert.match(ui.rowText(original.id), /Fictional server-accepted setup/);
  assert.match(ui.rowText(original.id), /Done|Completed/i); assert.match(ui.rowText(other.id), /Fictional second setup/);
  // A wrap arriving through new props must also guard an already-open edit.
  ui.openEdit(); ui.setDisabled(true); ui.assertCaptureDisabled();
  if (ui.editing()) ui.save(true);
  await ui.flush(); assert.equal(ui.writes.length, 1); ui.assertHandled();
});

test("completion preserves precise or blank times, explicit clears send null, and Cancel writes nothing", async () => {
  const precise: Setup = {
    ...original, plannedAt: "2026-10-20T12:15:22.345Z",
    actualStartAt: "2026-10-20T12:20:11.222Z", actualEndAt: "2026-10-20T12:42:33.456Z",
  };
  for (const initial of [precise, { ...original, plannedAt: "2026-10-20T12:15:22.345Z" }]) {
    const ui = await mountLog({ setups: [initial] }); ui.openEdit();
    const timeKeys = ["plannedAt", "actualStartAt", "actualEndAt"] as const;
    const beforeCompletion = timeKeys.map((key) => ui.editValue(key));
    ui.edit("completed", true);
    assert.deepEqual(timeKeys.map((key) => ui.editValue(key)), beforeCompletion, "completion alone cannot populate or change displayed times");
    ui.save(); await ui.flush();
    const body = request(ui, 0, "PATCH", initial.id); assert.equal(body.completed, true);
    for (const key of ["plannedAt", "actualStartAt", "actualEndAt"] as const) {
      if (!Object.hasOwn(body, key)) continue; // Unchanged fields may be omitted.
      if (initial[key] === null) assert.equal(body[key], null, "completion cannot invent a missing timestamp");
      else explicitInstant(body[key], new Date(initial[key]).toISOString());
    }
    await ui.respond(0, 200, { ...initial, completed: true });
    assert.equal(ui.editing(), false); assert.match(ui.rowText(initial.id), /Done|Completed/i);
    ui.openEdit();
    for (const key of ["plannedAt", "actualStartAt", "actualEndAt"] as const) ui.edit(key, "");
    ui.save(); await ui.flush();
    const clearing = request(ui, 1, "PATCH", initial.id);
    for (const key of ["plannedAt", "actualStartAt", "actualEndAt"] as const) {
      if (initial[key] !== null) assert.equal(clearing[key], null, "an explicitly cleared stored time must send null");
      else assert.ok(clearing[key] === undefined || clearing[key] === null);
    }
    await ui.respond(1, 200, { ...initial, completed: true, plannedAt: null, actualStartAt: null, actualEndAt: null });
    ui.openEdit(); ui.edit("label", "Discard this local setup draft"); ui.edit("actualStartAt", "2026-10-20T10:10");
    ui.cancel(); await ui.flush();
    assert.equal(ui.editing(), false); assert.equal(ui.writes.length, 2, "Cancel must never write");
    assert.match(ui.rowText(initial.id), /Fictional interview wide/); assert.doesNotMatch(ui.text(), /Discard this local setup draft/); ui.assertHandled();
  }
});

test("HTTP and network edit refusals retain the latest draft for one explicit pending retry", async () => {
  const ui = await mountLog(); ui.openEdit(); fillEdit(ui); ui.save(); await ui.flush();
  ui.save(true); await ui.flush(); assert.equal(ui.writes.length, 1, "even repeated submit callbacks while pending must issue one PATCH");
  await ui.respond(0, 409, { error: refusal }); assertEdit(ui); assert.match(ui.text(), /This project is closed/);
  assert.equal(ui.refreshes(), 0); assert.equal(ui.writes.length, 1, "refusal cannot auto-retry");
  const latest = { ...draft, label: "Fictional latest retained label" };
  ui.edit("label", latest.label); ui.save(); await ui.respond(1, "network");
  assertEdit(ui, latest); assert.match(ui.text(), failureWords); assert.doesNotMatch(ui.text(), new RegExp(rawNetworkError)); ui.assertHandled();
  assert.equal(ui.refreshes(), 0); assert.equal(ui.writes.length, 2);
  ui.save(); await ui.flush(); assertEditedPayload(request(ui, 2, "PATCH", original.id), latest.label);
  await ui.respond(2, 200, { ...accepted, label: latest.label });
  assert.equal(ui.editing(), false); assert.match(ui.rowText(original.id), /Fictional latest retained label/);
  assert.doesNotMatch(ui.text(), failureWords); assert.doesNotMatch(ui.text(), /This project is closed/);
  assert.equal(ui.writes.length, 3); ui.assertHandled();
});

test("wrapped setup rows remain readable and disabled capture cannot submit", async () => {
  const ui = await mountLog({ disabled: true });
  assert.match(ui.rowText(original.id), /Fictional interview wide/); assert.match(ui.rowText(other.id), /Fictional second setup/);
  ui.assertCaptureDisabled(); assert.equal(ui.canAdd(), false);
  ui.editAdd("label", "Disabled callback probe"); ui.submitAdd(true); await ui.flush();
  assert.equal(ui.writes.length, 0); assert.equal(ui.refreshes(), 0); ui.assertHandled();
});

test("add HTTP and network refusal retains label and planned time and allows an accepted manual retry", async () => {
  const ui = await mountLog(); ui.editAdd("label", "Fictional recoverable added setup"); ui.editAdd("plannedAt", "2026-10-20T10:45");
  ui.submitAdd(); await ui.respond(0, 409, { error: refusal });
  assert.equal(ui.addValue("label"), "Fictional recoverable added setup"); assert.equal(ui.addValue("plannedAt"), "2026-10-20T10:45");
  assert.match(ui.text(), /This project is closed/); assert.equal(ui.canAdd(), true);
  ui.submitAdd(); await ui.respond(1, "network");
  assert.equal(ui.addValue("label"), "Fictional recoverable added setup"); assert.equal(ui.addValue("plannedAt"), "2026-10-20T10:45");
  assert.match(ui.text(), failureWords, "a dropped add request must leave visible retry guidance");
  assert.doesNotMatch(ui.text(), new RegExp(rawNetworkError)); ui.assertHandled();
  assert.equal(ui.canAdd(), true, "network failure must release the sending state");
  assert.equal(ui.writes.length, 2); assert.equal(ui.refreshes(), 0);
  ui.submitAdd(); await ui.flush();
  for (let index = 0; index < 3; index++) {
    const body = request(ui, index, "POST"); assert.equal(body.label, "Fictional recoverable added setup");
    explicitInstant(body.plannedAt, "2026-10-20T15:45:00.000Z");
  }
  await ui.respond(2, 201, { ...original, id: "fixture-recovered-add", label: "Fictional recoverable added setup", plannedAt: "2026-10-20T15:45:00.000Z", sortOrder: 2 });
  assert.equal(ui.addValue("label"), ""); assert.equal(ui.addValue("plannedAt"), "");
  assert.doesNotMatch(ui.text(), failureWords); assert.doesNotMatch(ui.text(), /This project is closed/);
  assert.equal(ui.writes.length, 3); ui.assertHandled();
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { cloneElement, isValidElement, type DependencyList, type EffectCallback, type ReactElement, type ReactNode, type SetStateAction } from "react";
import ts from "typescript";

const componentPath = "app/app/production/projects/[id]/callsheets/new/NewCallSheetForm.tsx";
const sourceRoot = process.env.PE_CALL_SHEET_PREFILL_TEST_SOURCE_ROOT ?? process.cwd();
const runtimeRequire = createRequire(import.meta.url);
const projectId = "prefill-project";
const formPath = `/app/production/projects/${projectId}/callsheets/new`;
const manualDraft = {
  shootDate: "2026-10-20", callTime: "08:10", wrapTime: "18:20", lunchTime: "12:30",
  parkingNotes: "Garage level 2", hospitalName: "Fixture Medical", hospitalAddress: "22 Fixture Lane",
  hospitalPhone: "555-0101", hospitalDistance: "3 miles", generalNotes: "Keep this producer draft",
  specialInstructions: "Bring rain covers",
};
type ElementProps = {
  children?: ReactNode; id?: string; type?: string; role?: string; href?: string;
  value?: string; disabled?: boolean;
  selectedLocationId?: string | null; fallbackName?: string | null; fallbackAddress?: string | null;
  onChange?: (event: { target: { value: string } }) => unknown;
  onClick?: (event: { preventDefault(): void }) => unknown;
  onSubmit?: (event: { preventDefault(): void }) => unknown;
};
type Element = ReactElement<ElementProps>;
type HookFrame = { slots: unknown[]; index: number };
type Request = {
  url: string; method: string; body: Record<string, unknown>; contentType: string | null;
  resolve(response: Response): void; reject(error: Error): void;
};
type ScheduleDay = {
  id: string; projectId: string; date: string; startTime: string; wrapTime: string | null;
  locationName: string | null; locationAddress: string | null;
};
const day = (id = "day-a", owner = projectId): ScheduleDay => ({
  id, projectId: owner, date: "2026-10-02T00:00:00.000Z", startTime: "6:30 AM", wrapTime: "6:15 PM",
  locationName: "Schedule stage", locationAddress: "10 Fixture Street",
});
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<ElementProps>(node) ? [node, ...elements(node.props.children)] : [];
}
function textContent(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join("");
  return isValidElement<ElementProps>(node) ? textContent(node.props.children) : "";
}
const sameDeps = (a: DependencyList | undefined, b: DependencyList | undefined) =>
  !!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

/** Execute live TSX, effects, form callbacks and LoadFailureNotice. Only React
 * hooks, Next routing, the independent location picker/paper shell and fetch
 * are seams. Assertions inspect rendered controls and outgoing requests. */
async function mountForm(scheduleDayId = "day-a") {
  const frames = new Map<string, HookFrame>();
  const effects: Array<() => void> = [];
  const reads: Request[] = [];
  const writes: Request[] = [];
  const navigations: string[] = [];
  let searchParams = new URLSearchParams(scheduleDayId ? { scheduleDayId } : {});
  let current: HookFrame | undefined;
  let tree: ReactNode;
  let dirty = false;
  let nextId = 0;
  function slot() {
    assert.ok(current, "hooks must run in a component");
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
  function navigate(url: string) {
    navigations.push(url);
    const next = new URL(url, "https://prefill.invalid");
    if (next.pathname === formPath) { searchParams = next.searchParams; dirty = true; }
  }
  const router = { push: navigate, replace: navigate };
  const fetchSeam: typeof fetch = (input, init) => new Promise<Response>((resolve, reject) => {
    const url = String(input); const method = init?.method ?? "GET";
    assert.ok(method === "GET" ? url.startsWith("/api/production/schedule/") : method === "POST" && url === "/api/production/callsheets", `unexpected request: ${method} ${url}`);
    (method === "GET" ? reads : writes).push({
      url, method, resolve, reject, contentType: new Headers(init?.headers).get("Content-Type"),
      body: typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {},
    });
  });
  function evaluate(relative: string, root = process.cwd()): Record<string, unknown> {
    const file = path.join(root, relative);
    const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
      fileName: file,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    });
    const exports: Record<string, unknown> = {};
    new Function("require", "exports", "fetch", outputText)(scopedRequire, exports, fetchSeam);
    return exports;
  }
  function scopedRequire(id: string): unknown {
    if (id === "react") return {
      ...runtimeRequire("react"), useState, useRef, useEffect, useMemo,
      useCallback: <T,>(callback: T, deps: DependencyList) => useMemo(() => callback, deps),
      useId: () => useRef(`prefill-notice-${nextId++}`).current,
    };
    if (id === "next/navigation") return { useRouter: () => router, useSearchParams: () => searchParams, usePathname: () => formPath };
    if (id === "next/link") return { __esModule: true, default: "a" };
    if (id === "@/components/admin/AdminPaper") return { AdminPaperPage: "main" };
    if (id === "@/components/admin/production/LocationSelector") return { __esModule: true, default: "location-selector" };
    if (id === "@/components/app/LoadFailureNotice") return evaluate("components/app/LoadFailureNotice.tsx");
    return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
  }
  const evaluated = evaluate(componentPath, sourceRoot);
  assert.equal(typeof evaluated.default, "function");
  const component = evaluated.default as (props: { projectId: string }) => ReactNode;
  function renderComponent(fn: (props: ElementProps) => ReactNode, props: ElementProps, key: string): ReactNode {
    const previous = current;
    const frame = frames.get(key) ?? { slots: [], index: 0 };
    frames.set(key, frame); frame.index = 0; current = frame;
    const result = fn(props); current = previous;
    return renderNode(result, key);
  }
  function renderNode(node: ReactNode, key: string): ReactNode {
    if (Array.isArray(node)) return node.map((child, index) => renderNode(child, `${key}/${isValidElement(child) ? child.key ?? index : index}`));
    if (!isValidElement<ElementProps>(node)) return node;
    if (typeof node.type === "function") return renderComponent(node.type as (props: ElementProps) => ReactNode, node.props, key);
    return cloneElement(node, { children: renderNode(node.props.children, `${key}/children`) });
  }
  function render() {
    let passes = 0;
    do {
      dirty = false;
      tree = renderComponent(() => component({ projectId }), {}, "root");
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 12, "the render must settle");
    } while (dirty);
  }
  function find(predicate: (node: Element) => boolean, message: string): Element {
    const node = elements(tree).find(predicate); assert.ok(node, message); return node;
  }
  const control = (id: string) => find((node) => (node.type === "input" || node.type === "textarea") && node.props.id === id, `the ${id} field must remain visible`);
  const location = () => find((node) => node.type === "location-selector", "the location picker must remain visible");
  const button = (pattern: RegExp) => elements(tree).find((node) => (node.type === "button" || node.type === "a") && pattern.test(textContent(node)));
  async function flush() { await new Promise<void>((resolve) => setImmediate(resolve)); render(); }
  render(); await flush();
  return {
    reads, writes, navigations,
    value: (id: string) => control(id).props.value,
    alerts: () => elements(tree).filter((node) => node.props.role === "alert").map(textContent),
    hasRetry: () => !!button(/load.*again|retry|try again/i),
    submitDisabled: () => Boolean(find((node) => node.type === "button" && node.props.type === "submit", "create action must remain visible").props.disabled),
    change(id: string, value: string) { const node = control(id); assert.ok(node.props.onChange); node.props.onChange({ target: { value } }); render(); },
    fillDraft() {
      for (const [id, value] of Object.entries(manualDraft)) { const node = control(id); assert.ok(node.props.onChange); node.props.onChange({ target: { value } }); render(); }
      const props = location().props as unknown as { onChange(id: string, name: string, address: string): void };
      props.onChange("manual-location", "Manual stage", "100 Draft Street"); render();
    },
    snapshot: () => ({
      ...Object.fromEntries(Object.keys(manualDraft).map((id) => [id, control(id).props.value])),
      locationId: location().props.selectedLocationId, locationName: location().props.fallbackName, locationAddress: location().props.fallbackAddress,
    }),
    submit() { const form = find((node) => node.type === "form", "the form must remain visible"); assert.ok(form.props.onSubmit); void form.props.onSubmit({ preventDefault() {} }); render(); },
    async click(pattern: RegExp) {
      const node = button(pattern); assert.ok(node, `a visible recovery choice matching ${pattern} must exist`);
      assert.ok(!node.props.disabled, "the recovery choice must be available");
      let prevented = false;
      node.props.onClick?.({ preventDefault() { prevented = true; } });
      if (node.type === "a" && node.props.href && !prevented) navigate(node.props.href);
      render(); await flush();
    },
    async respond(readIndex: number, data: ScheduleDay | { error: string }, status = 200) { reads[readIndex].resolve(Response.json(data, { status })); await flush(); },
    async reject(readIndex: number) { reads[readIndex].reject(new TypeError("Network connection failed")); await flush(); },
    async finish(writeIndex: number, status = 201) {
      writes[writeIndex].resolve(Response.json(status === 201 ? { id: "created-call-sheet" } : { error: "The call sheet could not be created." }, { status })); await flush();
    },
    async query(id: string) { searchParams = new URLSearchParams(id ? { scheduleDayId: id } : {}); render(); await flush(); },
  };
}

function assertWrite(write: Request, scheduleDayId: string | null) {
  assert.equal(write.url, "/api/production/callsheets"); assert.equal(write.method, "POST");
  assert.equal(write.contentType, "application/json"); assert.equal(write.body.projectId, projectId);
  assert.equal(write.body.scheduleDayId, scheduleDayId);
}

test("same-project schedule day prefills date, times and location and creates the linked call sheet", async () => {
  const ui = await mountForm(); assert.equal(ui.reads.length, 1);
  assert.equal(ui.reads[0].url, "/api/production/schedule/day-a");
  await ui.respond(0, day());
  assert.equal(ui.value("shootDate"), "2026-10-02"); assert.equal(ui.value("callTime"), "06:30");
  assert.equal(ui.value("wrapTime"), "18:15"); assert.equal(ui.snapshot().locationName, "Schedule stage");
  assert.equal(ui.snapshot().locationAddress, "10 Fixture Street"); assert.equal(ui.submitDisabled(), false);
  ui.submit(); assert.equal(ui.writes.length, 1); assertWrite(ui.writes[0], "day-a");
  assert.equal(ui.writes[0].body.shootDate, "2026-10-02"); assert.equal(ui.writes[0].body.callTime, "06:30");
  assert.deepEqual(ui.navigations, []); await ui.finish(0);
  assert.deepEqual(ui.navigations, [`/app/production/projects/${projectId}/callsheets/created-call-sheet`]);
});

test("another project's schedule day is never applied or submitted", async () => {
  const ui = await mountForm(); ui.fillDraft(); const draft = ui.snapshot();
  await ui.respond(0, day("day-a", "other-project"));
  assert.deepEqual(ui.snapshot(), draft, "a foreign project's schedule cannot replace the entered draft");
  assert.match(ui.alerts().join(" "), /project|shoot day|schedule/i);
  assert.equal(ui.submitDisabled(), true); ui.submit();
  assert.equal(ui.writes.length, 0, "a refused foreign-project link must never reach POST");
  assert.deepEqual(ui.navigations, []);
});

test("HTTP prefill refusal blocks the unresolved link and an accepted retry can create it", async () => {
  const ui = await mountForm(); ui.fillDraft(); const draft = ui.snapshot();
  await ui.respond(0, { error: "The shoot day is temporarily unavailable." }, 500);
  assert.deepEqual(ui.snapshot(), draft); assert.match(ui.alerts().join(" "), /temporarily unavailable/);
  assert.equal(ui.hasRetry(), true); assert.equal(ui.submitDisabled(), true);
  ui.submit(); assert.equal(ui.writes.length, 0, "failed prefill must block its unresolved link");
  await ui.click(/load.*again|retry|try again/i);
  assert.equal(ui.reads.length, 2); assert.equal(ui.reads[1].url, "/api/production/schedule/day-a");
  assert.equal(ui.submitDisabled(), true); ui.submit(); assert.equal(ui.writes.length, 0);
  await ui.respond(1, day()); assert.equal(ui.submitDisabled(), false); assert.deepEqual(ui.alerts(), []);
  assert.equal(ui.value("generalNotes"), manualDraft.generalNotes);
  ui.submit(); assert.equal(ui.writes.length, 1); assertWrite(ui.writes[0], "day-a");
});

test("network prefill refusal offers retry and a draft-preserving in-page unlinked choice", async () => {
  const ui = await mountForm(); ui.fillDraft(); const draft = ui.snapshot();
  await ui.reject(0);
  assert.deepEqual(ui.snapshot(), draft); assert.match(ui.alerts().join(" "), /not loaded|could not be loaded/i);
  assert.equal(ui.hasRetry(), true); assert.equal(ui.submitDisabled(), true);
  ui.submit(); assert.equal(ui.writes.length, 0);
  await ui.click(/without.*(?:schedule|shoot day)|(?:unlink|remove|clear).*schedule/i);
  assert.deepEqual(ui.snapshot(), draft, "choosing an unlinked call sheet must preserve every manually entered field");
  assert.equal(ui.submitDisabled(), false); assert.equal(ui.writes.length, 0);
  ui.submit(); assert.equal(ui.writes.length, 1); assertWrite(ui.writes[0], null);
  for (const [field, value] of Object.entries(draft)) assert.equal(ui.writes[0].body[field], value, `${field} must survive the recovery choice`);
});

test("creation without a schedule query accepts the complete manual draft without prefill", async () => {
  const ui = await mountForm(""); ui.fillDraft(); const draft = ui.snapshot();
  assert.equal(ui.reads.length, 0); assert.equal(ui.submitDisabled(), false); assert.deepEqual(ui.alerts(), []);
  ui.submit(); assert.equal(ui.writes.length, 1); assertWrite(ui.writes[0], null);
  for (const [field, value] of Object.entries(draft)) assert.equal(ui.writes[0].body[field], value);
});

test("changing and removing the schedule query cannot retain the previous day link", async () => {
  const ui = await mountForm(); await ui.respond(0, day());
  await ui.query("day-b"); assert.equal(ui.reads.length, 2);
  assert.equal(ui.reads[1].url, "/api/production/schedule/day-b");
  assert.equal(ui.submitDisabled(), true, "a changed day must resolve before creation");
  ui.submit(); assert.equal(ui.writes.length, 0);
  await ui.respond(1, { ...day("day-b"), date: "2026-10-03T00:00:00.000Z", startTime: "9:00 AM" });
  assert.equal(ui.value("shootDate"), "2026-10-03"); assert.equal(ui.value("callTime"), "09:00");
  ui.submit(); assert.equal(ui.writes.length, 1); assertWrite(ui.writes[0], "day-b");
  // Keep the real form mounted after a refused create before changing its URL.
  await ui.finish(0, 409); assert.deepEqual(ui.navigations, []);
  const draft = ui.snapshot(); await ui.query("");
  assert.equal(ui.reads.length, 2); assert.deepEqual(ui.snapshot(), draft);
  assert.equal(ui.submitDisabled(), false); ui.submit(); assert.equal(ui.writes.length, 2); assertWrite(ui.writes[1], null);
});

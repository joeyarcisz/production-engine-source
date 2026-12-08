import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { cloneElement, createElement, isValidElement, type DependencyList, type EffectCallback, type ReactElement, type ReactNode, type SetStateAction } from "react";
import ts from "typescript";
import type { CreativeTabProps } from "../../app/app/production/projects/[id]/tabs/CreativeTab";

// CR1: independent, validation-first gate for the September 3 Creative packet.
// Execute the actual parent, private drawer, adminJson, LoadFailureNotice and
// EmptyState. Only React scheduling, HTTP timing, and unrelated child boundaries
// are supplied. Assertions inspect rendered controls/content and requests, never
// hook slots or a second implementation of the coverage/readiness calculation.
// DialogShell is an inert dialog host here; focus/layout remain parent browser QA.
// No database, real network, provider, write handler, or saved environment is used.
const ROOT = path.resolve(import.meta.dirname, "../..");
const componentFile = "app/app/production/projects/[id]/tabs/CreativeTab.tsx";
const runtimeRequire = createRequire(import.meta.url);
const projectA = "creative-recovery-project-a";
const projectB = "creative-recovery-project-b";
const now = "2026-09-03T09:00:00.000Z";
const authoredRefusal = "Creative detail is temporarily unavailable. Please load it again.";
const rawRuntime = "PRIVATE_RUNTIME_DETAIL_MUST_NOT_RENDER";
const rawBody = "PRIVATE_PROXY_BODY_MUST_NOT_RENDER";
const incomplete = /incomplete|not loaded|not yet loaded|could not be loaded|couldn.t be loaded|loading|unavailable|unable to load|failed request|not confirmed/i;
const retryLabel = /^(?:load\b.*again|retry\b|try again\b|reload\b)/i;
const bases = ["treatments", "references", "scripts", "shotlists"] as const;
type Base = (typeof bases)[number];
type Kind = "script" | "storyboard" | "references" | "moodboards" | "shot_list" | "notes" | "client_feedback";
type Props = {
  children?: ReactNode; name?: string; label?: string; value?: string | number;
  type?: string; role?: string; title?: string; kind?: Kind; href?: string;
  src?: string; alt?: string; disabled?: boolean; readOnly?: boolean;
  placeholder?: string; "aria-label"?: string;
  onClick?: (event: UiEvent) => unknown;
  onChange?: (event: UiEvent) => unknown;
  onUpload?: (result: { url: string; fileType: string }) => unknown;
  [key: string]: unknown;
};
type UiEvent = { target: { value: string }; currentTarget: { value: string }; preventDefault(): void; stopPropagation(): void };
type Element = ReactElement<Props>;
type Component = (props: Props) => ReactNode;
type EffectSlot = { deps?: DependencyList; cleanup?: () => void };
type Frame = { slots: unknown[]; effects: Map<number, EffectSlot>; index: number; mounted: boolean };
type Read = {
  url: string; method: string; credentials?: RequestCredentials; signal?: AbortSignal | null;
  settled: boolean; resolve(response: Response): void; reject(error: Error): void;
};
type Shot = {
  id: string; shotNumber: string; description: string; imageUrl: string | null;
  equipment: string | null; lighting: string | null; locationId: string | null;
  estimatedDuration: number | null;
};
type Summary = {
  id: string; projectId: string; title: string; sceneNumber: string | null;
  description: string | null; scheduleDayId: string | null;
  createdAt: string; updatedAt: string; _count: { shots: number };
};
type Detail = Summary & { shots: Shot[] };
type Fixture = {
  projectId: string; treatments: unknown[]; references: unknown[]; scripts: unknown[];
  shotlists: Summary[]; details: Record<string, Detail>;
};
type Reply = Response | Error;
const json = (body: unknown, status = 200) => Response.json(body, { status });
const sameDeps = (a?: DependencyList, b?: DependencyList) =>
  !!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  // An add-sheet row carries its button in the `action` prop, not children.
  return isValidElement<Props>(node)
    ? [node, ...elements(node.props.children), ...elements((node.props as { action?: ReactNode }).action)]
    : [];
}
function words(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(words).join(" ");
  return isValidElement<Props>(node) ? words(node.props.children) : "";
}
const text = (node: ReactNode) => words(node).replace(/\s+/g, " ").trim();
const baseUrl = (projectId: string, base: Base) => base === "shotlists"
  ? `/api/production/shotlists?projectId=${projectId}`
  : `/api/production/projects/${projectId}/${base}`;

function fixture(projectId = projectA, options: { empty?: boolean; allImages?: boolean; references?: boolean } = {}): Fixture {
  const shotlists: Summary[] = options.empty ? [] : [2, 8].map((count, index) => ({
    id: `${projectId}-list-${index === 0 ? "a" : "b"}`, projectId,
    title: `${projectId === projectA ? "Alpha" : "Bravo"} scene ${index + 1}`,
    sceneNumber: String(index + 1), description: "Synthetic creative test scene", scheduleDayId: null,
    createdAt: now, updatedAt: now, _count: { shots: count },
  }));
  const details = Object.fromEntries(shotlists.map((list, index) => [list.id, {
    ...list,
    shots: Array.from({ length: list._count.shots }, (_, shotIndex) => ({
      id: `${list.id}-shot-${shotIndex + 1}`, shotNumber: `${index + 1}${String.fromCharCode(65 + shotIndex)}`,
      description: `${projectId === projectA ? "Alpha" : "Bravo"} frame ${index + 1}.${shotIndex + 1}`,
      imageUrl: index === 0 || options.allImages ? `https://media.example.test/${list.id}/${shotIndex + 1}.jpg` : null,
      equipment: null, lighting: null, locationId: null, estimatedDuration: null,
    })),
  }]));
  const references = options.references ? ["SCRIPT", "STORYBOARD", "REFERENCE", "MOOD", "BRIEF", "OTHER"].map((category, index) => ({
    id: `${projectId}-ref-${category}`, projectId, category,
    title: `${category} fixture`, description: `${category} production note`, sourceAttribution: "Synthetic fixture author",
    fileUrl: `https://media.example.test/${projectId}/${category}.jpg`, externalUrl: null,
    fileType: "image/jpeg", sortOrder: index, createdAt: now, updatedAt: now,
  })) : [];
  return {
    projectId, shotlists, details, references,
    treatments: options.references ? [{ id: `${projectId}-treatment`, projectId, version: 3, title: "Treatment fixture", status: "APPROVED", content: "Approved fixture treatment", revisionNotes: null, createdBy: "Fixture producer", createdAt: now, updatedAt: now, files: [], _count: { slides: 4 } }] : [],
    scripts: options.references ? [{ id: `${projectId}-script`, projectId, version: 2, title: "Production script fixture", status: "LOCKED", pageCount: 5, runtimeSeconds: 90, updatedAt: now }] : [],
  };
}

const compiled = new Map<string, string>();
function compile(file: string): string {
  if (!compiled.has(file)) compiled.set(file, ts.transpileModule(readFileSync(path.join(ROOT, file), "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText);
  return compiled.get(file)!;
}

function mountCreative(t: TestContext) {
  const frames = new Map<string, Frame>();
  const activeFrames = new Set<string>();
  const effects: Array<() => void> = [];
  const requests: Read[] = [];
  const rows = new Map<string, ReactNode>();
  const lines = new Map<string, ReactNode>();
  let current: Frame | undefined;
  let tree: ReactNode;
  let drawerProps: Props | undefined;
  let dirty = false, mounted = true, lateStateWrites = 0;
  const props: CreativeTabProps = {
    projectId: projectA,
    project: { id: projectA, description: "Original creative north star", phase: "brief", deliverableNotes: null, scheduleDays: [], projectEquipment: [] },
  };
  function slot() {
    assert.ok(current, "hooks execute inside the actual component tree");
    return { frame: current, index: current.index++ };
  }
  function useState<T>(initial: T | (() => T)): [T, (next: SetStateAction<T>) => void] {
    const { frame, index } = slot();
    if (!(index in frame.slots)) frame.slots[index] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [frame.slots[index] as T, (next) => {
      if (!frame.mounted) { lateStateWrites += 1; return; }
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
  function useMemo<T>(factory: () => T, deps: DependencyList): T {
    const { frame, index } = slot();
    const prior = frame.slots[index] as { value: T; deps: DependencyList } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) frame.slots[index] = { value: factory(), deps };
    return (frame.slots[index] as { value: T }).value;
  }
  function useCallback<T>(callback: T, deps: DependencyList): T {
    const { frame, index } = slot();
    const prior = frame.slots[index] as { value: T; deps: DependencyList } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) frame.slots[index] = { value: callback, deps };
    return (frame.slots[index] as { value: T }).value;
  }
  function useEffect(callback: EffectCallback, deps?: DependencyList) {
    const { frame, index } = slot();
    const prior = frame.effects.get(index);
    if (prior && sameDeps(prior.deps, deps)) return;
    effects.push(() => {
      if (!frame.mounted) return;
      prior?.cleanup?.();
      const cleanup = callback();
      frame.effects.set(index, { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined });
    });
  }
  const fetchSeam: typeof fetch = (input, init) => {
    const url = String(input), method = init?.method ?? "GET";
    assert.equal(method, "GET", "Creative recovery must never invoke a write or provider route");
    assert.ok(/^\/api\/production\/(?:projects\/creative-recovery-project-[ab]\/(?:references|scripts|treatments)|shotlists(?:\?projectId=creative-recovery-project-[ab]|\/creative-recovery-project-[ab]-list-[ab]))$/.test(url), `unexpected load target ${url}`);
    assert.equal(init?.credentials, "include", "existing authenticated fetch semantics stay intact");
    return new Promise<Response>((resolve, reject) => {
      const request: Read = {
        url, method, credentials: init?.credentials, signal: init?.signal, settled: false,
        resolve(response) { assert.equal(request.settled, false, "a controlled read settles once"); request.settled = true; resolve(response); },
        reject(error) { assert.equal(request.settled, false); request.settled = true; reject(error); },
      };
      requests.push(request);
      // Intentionally do not auto-reject on abort. A server/queued JSON result
      // may finish late; the real component must guard its own state commits.
    });
  };
  const moduleCache = new Map<string, Record<string, unknown>>();
  const moduleFiles: Record<string, string> = {
    "@/lib/admin-fetch": "lib/admin-fetch.ts", "./admin-fetch": "lib/admin-fetch.ts",
    "@/lib/failure-honesty": "lib/failure-honesty.ts", "./safe-error": "lib/safe-error.ts",
    "@/lib/safe-error": "lib/safe-error.ts",
    "@/components/app/LoadFailureNotice": "components/app/LoadFailureNotice.tsx",
    "@/components/app/EmptyState": "components/app/EmptyState.tsx",
    "@/components/admin/AddSheetParts": "components/admin/AddSheetParts.tsx",
  };
  function scopedRequire(id: string): unknown {
    if (id === "react") return { ...runtimeRequire("react"), useState, useRef, useMemo, useCallback, useEffect, useLayoutEffect: useEffect, useId: () => useRef("creative-recovery-notice").current };
    if (id === "react/jsx-runtime") return runtimeRequire(id);
    if (id === "next/link" || id === "@/components/admin/LocalResourceLink") return { __esModule: true, default: "a" };
    if (id === "@/components/admin/ConfirmDialog") return { useConfirmDialog: () => ({ confirm: async () => false, ConfirmDialogEl: null }) };
    if (id === "@/components/admin/FileUpload") return { __esModule: true, default: "file-upload" };
    // The toast library is a leaf: it renders into its own portal, outside the
    // tree this checker walks. Record the calls so a failure reported by toast
    // is still observable here rather than silently counting as no report.
    if (id === "sonner") {
      const calls: { level: string; message: unknown }[] = [];
      const make = (level: string) => (message: unknown) => { calls.push({ level, message }); };
      const toast = Object.assign(make("default"), {
        error: make("error"), success: make("success"),
        message: make("message"), warning: make("warning"), info: make("info"),
        calls,
      });
      return { __esModule: true, toast, Toaster: "toaster" };
    }
    if (id === "@/components/admin/DialogShell") return {
      __esModule: true,
      default: (input: Props) => createElement("dialog-host", { role: "dialog", "aria-label": input.title }, input.children),
    };
    if (moduleFiles[id]) return load(moduleFiles[id]);
    // Type-only modules are real-required rather than mocked: mocking a shape
    // the component reads would let the checker pass on a shape that does not
    // exist. `production-types` joined this list when the creative surface
    // started reading the shared production shapes.
    if (id === "@/lib/dates" || id === "@/lib/portal-types" || id === "@/lib/production-types") return runtimeRequire(path.join(ROOT, id.slice(2)));
    throw new Error(`Unexpected checker import ${id}; review the boundary rather than silently mocking it`);
  }
  function load(file: string): Record<string, unknown> {
    if (!moduleCache.has(file)) {
      const output: Record<string, unknown> = {};
      moduleCache.set(file, output);
      // The otherwise-unreachable script kind is a compatibility control only:
      // export the actual private drawer in this in-memory module, not a copy.
      const expose = file === componentFile ? "\nexports.__checkerDrawer = CreativeDetailDrawer;" : "";
      new Function("require", "exports", "fetch", compile(file) + expose)(scopedRequire, output, fetchSeam);
    }
    return moduleCache.get(file)!;
  }
  const output = load(componentFile);
  const component = output.default as (input: CreativeTabProps) => ReactNode;
  const privateDrawer = output.__checkerDrawer as Component;
  function clean(frame: Frame) {
    for (const effect of frame.effects.values()) effect.cleanup?.();
    frame.effects.clear(); frame.mounted = false;
  }
  function renderComponent(fn: Component, input: Props, key: string): ReactNode {
    const previous = current;
    const frame = frames.get(key) ?? { slots: [], effects: new Map(), index: 0, mounted: true };
    frames.set(key, frame); activeFrames.add(key);
    frame.index = 0; frame.mounted = true; current = frame;
    let result: ReactNode;
    try { result = fn(input); } finally { current = previous; }
    const rendered = renderNode(result, `${key}/render`);
    if (fn.name === "SourceRow" && typeof input.name === "string") rows.set(input.name, rendered);
    if (fn.name === "DetailLine" && typeof input.label === "string") lines.set(input.label, rendered);
    if (fn.name === "CreativeDetailDrawer") drawerProps = input;
    return rendered;
  }
  function renderNode(node: ReactNode, key: string): ReactNode {
    if (Array.isArray(node)) return node.map((child, index) => renderNode(child, `${key}/${isValidElement(child) ? child.key ?? index : index}`));
    if (!isValidElement<Props>(node)) return node;
    if (typeof node.type === "function") return renderComponent(node.type as Component, node.props, `${key}:${node.type.name}`);
    return cloneElement(node, { children: renderNode(node.props.children, `${key}/children`) });
  }
  function render() {
    if (!mounted) return;
    let passes = 0;
    do {
      dirty = false; activeFrames.clear(); rows.clear(); lines.clear(); drawerProps = undefined;
      tree = renderComponent(() => component(props), {}, "root");
      for (const [key, frame] of frames) if (!activeFrames.has(key) && frame.mounted) clean(frame);
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 16, "the live Creative tree must settle");
    } while (dirty);
  }
  function click(node: Element | undefined) {
    assert.ok(node?.props.onClick, "a visible, usable recovery/action control must exist");
    if (node.props.disabled) return;
    const host = { value: String(node.props.value ?? "") };
    node.props.onClick({ target: host, currentTarget: host, preventDefault() {}, stopPropagation() {} });
  }
  function control(label: string | RegExp): Element | undefined {
    return elements(tree).find((node) => ["input", "textarea", "select"].includes(String(node.type)) &&
      (typeof label === "string" ? node.props["aria-label"] === label : label.test(node.props.placeholder ?? "")));
  }
  function change(node: Element | undefined, value: string) {
    assert.ok(node?.props.onChange, "the existing draft control must remain mounted");
    const host = { value };
    node.props.onChange({ target: host, currentTarget: host, preventDefault() {}, stopPropagation() {} }); render();
  }
  const button = (label: RegExp, within: ReactNode = tree) => elements(within).find((node) => node.type === "button" && label.test(text(node)));
  // The tab's sheet opens from the project header's + Add, through this hidden hook.
  const door = () => elements(tree).find((node) => node.type === "button" && (node.props as Record<string, unknown>)["data-project-add-door"] === true);
  const dialog = () => elements(tree).find((node) => node.props.role === "dialog");
  const section = (label: string) => elements(tree).find((node) => node.type === "section" && text(node).startsWith(label));
  function unmount() { if (!mounted) return; mounted = false; for (const frame of frames.values()) clean(frame); }
  t.after(unmount);
  render();
  return {
    requests, render, click, button, door, control, change, dialog, section, unmount,
    text: () => text(tree), row: (name: string) => rows.get(name), line: (name: string) => text(lines.get(name)),
    alerts: (within: ReactNode = tree) => elements(within).filter((node) => node.props.role === "alert").map(text).join(" "),
    images: (within: ReactNode = tree) => elements(within).filter((node) => node.type === "img").map((node) => node.props.src),
    retry: (within: ReactNode = tree) => button(retryLabel, within),
    lateStateWrites: () => lateStateWrites,
    pending: (url?: string) => requests.filter((request) => !request.settled && (!url || request.url === url)),
    async flush() { await new Promise<void>((resolve) => setImmediate(resolve)); assert.doesNotThrow(render, "untrusted HTTP data must not crash the live Creative tree"); },
    setProject(projectId: string) { props.projectId = projectId; props.project = { ...props.project, id: projectId, description: `${projectId} north star` }; render(); },
    openRow(name: string) { click(button(/^(Open|Review)$/i, rows.get(name))); render(); assert.ok(dialog(), `${name} must open its existing drawer`); },
    compatibilityDrawer(kind: Kind) {
      assert.ok(drawerProps, "capture the actual parent-provided drawer props first");
      return renderComponent(privateDrawer, { ...drawerProps, kind }, `compatibility:${kind}`);
    },
    attachFixture() {
      const upload = elements(tree).find((node) => node.type === "file-upload");
      assert.ok(upload?.props.onUpload); upload.props.onUpload({ url: "https://media.example.test/unsaved-board.jpg", fileType: "image/jpeg" }); render();
    },
  };
}
type Harness = ReturnType<typeof mountCreative>;

function reply(request: Read, value: Reply) { if (value instanceof Error) request.reject(value); else request.resolve(value); }
async function settleBase(h: Harness, data: Fixture, overrides: Partial<Record<Base, Reply>> = {}) {
  for (const base of bases) {
    const pending = h.pending(baseUrl(data.projectId, base));
    assert.equal(pending.length, 1, `one ${base} read per explicit load sequence`);
    reply(pending[0], overrides[base] ?? json(data[base]));
  }
  await h.flush();
}
async function settleDetails(h: Harness, data: Fixture, overrides: Record<string, Reply> = {}) {
  for (const list of data.shotlists) {
    for (const request of h.pending(`/api/production/shotlists/${list.id}`)) reply(request, overrides[list.id] ?? json(data.details[list.id]));
  }
  await h.flush();
}
async function settle(h: Harness, data = fixture(), overrides: { base?: Partial<Record<Base, Reply>>; details?: Record<string, Reply> } = {}) {
  await settleBase(h, data, overrides.base); await settleDetails(h, data, overrides.details);
}
async function partial(h: Harness, data = fixture(), failure: Reply = json({ error: authoredRefusal }, 500)) {
  await settle(h, data, { details: { [data.shotlists[1].id]: failure } });
}
function assertNoCompleteClaims(h: Harness) {
  const shotRow = text(h.row("Shot List"));
  const readiness = text(h.section("Creative Checklist"));
  assert.ok(!/\blocked\b/i.test(shotRow), "an incomplete Shot List row cannot say Locked");
  assert.ok(!/Shot list locked/i.test(readiness), "incomplete readiness cannot say Shot list locked");
  assert.ok(!/Nothing in the creative is out of step\./.test(h.text()), "unknown shot coverage cannot clear Creative alignment");
  assert.ok(!/No gaps visible/.test(h.text()), "unknown shot coverage cannot say No gaps visible");
  assert.ok(!/\d+\s+(?:not storyboarded shots?|shots? not storyboarded)/i.test(shotRow), "unavailable frames cannot be counted as definitively missing");
  assert.ok(!/\d+\s+shots?\s+not storyboarded/i.test(text(h.section("Creative Conflicts"))), "alignment cannot turn unavailable frames into a confirmed missing-shot warning");
}
function assertRecoverable(h: Harness, within?: ReactNode) {
  const region = within ?? h.section("Creative Checklist");
  assert.ok(incomplete.test(text(region)) || incomplete.test(h.alerts(within)), "the affected region must explain its incomplete load");
  const pendingRetry = h.button(/^Loading\b/i, within);
  assert.ok(h.retry(within) || pendingRetry?.props.disabled, "the viewing region must offer an explicit retry or its disabled pending state");
  assert.ok(!h.text().includes(rawRuntime) && !h.text().includes(rawBody), "raw runtime/proxy details must not reach the producer");
}
function assertLoadedFrames(h: Harness, data: Fixture) {
  const sources = h.images();
  for (const shot of data.details[data.shotlists[0].id].shots) {
    assert.ok(shot.imageUrl, "the positive list-A fixture has a frame on every shot");
    assert.ok(sources.includes(shot.imageUrl), "successful frames must remain visible");
  }
}
function startRetry(h: Harness, within?: ReactNode) { const control = h.retry(within); h.click(control); h.render(); return control; }

test("CR1 initial loading is unknown, not missing work or clear alignment", (t) => {
  const h = mountCreative(t);
  assert.equal(h.requests.length, 4);
  assert.ok(/loading/i.test(h.text()), "initial progress must be visible");
  assertNoCompleteClaims(h);
  assert.ok(!/\bMissing\b/.test(text(h.row("Shot List"))), "pending shot data is not confirmed missing");
  assert.ok(!/No visual references attached\./.test(h.text()), "pending visual data is not confirmed empty");
});

for (const [name, failure] of [
  ["500", () => json({ error: authoredRefusal }, 500)],
  ["401", () => json({ error: "Sign in again to load creative detail." }, 401)],
  ["404", () => json({ error: "Shot list not found." }, 404)],
  ["network rejection", () => new Error(rawRuntime)],
  ["invalid JSON", () => new Response("{", { headers: { "content-type": "application/json" } })],
  ["HTML response", () => new Response(rawBody, { status: 502, headers: { "content-type": "text/html" } })],
] as const) {
  test(`CR1 A2/B8 ${name}: incomplete coverage never becomes Locked or clear`, async (t) => {
    const h = mountCreative(t), data = fixture(); await partial(h, data, failure());
    assertNoCompleteClaims(h); assertRecoverable(h); assertLoadedFrames(h, data);
    const row = text(h.row("Shot List"));
    assert.ok(!/\b2 planned shots\b/.test(row), "the known eight-shot summary cannot disappear from the planned total");
    assert.ok(incomplete.test(row), "a planned total shown with unavailable detail must be qualified");
  });
}

for (const row of ["Storyboard", "Shot List"]) {
  test(`CR1 partial ${row} drawer contains its own error, retry, and honest counts`, async (t) => {
    const h = mountCreative(t), data = fixture(); await partial(h, data); h.openRow(row);
    assertRecoverable(h, h.dialog()); assertNoCompleteClaims(h);
    assert.ok(!/\d+ covered\s*\/\s*\d+ missing/.test(text(h.dialog())), "partial coverage must not be presented as complete covered/missing totals");
    if (row === "Shot List") {
      for (const list of data.shotlists) assert.ok(text(h.dialog()).includes(list.title), "both known summaries stay reviewable");
      for (const label of ["Linked to locations", "Linked to gear"]) assert.ok(!h.line(label) || incomplete.test(h.line(label)) || /\bloaded\b|\bknown\b/i.test(h.line(label)), `${label} from partial shots must be qualified or withheld`);
    }
    else assertLoadedFrames(h, data);
  });
}

test("CR1 all details refused keeps a review/recovery path, not an Add-only empty storyboard", async (t) => {
  const h = mountCreative(t), data = fixture();
  await settle(h, data, { details: Object.fromEntries(data.shotlists.map((list) => [list.id, json({ error: authoredRefusal }, 500)])) });
  assertNoCompleteClaims(h); assertRecoverable(h);
  const row = h.row("Storyboard");
  assert.ok(!/\bMissing\b/.test(text(row)), "unloaded frames are not confirmed missing");
  assert.ok(elements(row).some((node) => (node.type === "button" || node.type === "a") && /review|open|load|retry/i.test(text(node))), "the storyboard must offer review or recovery before claiming creation is needed");
  assert.ok(!/No visual references attached\./.test(h.text()), "failed frames must not masquerade as an empty visual strip");
});

test("CR1 partial retry stays incomplete while pending and deduplicates repeated actions", async (t) => {
  const h = mountCreative(t); await partial(h); const count = h.requests.length;
  const retry = h.retry(); h.click(retry); h.click(retry); h.render();
  assert.equal(h.requests.length - count, 4, "two ordinary rapid retries enqueue one four-collection load");
  assertNoCompleteClaims(h); assertRecoverable(h); assertLoadedFrames(h, fixture());
  assert.ok(elements(h.section("Creative Checklist")).some((node) => node.type === "button" && node.props.disabled && /loading/i.test(text(node))), "pending retry must remain visible and disabled");
});

test("CR1 in-drawer retry stays open, preserves frames and performs GET-only recovery", async (t) => {
  const h = mountCreative(t), data = fixture(); await partial(h, data); h.openRow("Storyboard");
  const count = h.requests.length, retry = h.retry(h.dialog()); h.click(retry); h.click(retry); h.render();
  assert.equal(h.requests.length - count, 4); assert.ok(h.dialog(), "retry must not close the drawer");
  assertNoCompleteClaims(h); assertLoadedFrames(h, data);
  await settle(h, data);
  assert.ok(h.dialog()); assert.match(h.line("Missing shots"), /8 shots not storyboarded/);
  assert.equal(h.alerts(h.dialog()), ""); assert.ok(h.requests.every((request) => request.method === "GET"));
});

test("CR1 failure during a second detail retry retains notice, content and another retry", async (t) => {
  const h = mountCreative(t), data = fixture(); await partial(h, data); startRetry(h);
  await partial(h, data); assertNoCompleteClaims(h); assertRecoverable(h); assertLoadedFrames(h, data);
});

for (const base of bases) {
  test(`CR1 ${base} base failure after partial data retains incomplete state and recovery`, async (t) => {
    const h = mountCreative(t), data = fixture(); await partial(h, data); startRetry(h);
    await settleBase(h, data, { [base]: json({ error: "Creative collections could not be refreshed." }, 503) });
    assertNoCompleteClaims(h); assertRecoverable(h); assertLoadedFrames(h, data);
    h.openRow("Storyboard"); assertRecoverable(h, h.dialog());
  });
}

test("CR1 a failed base reload is recoverable inside an open references drawer too", async (t) => {
  const h = mountCreative(t), data = fixture(projectA, { references: true }); await partial(h, data); startRetry(h);
  h.openRow("Visual References");
  await settleBase(h, data, { references: json({ error: "References could not be refreshed." }, 500) });
  assert.ok(h.dialog()); assertRecoverable(h, h.dialog()); assert.ok(text(h.dialog()).includes("REFERENCE fixture"));
});

for (const base of bases) {
  for (const [name, response] of [
    ["HTTP refusal", () => json({ error: "Creative collection temporarily unavailable." }, 503)],
    ["null collection", () => json(null)],
    ["object collection", () => json({ private: rawBody })],
    ["invalid JSON", () => new Response("{", { headers: { "content-type": "application/json" } })],
  ] as const) {
    test(`CR1 initial ${base} ${name} is recoverable and cannot claim empty/complete`, async (t) => {
      const h = mountCreative(t), data = fixture();
      await settleBase(h, data, { [base]: response() }); await settleDetails(h, data);
      assertNoCompleteClaims(h); assertRecoverable(h);
      assert.ok(!/No visual references attached\./.test(h.text()), "base failure is not an empty workspace");
    });
  }
}

const invalidDetail: Array<[string, (detail: Detail) => unknown]> = [
  ["null", () => null], ["array", () => []], ["string", () => rawBody], ["empty object", () => ({})],
  ["wrong list identity", (detail) => ({ ...detail, id: "wrong-list-id" })],
  ["missing list identity", (detail) => ({ ...detail, id: undefined })],
  ["wrong project", (detail) => ({ ...detail, projectId: projectB })],
  ["missing project", (detail) => ({ ...detail, projectId: undefined })],
  ["null shots", (detail) => ({ ...detail, shots: null })],
  ["object shots", (detail) => ({ ...detail, shots: {} })],
  ["null shot", (detail) => ({ ...detail, shots: [null] })],
  ["missing shot identity", (detail) => ({ ...detail, shots: [{ ...detail.shots[0], id: undefined }] })],
  ["non-string frame", (detail) => ({ ...detail, shots: [{ ...detail.shots[0], imageUrl: 42 }] })],
];
for (const [name, invalid] of invalidDetail) {
  test(`CR1 malformed detail ${name} cannot enter coverage or crash the workspace`, async (t) => {
    const h = mountCreative(t), data = fixture(), second = data.shotlists[1].id;
    await partial(h, data, json(invalid(data.details[second])));
    assertNoCompleteClaims(h); assertRecoverable(h); assertLoadedFrames(h, data);
  });
}

test("CR1 North Star and reference URL drafts survive pending and failed retries", async (t) => {
  const h = mountCreative(t), data = fixture(); await partial(h, data);
  h.click(h.button(/^Original creative north star$/)); h.render();
  h.change(h.control("Add the one-sentence visual direction for this project."), "  Preserve this North Star draft  ");
  h.click(h.door()); h.render(); h.click(h.button(/^Add reference$/)); h.render();
  h.change(h.control(/Reference title/), "  Preserve reference title  ");
  h.change(h.control("Short production note"), "Keep the exact description");
  h.change(h.control("Source or attribution"), "Keep attribution");
  h.click(h.button(/^URL$/)); h.render(); h.change(h.control("https://..."), "https://media.example.test/unsaved-reference");
  const draft = () => [h.control("Add the one-sentence visual direction for this project.")?.props.value, h.control(/Reference title/)?.props.value, h.control("Short production note")?.props.value, h.control("Source or attribution")?.props.value, h.control("https://...")?.props.value];
  const before = draft(); startRetry(h); assert.deepEqual(draft(), before);
  await partial(h, data); assert.deepEqual(draft(), before);
  assert.ok(h.requests.every((request) => request.method === "GET"));
});

test("CR1 an attached reference draft remains attached after a base retry failure", async (t) => {
  const h = mountCreative(t), data = fixture(); await partial(h, data);
  h.click(h.door()); h.render(); h.click(h.button(/^Add reference$/)); h.render(); h.attachFixture();
  assert.ok(h.text().includes("File attached.")); startRetry(h);
  await settleBase(h, data, { scripts: json({ error: "Scripts temporarily unavailable." }, 500) });
  assert.ok(h.text().includes("File attached.")); assert.ok(h.button(/^Remove$/));
  assert.ok(h.requests.every((request) => request.method === "GET"));
});

test("CR1 successful retry restores ten planned, two covered, eight missing without changing actions", async (t) => {
  const h = mountCreative(t), data = fixture(); await partial(h, data); startRetry(h); await settle(h, data);
  assert.match(text(h.row("Shot List")), /10 planned shots/); assert.match(text(h.row("Shot List")), /8 not storyboarded shots/);
  assert.match(text(h.row("Shot List")), /Incomplete/); assert.equal(h.alerts(), "");
  h.openRow("Shot List"); assert.match(h.line("Storyboard coverage"), /2 covered \/ 8 missing/);
  for (const list of data.shotlists) assert.ok(elements(h.dialog()).some((node) => node.props.href === `/app/production/projects/${projectA}/shotlists/${list.id}`));
  assert.ok(elements(h.dialog()).some((node) => node.props.href === `/app/production/projects/${projectA}/shotlists/new`));
});

for (const stage of ["base success", "base failure", "detail success", "detail failure"] as const) {
  test(`CR1 late previous-project ${stage} cannot replace the current project's result`, async (t) => {
    const h = mountCreative(t), a = fixture(), b = fixture(projectB);
    if (stage.startsWith("detail")) await settleBase(h, a);
    h.setProject(projectB); await settle(h, b);
    if (stage.startsWith("base")) await settleBase(h, a, stage === "base failure" ? { references: json({ error: "Old project refusal." }, 500) } : {});
    await settleDetails(h, a, stage === "detail failure" ? { [a.shotlists[1].id]: json({ error: "Old project detail refusal." }, 500) } : {});
    assert.ok(!h.text().includes("Old project"), "obsolete errors must not overwrite current feedback");
    assert.ok(h.images().every((src) => !String(src).includes(projectA)), "obsolete frames must not replace current project frames");
    assert.ok(h.images().some((src) => String(src).includes(projectB)), "current project frames remain present");
    assert.equal(h.alerts(), ""); h.openRow("Shot List");
    assert.ok(text(h.dialog()).includes("Bravo scene 1") && !text(h.dialog()).includes("Alpha scene 1"));
  });
}

test("CR1 a late old-project completion cannot end the current project's pending load", async (t) => {
  const h = mountCreative(t), a = fixture(); await settleBase(h, a); h.setProject(projectB);
  await settleDetails(h, a);
  assert.ok(/loading/i.test(text(h.section("Creative Source Checklist"))) || /loading/i.test(text(h.section("Creative Checklist"))), "old finally must not clear current loading");
  assert.ok(h.images().every((src) => !String(src).includes(projectA)));
  assertNoCompleteClaims(h);
});

for (const stage of ["base", "detail"] as const) {
  test(`CR1 unmount guards late ${stage} results without state writes`, async (t) => {
    const h = mountCreative(t), data = fixture(); if (stage === "detail") await settleBase(h, data);
    h.unmount();
    if (stage === "base") await settleBase(h, data);
    await settleDetails(h, data);
    assert.equal(h.lateStateWrites(), 0, "unmounted load callbacks must not commit state");
  });
}

test("CR1 healthy complete data keeps the existing Locked and no-gap semantics", async (t) => {
  const h = mountCreative(t), data = fixture(projectA, { allImages: true }); await settle(h, data);
  assert.match(text(h.row("Shot List")), /Locked/); assert.match(text(h.row("Shot List")), /10 planned shots/);
  assert.ok(h.text().includes("Nothing in the creative is out of step.")); assert.equal(h.alerts(), "");
  h.openRow("Storyboard"); assert.match(h.line("Missing shots"), /No gaps visible/);
  assert.equal(h.images(h.dialog()).length, 10);
});

test("CR1 genuinely empty data preserves existing explanations and creation routes", async (t) => {
  const h = mountCreative(t); await settle(h, fixture(projectA, { empty: true }));
  assert.match(text(h.row("Shot List")), /Missing/); assert.match(text(h.row("Shot List")), /Add creates the first one/);
  assert.ok(elements(h.row("Shot List")).some((node) => node.props.href === `/app/production/projects/${projectA}/shotlists/new`));
  assert.ok(h.text().includes("No visual references attached.")); assert.ok(h.door());
  assert.ok(h.text().includes("Nothing in the creative is out of step.")); assert.equal(h.alerts(), "");
});

const healthyKinds: Array<[Kind, string, string]> = [
  ["storyboard", "Storyboard", "STORYBOARD fixture"],
  ["references", "Visual References", "REFERENCE fixture"],
  ["moodboards", "Moodboards", "MOOD fixture"],
  ["shot_list", "Shot List", "Alpha scene 1"],
  ["notes", "Creative Notes", "BRIEF fixture"],
  ["client_feedback", "Client Feedback", "OTHER fixture"],
];
for (const [kind, row, expected] of healthyKinds) {
  test(`CR1 healthy ${kind} drawer retains content and existing actions`, async (t) => {
    const h = mountCreative(t); await settle(h, fixture(projectA, { references: true })); h.openRow(row);
    assert.ok(text(h.dialog()).includes(expected)); assert.equal(h.alerts(h.dialog()), "");
    assert.ok(h.button(/^Close$/, h.dialog()));
    if (!["storyboard", "shot_list"].includes(kind)) {
      assert.ok(h.button(/^Delete$/, h.dialog()), "existing delete action remains present but is not executed");
      assert.ok(elements(h.dialog()).some((node) => node.type === "a" && text(node) === "Open"));
    }
  });
}

test("CR1 healthy script compatibility drawer uses the actual private component, without inventing navigation", async (t) => {
  const h = mountCreative(t); await settle(h, fixture(projectA, { references: true })); h.openRow("Storyboard");
  const script = h.compatibilityDrawer("script");
  assert.ok(text(script).includes("SCRIPT fixture")); assert.ok(h.button(/^Delete$/, script));
  assert.ok(elements(script).some((node) => node.type === "a" && text(node) === "Open"));
  assert.ok(elements(h.row("Script")).some((node) => node.props.href === `/app/production/projects/${projectA}/script`), "the reachable Script action still opens the real Script model page");
});

test("CR1 healthy + Add sheet keeps all existing entry actions", async (t) => {
  const h = mountCreative(t); await settle(h, fixture(projectA, { references: true }));
  h.click(h.door()); h.render();
  for (const name of ["Add script", "Add storyboard", "Add reference", "Add moodboard", "Add client feedback"]) assert.ok(h.button(new RegExp(`^${name}$`)), `${name} remains available`);
  assert.ok(elements(h.section("Creative North Star")).some((node) => node.props.href === `/app/production/projects/${projectA}/treatment`));
  assert.ok(elements(h.section("Creative North Star")).some((node) => node.props.href === `/app/production/projects/${projectA}/shotlists/new`));
  assert.ok(h.requests.every((request) => request.method === "GET"));
});

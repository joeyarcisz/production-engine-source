import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { cloneElement, isValidElement, type DependencyList, type EffectCallback, type ReactElement, type ReactNode, type SetStateAction } from "react";
import ts from "typescript";
import type { ShotEntry, ShotListDetail } from "../../lib/production-types";

const componentPath = "app/app/production/projects/[id]/shotlists/[shotListId]/ShotListDetailClient.tsx";
const sourceRoot = process.env.PE_SHOT_INLINE_TEST_SOURCE_ROOT ?? process.cwd();
const runtimeRequire = createRequire(import.meta.url);
type Field = "shotNumber" | "description" | "size" | "movement";
type KeyEvent = { key: string; preventDefault(): void; stopPropagation(): void };
type ElementProps = {
  children?: ReactNode;
  shot?: ShotEntry;
  value?: string;
  type?: string;
  role?: string;
  disabled?: boolean;
  "aria-label"?: string;
  onClick?: () => unknown;
  onChange?: (event: { target: { value: string } }) => unknown;
  onBlur?: () => unknown;
  onKeyDown?: (event: KeyEvent) => unknown;
};
type Element = ReactElement<ElementProps>;
type Component = (props: ElementProps) => ReactNode;
type HookFrame = { slots: unknown[]; index: number };
type RequestRecord = {
  url: string;
  method: string;
  body: Record<string, unknown>;
  resolve(response: Response): void;
  reject(error: Error): void;
};

function shot(id: string, description: string, sortOrder: number): ShotEntry {
  return {
    id, shotNumber: sortOrder === 0 ? "1A" : "1B", description, sortOrder,
    size: "CU", movement: "Static", angle: "Eye Level", lens: "50mm", frameRate: "24fps",
    equipment: "Tripod", lighting: "Window", notes: "Preserve these notes",
    imageUrl: "https://media.example.test/storyboard.jpg", completed: false,
    ingestStatus: "NOT_RECEIVED", sourceLabel: null, fileCount: null, missingMedia: false,
    ingestNotes: null, ingestedAt: null, taggedAt: null, deliveredAt: null,
    estimatedDuration: null, locationId: null, blockingNotes: null,
    cameraPlacement: null, lightingPlotNotes: null,
  };
}
const originalShots = [shot("shot-a", "First coverage", 0), shot("shot-b", "Second coverage", 1)];
const draft = "A new close-up that must survive a refused save";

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
  !!a && !!b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

/** Execute the real parent AND SortableRow, each with a stable hook frame.
 * Assertions observe rendered editors, row props, notifications and requests;
 * they never inspect state slots or match implementation source strings. */
function mountList() {
  const frames = new Map<string, HookFrame>();
  const rowNodes = new Map<string, ReactNode>();
  const rowData = new Map<string, ShotEntry>();
  const effects: Array<() => void> = [];
  const notices: string[] = [];
  const requests: RequestRecord[] = [];
  let current: HookFrame | undefined;
  let tree: ReactNode;
  let dirty = false;

  function slot() {
    assert.ok(current, "hooks must execute inside a component");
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
  function useCallback<T>(callback: T, deps: DependencyList): T {
    const { frame, index } = slot();
    const prior = frame.slots[index] as { value: T; deps: DependencyList } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) frame.slots[index] = { value: callback, deps };
    return (frame.slots[index] as { value: T }).value;
  }
  function useId(): string {
    const { frame, index } = slot();
    if (!(index in frame.slots)) frame.slots[index] = `test-id-${index}`;
    return frame.slots[index] as string;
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
  const fetchSeam: typeof fetch = (input, init) => new Promise<Response>((resolve, reject) => {
    requests.push({
      url: String(input), method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {},
      resolve, reject,
    });
  });
  const file = path.join(sourceRoot, componentPath);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports: { default?: (props: { shotList: ShotListDetail }) => ReactNode } = {};
  const scopedRequire = (id: string): unknown => {
    if (id === "react") return { ...runtimeRequire("react"), useState, useRef, useCallback, useEffect, useId };
    if (id === "sonner") return { toast: { error: (message: string) => notices.push(message) } };
    if (id === "next/navigation") return { useRouter: () => ({ push() {}, refresh() {} }) };
    if (id === "next/link" || id === "next/image") return { __esModule: true, default: id === "next/link" ? "a" : "img" };
    if (id === "@/components/admin/ConfirmDialog") return { useConfirmDialog: () => ({ confirm: async () => false, ConfirmDialogEl: null }) };
    if (id === "@/components/admin/AdminPaper") return { AdminPaperPage: "main" };
    if (id === "@/components/shared/ShareDocPanel") return { ShareDocPanel: () => null };
    if (id.startsWith("@/components/")) return { __esModule: true, default: () => null };
    if (id === "@dnd-kit/core") return { DndContext: "dnd-context", PointerSensor: {}, useSensor: () => ({}), useSensors: () => [] };
    if (id === "@dnd-kit/sortable") return {
      SortableContext: "sortable-context", verticalListSortingStrategy: {},
      arrayMove: runtimeRequire("@dnd-kit/sortable").arrayMove,
      useSortable: () => ({ attributes: {}, listeners: {}, setNodeRef() {}, transform: null, transition: undefined, isDragging: false }),
    };
    if (id === "@dnd-kit/utilities") return { CSS: { Transform: { toString: () => undefined } } };
    return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
  };
  new Function("require", "exports", "fetch", outputText)(scopedRequire, exports, fetchSeam);
  assert.ok(exports.default);
  const component = exports.default;
  const list: ShotListDetail = {
    id: "inline-list", projectId: "inline-project", scheduleDayId: null,
    title: "Inline recovery", sceneNumber: null, description: null,
    workflowStatus: "PLANNING", workflowUpdatedAt: null,
    project: { id: "inline-project", title: "Synthetic project" },
    shots: structuredClone(originalShots), createdAt: "2026-09-03T00:00:00Z", updatedAt: "2026-09-03T00:00:00Z",
  };

  function renderComponent(fn: Component, props: ElementProps, key: string): ReactNode {
    const previous = current;
    const frame = frames.get(key) ?? { slots: [], index: 0 };
    frames.set(key, frame);
    frame.index = 0;
    current = frame;
    const result = fn(props);
    current = previous;
    return renderNode(result, key);
  }
  function renderNode(node: ReactNode, key: string): ReactNode {
    if (Array.isArray(node)) return node.map((child, i) => renderNode(child, `${key}/${isValidElement(child) ? child.key ?? i : i}`));
    if (!isValidElement<ElementProps>(node)) return node;
    if (typeof node.type === "function") {
      const result = renderComponent(node.type as Component, node.props, key);
      if (node.props.shot) {
        rowData.set(node.props.shot.id, node.props.shot);
        rowNodes.set(node.props.shot.id, result);
      }
      return result;
    }
    return cloneElement(node, { children: renderNode(node.props.children, `${key}/children`) });
  }
  function render() {
    let passes = 0;
    do {
      dirty = false;
      rowNodes.clear(); rowData.clear();
      tree = renderComponent(() => component({ shotList: list }), {}, "root");
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 10, "the test render must settle");
    } while (dirty);
  }
  const editor = (id: string) => elements(rowNodes.get(id)).find((element) =>
    element.type === "select" || (element.type === "input" && element.props.type === "text"));
  const event = (key: string): KeyEvent => ({ key, preventDefault() {}, stopPropagation() {} });
  async function flush() { await new Promise<void>((resolve) => setImmediate(resolve)); render(); }
  render();

  return {
    requests,
    snapshot: () => structuredClone([...rowData.values()]),
    value: (id: string) => editor(id)?.props.value,
    errors: () => [...notices, ...elements(tree).filter((element) => element.props.role === "alert").map(textContent)],
    deleteDisabled(id: string) {
      const buttons = elements(rowNodes.get(id)).filter((element) => element.type === "button" && element.props["aria-label"] === "Delete shot");
      assert.equal(buttons.length, 1, "each shot must expose its actual delete control");
      return Boolean(buttons[0].props.disabled);
    },
    open(id: string, field: Field = "description") {
      const value = rowData.get(id)?.[field];
      const cells = elements(rowNodes.get(id)).filter((element) => element.type === "td" && !!element.props.onClick && textContent(element) === value);
      assert.equal(cells.length, 1, "the visible value must expose its inline editor");
      cells[0].props.onClick!(); render();
    },
    change(id: string, value: string) {
      const input = editor(id);
      assert.ok(input?.props.onChange, "the draft editor must be mounted");
      input.props.onChange({ target: { value } }); render();
    },
    key(id: string, key: string) {
      const input = editor(id);
      assert.ok(input?.props.onKeyDown);
      input.props.onKeyDown(event(key)); render();
    },
    enterAndBlur(id: string) {
      const input = editor(id);
      assert.ok(input?.props.onKeyDown && input.props.onBlur);
      // All three callbacks share the pre-render closure, like a rapid Enter
      // followed by blur. A state-only busy flag cannot deduplicate this.
      input.props.onKeyDown(event("Enter"));
      input.props.onKeyDown(event("Enter"));
      input.props.onBlur(); render();
    },
    escapeAndBlur(id: string) {
      const input = editor(id);
      assert.ok(input?.props.onKeyDown && input.props.onBlur);
      input.props.onKeyDown(event("Escape"));
      input.props.onBlur(); render();
    },
    toggle(id: string) {
      const checkbox = elements(rowNodes.get(id)).find((element) => element.type === "input" && element.props.type === "checkbox");
      assert.ok(checkbox?.props.onChange);
      checkbox.props.onChange({ target: { value: "" } }); render();
    },
    async respond(index: number, status: number, body: unknown) {
      assert.ok(requests[index]); requests[index].resolve(Response.json(body, { status })); await flush();
    },
    async failNetwork(index: number) {
      assert.ok(requests[index]); requests[index].reject(new TypeError("Failed to fetch")); await flush();
    },
  };
}

function editingDraft() {
  const form = mountList();
  form.open("shot-a"); form.change("shot-a", draft);
  return form;
}

test("pending inline PATCH keeps the editor and draft open without changing confirmed shots", async () => {
  const form = editingDraft();
  form.key("shot-a", "Enter");
  assert.equal(form.requests.length, 1);
  assert.equal(form.requests[0].url, "/api/production/shotlists/inline-list/shots/shot-a");
  assert.equal(form.requests[0].method, "PATCH");
  assert.deepEqual(form.requests[0].body, { description: draft });
  assert.equal(form.value("shot-a"), draft, "pending save must keep the producer's draft visible");
  assert.deepEqual(form.snapshot(), originalShots);
  await form.respond(0, 200, { ...originalShots[0], description: draft });
});

test("duplicate Enter and blur callbacks submit one inline PATCH", async () => {
  const form = editingDraft();
  form.enterAndBlur("shot-a");
  assert.equal(form.requests.length, 1);
  assert.equal(form.value("shot-a"), draft);
  await form.respond(0, 200, { ...originalShots[0], description: draft });
  assert.equal(form.value("shot-a"), undefined);
});

for (const failure of ["409", "network"] as const) {
  test(`${failure} keeps the inline draft and confirmed rows, reports an error, and permits retry`, async () => {
    const form = editingDraft();
    form.key("shot-a", "Enter");
    if (failure === "409") await form.respond(0, 409, { error: "Project is closed. Reopen it to edit the shot." });
    else await form.failNetwork(0);
    assert.equal(form.value("shot-a"), draft, "a refused edit must remain available for retry");
    assert.deepEqual(form.snapshot(), originalShots);
    assert.ok(form.errors().some((message) => /could not|closed|try again/i.test(message)), "a failed save must report a visible error");
    form.key("shot-a", "Enter");
    assert.equal(form.requests.length, 2);
    assert.deepEqual(form.requests[1].body, { description: draft });
    await form.respond(1, 200, { ...originalShots[0], description: draft });
    assert.equal(form.value("shot-a"), undefined);
    assert.deepEqual(form.snapshot(), [{ ...originalShots[0], description: draft }, originalShots[1]]);
  });
}

test("successful inline save applies only its returned field and closes its editor", async () => {
  const form = editingDraft();
  form.key("shot-a", "Enter");
  await form.respond(0, 200, { ...originalShots[0], description: "Saved close-up", lens: "stale lens", completed: true });
  assert.deepEqual(form.snapshot(), [{ ...originalShots[0], description: "Saved close-up" }, originalShots[1]]);
  assert.equal(form.value("shot-a"), undefined);
  assert.equal(form.value("shot-b"), undefined);
});

for (const status of [200, 409]) {
  test(`inline ${status} cannot roll back a successful change to another shot`, async () => {
    const form = editingDraft();
    form.key("shot-a", "Enter");
    form.toggle("shot-b");
    assert.equal(form.requests.length, 2);
    assert.deepEqual(form.requests[1].body, { completed: true });
    await form.respond(1, 200, { ...originalShots[1], completed: true });
    await form.respond(0, status, status === 200 ? { ...originalShots[0], description: draft } : { error: "Project is closed." });
    assert.deepEqual(form.snapshot(), [
      { ...originalShots[0], description: status === 200 ? draft : originalShots[0].description },
      { ...originalShots[1], completed: true },
    ]);
  });
}

test("Escape followed by blur cancels the draft without sending a request", () => {
  const form = editingDraft();
  form.escapeAndBlur("shot-a");
  assert.equal(form.requests.length, 0);
  assert.equal(form.value("shot-a"), undefined);
  assert.deepEqual(form.snapshot(), originalShots);
});

test("switching cells during a pending or failed save cannot replace the retained draft", async () => {
  const form = editingDraft();
  form.key("shot-a", "Enter");
  form.open("shot-a", "size"); form.open("shot-b");
  assert.equal(form.value("shot-a"), draft);
  assert.equal(form.value("shot-b"), undefined);
  await form.respond(0, 409, { error: "Project is closed. Reopen it to edit the shot." });
  form.open("shot-a", "size"); form.open("shot-b");
  assert.equal(form.value("shot-a"), draft);
  assert.equal(form.value("shot-b"), undefined);
  form.escapeAndBlur("shot-a");
  form.open("shot-b");
  assert.equal(form.value("shot-b"), originalShots[1].description);
  assert.equal(form.requests.length, 1);
});

test("an invalid inline draft disables deletion until Escape restores delete and editing", () => {
  const form = mountList();
  for (const shot of originalShots) assert.equal(form.deleteDisabled(shot.id), false);

  form.open("shot-a");
  form.change("shot-a", "");
  form.enterAndBlur("shot-a");
  assert.equal(form.requests.length, 0, "a blank required field must not be written");
  assert.equal(form.value("shot-a"), "", "the invalid draft must remain mounted");
  assert.deepEqual(form.snapshot(), originalShots);
  assert.ok(form.errors().some((message) => /cannot be blank/i.test(message)));
  for (const shot of originalShots) {
    assert.equal(form.deleteDisabled(shot.id), true, "Delete must be disabled while an invalid inline draft is open");
  }

  form.escapeAndBlur("shot-a");
  assert.equal(form.value("shot-a"), undefined);
  assert.equal(form.errors().length, 0);
  assert.equal(form.requests.length, 0, "cancel must not submit the old input's blur");
  for (const shot of originalShots) assert.equal(form.deleteDisabled(shot.id), false);

  form.open("shot-b");
  assert.equal(form.value("shot-b"), originalShots[1].description, "another row must accept an inline edit after cancel");
  for (const shot of originalShots) {
    assert.equal(form.deleteDisabled(shot.id), true, "Delete must stay disabled whenever any inline editor is open");
  }
  form.escapeAndBlur("shot-b");
  for (const shot of originalShots) assert.equal(form.deleteDisabled(shot.id), false);
  assert.deepEqual(form.snapshot(), originalShots);
  assert.equal(form.requests.length, 0);
});

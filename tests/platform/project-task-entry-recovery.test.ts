import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { cloneElement, isValidElement, type DependencyList, type EffectCallback, type ReactElement, type ReactNode, type SetStateAction } from "react";
import ts from "typescript";
import type { TaskBoardDetail, TaskItem } from "../../lib/production-types";

const componentPath = "app/app/production/projects/[id]/tasks/ProjectTasksClient.tsx";
const sourceRoot = process.env.PE_TASK_ENTRY_TEST_SOURCE_ROOT ?? process.cwd();
const runtimeRequire = createRequire(import.meta.url);
const projectId = "entry-project";
const boardUrl = `/api/production/tasks/boards/${projectId}`;
const taskDraft = "Book the camera and lens test";
const checklistDraft = "Confirm crane clearance before rigging";
const notesDraft = "Producer notes belonging only to the first task";
type InputHost = { value: string; defaultValue: string };
type FormEvent = { preventDefault(): void; currentTarget: { querySelector(selector: string): InputHost } };
type ElementProps = {
  children?: ReactNode;
  value?: string;
  defaultValue?: string;
  role?: string;
  type?: string;
  disabled?: boolean;
  readOnly?: boolean;
  "aria-label"?: string;
  onClick?: () => unknown;
  onChange?: (event: { target: InputHost; currentTarget: InputHost }) => unknown;
  onBlur?: (event: { target: InputHost; currentTarget: InputHost }) => unknown;
  onKeyDown?: (event: { key: string; preventDefault(): void }) => unknown;
  onSubmit?: (event: FormEvent) => unknown;
};
type Element = ReactElement<ElementProps>;
type Component = (props: ElementProps) => ReactNode;
type HookFrame = { slots: unknown[]; index: number };
type Write = {
  url: string;
  method: string;
  body: Record<string, unknown>;
  contentType: string | null;
  resolve(response: Response): void;
  reject(error: Error): void;
};

function task(id: string, title: string): TaskItem {
  return {
    id, title, boardId: "entry-board", description: null, status: "To Do", position: 0,
    priority: "medium", department: null, category: null, assigneeId: null, assignee: null,
    dueDate: null, notes: null, isCritical: false, checklist: [],
    createdAt: "2026-09-03T00:00:00Z", updatedAt: "2026-09-03T00:00:00Z",
  };
}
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

function textHost(initial: string): InputHost {
  let value = initial;
  let defaultValue = initial;
  let dirty = false;
  return {
    get value() { return value; },
    set value(next: string) { value = next; dirty = true; },
    get defaultValue() { return defaultValue; },
    set defaultValue(next: string) { defaultValue = next; if (!dirty) value = next; },
  };
}

/** Run the live TSX and its callbacks. The input seam supports both controlled
 * inputs and the original checklist's imperative querySelector/value access.
 * Like a dirty native textarea, changing defaultValue leaves typed notes alone.
 * Assertions observe controls and requests, never hook slots or source text. */
async function mountBoard(notes = { first: null as string | null, second: null as string | null }) {
  const frames = new Map<string, HookFrame>();
  const hosts = new Map<string, InputHost>();
  const nodeHosts = new WeakMap<Element, InputHost>();
  const activeHosts = new Set<string>();
  const effects: Array<() => void> = [];
  const writes: Write[] = [];
  const reads: string[] = [];
  let current: HookFrame | undefined;
  let dirty = false;
  let tree: ReactNode;
  const board: TaskBoardDetail = {
    id: "entry-board", projectId, project: { id: projectId, title: "Entry fixture" },
    columns: ["To Do", "In Progress", "Done"], createdAt: "2026-09-03T00:00:00Z",
    tasks: [task("task-a", "First task"), task("task-b", "Second task")],
  };
  board.tasks[0].notes = notes.first;
  board.tasks[1].notes = notes.second;
  function slot() {
    assert.ok(current, "hooks must run in a component");
    return { frame: current, index: current.index++ };
  }
  function useState<T>(initial: T | (() => T)): [T, (value: SetStateAction<T>) => void] {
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
  const fetchSeam: typeof fetch = (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (method === "GET") {
      reads.push(url);
      assert.ok(url === boardUrl || url === "/api/app/users", `unexpected read: ${url}`);
      return Promise.resolve(Response.json(url === boardUrl ? board : []));
    }
    return new Promise<Response>((resolve, reject) => writes.push({
      url, method, contentType: new Headers(init?.headers).get("Content-Type"),
      body: typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {},
      resolve, reject,
    }));
  };
  const file = path.join(sourceRoot, componentPath);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports: { default?: (props: { project: { id: string; title: string } }) => ReactNode } = {};
  const scopedRequire = (id: string): unknown => {
    if (id === "react") return { ...runtimeRequire("react"), useState, useRef, useCallback, useEffect };
    if (id === "next/link") return { __esModule: true, default: "a" };
    if (id === "@/components/admin/ConfirmDialog") return { useConfirmDialog: () => ({ confirm: async () => false, ConfirmDialogEl: null }) };
    if (id === "@/components/admin/AdminPaper") return { AdminPaperPage: "main" };
    if (id === "@/components/app/LoadFailureNotice") return { LoadFailureNotice: () => null };
    // An open job: these tests drive the editing surface a closed job hides.
    if (id.endsWith("/ProjectClosedContext")) return { useProjectClosed: () => false };
    return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
  };
  new Function("require", "exports", "fetch", "console", outputText)(scopedRequire, exports, fetchSeam, { error() {} });
  assert.ok(exports.default);
  const component = exports.default;
  function renderComponent(fn: Component, props: ElementProps, key: string): ReactNode {
    const previous = current;
    const frame = frames.get(key) ?? { slots: [], index: 0 };
    frames.set(key, frame); frame.index = 0; current = frame;
    const result = fn(props);
    current = previous;
    return renderNode(result, key);
  }
  function renderNode(node: ReactNode, key: string): ReactNode {
    if (Array.isArray(node)) return node.map((child, index) => renderNode(child, `${key}/${isValidElement(child) ? child.key ?? index : index}`));
    if (!isValidElement<ElementProps>(node)) return node;
    if (typeof node.type === "function") return renderComponent(node.type as Component, node.props, key);
    const rendered = cloneElement(node, { children: renderNode(node.props.children, `${key}/children`) });
    if (node.type === "input" || node.type === "textarea") {
      const host = hosts.get(key) ?? textHost(node.props.defaultValue ?? "");
      host.defaultValue = node.props.defaultValue ?? "";
      if (node.props.value !== undefined) host.value = node.props.value;
      hosts.set(key, host); nodeHosts.set(rendered, host); activeHosts.add(key);
    }
    return rendered;
  }
  function render() {
    let passes = 0;
    do {
      dirty = false; activeHosts.clear();
      tree = renderComponent(() => component({ project: { id: projectId, title: "Entry fixture" } }), {}, "root");
      for (const key of hosts.keys()) if (!activeHosts.has(key)) hosts.delete(key);
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 10, "the render must settle");
    } while (dirty);
  }
  function find(predicate: (node: Element) => boolean): Element {
    const node = elements(tree).find(predicate);
    assert.ok(node, "the requested visible control must exist");
    return node;
  }
  const input = (label: string) => elements(tree).find((node) => (node.type === "input" || node.type === "textarea") && node.props["aria-label"] === label);
  function host(node: Element): InputHost { const value = nodeHosts.get(node); assert.ok(value); return value; }
  function change(label: string, value: string) {
    const node = input(label); assert.ok(node);
    const target = host(node); target.value = value;
    node.props.onChange?.({ target, currentTarget: target }); render();
  }
  function blurNotes(repeat = false) {
    const node = input("Add notes..."); assert.ok(node?.props.onBlur);
    const target = host(node);
    node.props.onBlur({ target, currentTarget: target });
    if (repeat) node.props.onBlur({ target, currentTarget: target });
    render();
  }
  async function flush() { await new Promise<void>((resolve) => setImmediate(resolve)); render(); }
  render(); await flush();
  return {
    writes, reads,
    visibleText: () => textContent(tree),
    errors: () => elements(tree).filter((node) => node.props.role === "alert").map(textContent),
    taskValue: () => { const node = input("Task title..."); return node ? host(node).value : undefined; },
    checklistValue: () => { const node = input("Add checklist item..."); return node ? host(node).value : undefined; },
    notesValue: () => { const node = input("Add notes..."); return node ? host(node).value : undefined; },
    selectedTitle: () => textContent(find((node) => node.type === "h2")),
    newTask() { find((node) => node.type === "button" && textContent(node).includes("+ New Task")).props.onClick!(); render(); },
    typeTask(value = taskDraft) { change("Task title...", value); },
    typeChecklist(value = checklistDraft) { change("Add checklist item...", value); },
    typeNotes(value = notesDraft) { change("Add notes...", value); },
    selectFirstTask() {
      find((node) => node.type === "div" && !!node.props.onClick && textContent(node).includes("First task")).props.onClick!(); render();
    },
    selectSecondTask() {
      find((node) => node.type === "div" && !!node.props.onClick && textContent(node).includes("Second task")).props.onClick!(); render();
    },
    submitTask(repeat = false) {
      const node = input("Task title..."); assert.ok(node?.props.onKeyDown);
      const button = find((entry) => entry.type === "button" && textContent(entry) === "Add");
      // A rapid burst shares the same pre-render closures. A state-only guard
      // cannot reliably protect this boundary.
      node.props.onKeyDown({ key: "Enter", preventDefault() {} });
      if (repeat) { node.props.onKeyDown({ key: "Enter", preventDefault() {} }); button.props.onClick!(); }
      render();
    },
    blurNotes,
    retryNotes() {
      const retry = elements(tree).find((node) => node.type === "button" && /retry/i.test(textContent(node)) && !node.props.disabled);
      if (retry) { assert.ok(retry.props.onClick); retry.props.onClick(); render(); }
      else blurNotes();
    },
    submitChecklist(repeat = false) {
      const form = find((node) => node.type === "form" && elements(node).some((child) => child.props["aria-label"] === "Add checklist item..."));
      const node = input("Add checklist item..."); assert.ok(node);
      const event: FormEvent = { preventDefault() {}, currentTarget: { querySelector: () => host(node) } };
      assert.ok(form.props.onSubmit); form.props.onSubmit(event);
      if (repeat) form.props.onSubmit(event);
      render();
    },
    async refuse(index: number, failure: "409" | "network") {
      assert.ok(writes[index]);
      if (failure === "409") writes[index].resolve(Response.json({ error: "This task change was refused." }, { status: 409 }));
      else writes[index].reject(new TypeError("Synthetic network failure"));
      await flush();
    },
    async acceptTask(index: number) {
      const saved = task("created-task", String(writes[index].body.title)); board.tasks.push(saved);
      writes[index].resolve(Response.json(saved, { status: 201 })); await flush();
    },
    async acceptChecklist(index: number) {
      const saved = { id: "created-checklist", text: String(writes[index].body.text), completed: false, position: 0 };
      board.tasks[1].checklist.push(saved);
      writes[index].resolve(Response.json(saved, { status: 201 })); await flush();
    },
    async acceptNotes(index: number) {
      const position = board.tasks.findIndex((item) => writes[index].url === `${boardUrl}/tasks/${item.id}`);
      assert.ok(position >= 0, "the notes write must belong to a fixture task");
      const saved = { ...board.tasks[position], notes: String(writes[index].body.notes) || null };
      board.tasks[position] = saved;
      writes[index].resolve(Response.json(saved)); await flush();
    },
  };
}

function assertWrite(write: Write, suffix: string, body: Record<string, string>) {
  assert.equal(write.url, `${boardUrl}/tasks${suffix}`);
  assert.equal(write.method, "POST");
  assert.equal(write.contentType, "application/json");
  assert.deepEqual(write.body, body);
}

test("new task stays open while pending and resets only after its accepted create", async () => {
  const ui = await mountBoard(); ui.newTask(); ui.typeTask(); ui.submitTask();
  assert.equal(ui.writes.length, 1); assertWrite(ui.writes[0], "", { title: taskDraft });
  assert.equal(ui.taskValue(), taskDraft); assert.deepEqual(ui.errors(), []);
  assert.ok(!ui.visibleText().includes(taskDraft), "the task must not appear as saved before acceptance");
  await ui.acceptTask(0);
  assert.ok(ui.taskValue() === undefined || ui.taskValue() === "", "accepted creation closes or clears its form");
  assert.ok(ui.visibleText().includes(taskDraft)); assert.equal(ui.writes.length, 1);
});

test("repeated Enter plus Add sends one task create before the response", async () => {
  const ui = await mountBoard(); ui.newTask(); ui.typeTask(); ui.submitTask(true);
  assert.equal(ui.writes.length, 1, "one intent must create one task");
  assert.equal(ui.taskValue(), taskDraft);
  await ui.acceptTask(0); assert.equal(ui.writes.length, 1);
});

for (const failure of ["409", "network"] as const) {
  test(`new task ${failure} preserves the title and permits the same draft to retry`, async () => {
    const ui = await mountBoard(); ui.newTask(); ui.typeTask(); ui.submitTask();
    await ui.refuse(0, failure);
    assert.equal(ui.taskValue(), taskDraft); assert.ok(ui.errors().some(Boolean));
    if (failure === "409") assert.ok(ui.errors().includes("This task change was refused."));
    assert.ok(!ui.visibleText().includes(taskDraft));
    assert.equal(ui.reads.filter((url) => url === boardUrl).length, 1, "a refused write must not refetch as if saved");
    ui.submitTask(); assert.equal(ui.writes.length, 2);
    assertWrite(ui.writes[1], "", { title: taskDraft });
    await ui.acceptTask(1);
    assert.ok(ui.taskValue() === undefined || ui.taskValue() === "");
    assert.deepEqual(ui.errors(), []); assert.ok(ui.visibleText().includes(taskDraft));
  });
}

test("checklist text stays visible until its selected task accepts the new item", async () => {
  const ui = await mountBoard(); ui.selectSecondTask(); ui.typeChecklist(); ui.submitChecklist();
  assert.equal(ui.writes.length, 1);
  assertWrite(ui.writes[0], "/task-b/checklist", { text: checklistDraft });
  assert.equal(ui.checklistValue(), checklistDraft, "pending must retain the only draft");
  assert.ok(!ui.visibleText().includes(checklistDraft));
  await ui.acceptChecklist(0);
  assert.equal(ui.checklistValue(), ""); assert.ok(ui.visibleText().includes(checklistDraft));
});

test("repeated checklist submission sends one item create before the response", async () => {
  const ui = await mountBoard(); ui.selectSecondTask(); ui.typeChecklist(); ui.submitChecklist(true);
  assert.equal(ui.writes.length, 1, "one checklist intent must create one item");
  assertWrite(ui.writes[0], "/task-b/checklist", { text: checklistDraft });
  await ui.acceptChecklist(0); assert.equal(ui.checklistValue(), "");
});

for (const failure of ["409", "network"] as const) {
  test(`checklist ${failure} preserves text and retry clears only after success`, async () => {
    const ui = await mountBoard(); ui.selectSecondTask(); ui.typeChecklist(); ui.submitChecklist();
    await ui.refuse(0, failure);
    assert.equal(ui.checklistValue(), checklistDraft, "failed submission must keep its text available for retry");
    assert.ok(ui.errors().some(Boolean));
    if (failure === "409") assert.ok(ui.errors().includes("This task change was refused."));
    assert.ok(!ui.visibleText().includes(checklistDraft));
    assert.equal(ui.reads.filter((url) => url === boardUrl).length, 1);
    ui.submitChecklist(); assert.equal(ui.writes.length, 2);
    assertWrite(ui.writes[1], "/task-b/checklist", { text: checklistDraft });
    assert.equal(ui.checklistValue(), checklistDraft);
    await ui.acceptChecklist(1);
    assert.equal(ui.checklistValue(), ""); assert.deepEqual(ui.errors(), []);
    assert.ok(ui.visibleText().includes(checklistDraft));
  });
}

function assertNotesWrite(write: Write, taskId: string, notes: string) {
  assert.equal(write.url, `${boardUrl}/tasks/${taskId}`);
  assert.equal(write.method, "PATCH");
  assert.equal(write.contentType, "application/json");
  assert.deepEqual(write.body, { notes });
}

test("notes blur writes task A while selecting B displays only B's notes", async () => {
  const ui = await mountBoard({ first: "Saved first notes", second: "Saved second notes" });
  ui.selectFirstTask(); ui.typeNotes(); ui.blurNotes();
  assert.equal(ui.writes.length, 1); assertNotesWrite(ui.writes[0], "task-a", notesDraft);
  ui.selectSecondTask();
  assert.equal(ui.selectedTitle(), "Second task");
  assert.equal(ui.notesValue(), "Saved second notes", "A's dirty textarea must not carry over to B");
  assert.equal(ui.writes.length, 1, "selection alone must not save A's notes to B");
});

test("a late successful A notes save preserves the current B selection", async () => {
  const ui = await mountBoard({ first: "Saved first notes", second: "Saved second notes" });
  ui.selectFirstTask(); ui.typeNotes(); ui.blurNotes(); ui.selectSecondTask();
  await ui.acceptNotes(0);
  assert.equal(ui.selectedTitle(), "Second task", "a completed A request must not reopen A");
  assert.equal(ui.notesValue(), "Saved second notes");
  ui.selectFirstTask(); assert.equal(ui.notesValue(), notesDraft);
  assert.equal(ui.writes.length, 1);
});

for (const failure of ["409", "network"] as const) {
  test(`a late ${failure} on A notes preserves B's selection and notes`, async () => {
    const ui = await mountBoard({ first: "Saved first notes", second: "Saved second notes" });
    ui.selectFirstTask(); ui.typeNotes(); ui.blurNotes(); ui.selectSecondTask();
    await ui.refuse(0, failure);
    assert.equal(ui.selectedTitle(), "Second task");
    assert.equal(ui.notesValue(), "Saved second notes");
    assert.equal(ui.writes.length, 1); assertNotesWrite(ui.writes[0], "task-a", notesDraft);
  });

  test(`a failed ${failure} notes draft survives leaving A and can retry on return`, async () => {
    const ui = await mountBoard({ first: "Saved first notes", second: "Saved second notes" });
    ui.selectFirstTask(); ui.typeNotes(); ui.blurNotes();
    await ui.refuse(0, failure);
    assert.ok(ui.errors().some(Boolean));
    ui.selectSecondTask(); ui.selectFirstTask();
    assert.equal(ui.notesValue(), notesDraft, "the failed draft belongs to A after remounting its editor");
    ui.retryNotes(); assert.equal(ui.writes.length, 2);
    assertNotesWrite(ui.writes[1], "task-a", notesDraft);
    await ui.acceptNotes(1);
    assert.equal(ui.selectedTitle(), "First task"); assert.equal(ui.notesValue(), notesDraft);
    assert.deepEqual(ui.errors(), []);
  });
}

test("duplicate pending notes blurs emit one PATCH and retain the draft", async () => {
  const ui = await mountBoard(); ui.selectFirstTask(); ui.typeNotes(); ui.blurNotes(true);
  assert.equal(ui.writes.length, 1); assertNotesWrite(ui.writes[0], "task-a", notesDraft);
  assert.equal(ui.notesValue(), notesDraft);
  await ui.acceptNotes(0); assert.equal(ui.notesValue(), notesDraft);
});

test("blurring unchanged saved notes makes no write", async () => {
  const ui = await mountBoard({ first: "Saved first notes", second: "Saved second notes" });
  ui.selectFirstTask(); ui.blurNotes();
  assert.equal(ui.writes.length, 0); assert.equal(ui.notesValue(), "Saved first notes");
});

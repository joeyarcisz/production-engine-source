import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import {
  cloneElement, isValidElement, type DependencyList, type EffectCallback,
  type ReactElement, type ReactNode, type SetStateAction,
} from "react";
import ts from "typescript";

// EB1: the live tab and shared selector execute together. Only scheduling,
// HTTP, dialog focus, notifications and unrelated provider controls are seams.
// No browser, server, API handler, database, environment file or provider runs.
// These checks prove component behavior, not a real RSC merge or server retry
// idempotency. A lost response remains ambiguous even after a saved-list read.
const ROOT = path.resolve(import.meta.dirname, "../..");
const TAB = "app/app/production/projects/[id]/tabs/EquipmentTab.tsx";
const SELECTOR = "components/admin/production/EquipmentSelector.tsx";
const NOTICE = "components/app/LoadFailureNotice.tsx";
const EMPTY = "components/app/EmptyState.tsx";
const runtimeRequire = createRequire(import.meta.url);
const projectA = "equipment-batch-project-a", projectB = "equipment-batch-project-b";
const api = (id = projectA) => "/api/production/projects/" + id + "/equipment";
const json = (value: unknown, status = 200) => Response.json(value, { status });
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
type Choice = { id: string; name: string; category: string; dailyRate: number; quantity: number };
const choices: Choice[] = [
  { id: "inventory-a", name: "QA Camera A", category: "Camera", dailyRate: 125.25, quantity: 2 },
  { id: "inventory-b", name: "QA Light B", category: "Lighting", dailyRate: 50.5, quantity: 3 },
  { id: "inventory-c", name: "QA Stand C", category: "Grip", dailyRate: 15.75, quantity: 4 },
  { id: "inventory-d", name: "QA Cable D", category: "Cable", dailyRate: 0, quantity: 5 },
];
const [A, B, C, D] = choices;
const payload = (item: Choice) => ({
  itemName: item.name, category: item.category, dailyRate: item.dailyRate, quantity: item.quantity, notes: null,
});
function accepted(item = A, extra: Record<string, unknown> = {}) {
  return {
    id: "saved:" + item.id, projectId: projectA, tenantId: "fixture-tenant", gearItemId: null,
    name: item.name, ...payload(item), dailyRateCents: Math.round(item.dailyRate * 100), ...extra,
  };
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
type Props = {
  children?: ReactNode; id?: string; role?: string; type?: string; className?: string;
  value?: string | number; disabled?: boolean; readOnly?: boolean;
  onClick?: () => unknown; onChange?: (event: { target: { value: string } }) => unknown;
  onSelectMultiple?: (items: Choice[]) => unknown;
  [key: string]: unknown;
};
type Element = ReactElement<Props>;
type Component = (props: Props) => ReactNode;
type Frame = { slots: unknown[]; index: number; active: boolean };
type RequestRecord = {
  url: string; method: string; body: Record<string, unknown>; settled: boolean;
  resolve(response: Response): void; reject(error: Error): void;
};
const compiled = new Map([TAB, SELECTOR, NOTICE, EMPTY].map((file) => [file, ts.transpileModule(read(file), {
  fileName: path.join(ROOT, file),
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText]));
const sameDeps = (a?: DependencyList, b?: DependencyList) =>
  !!a && !!b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  // An add-sheet row carries its button in the `action` prop, not children.
  return isValidElement<Props>(node)
    ? [node, ...elements(node.props.children), ...elements((node.props as { action?: ReactNode }).action)]
    : [];
}
function words(node: ReactNode, omitTable = false): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map((child) => words(child, omitTable)).join(" ").replace(/\s+/g, " ").trim();
  if (!isValidElement<Props>(node)) return "";
  if (omitTable && node.type === "table" && elements(node).some((child) => child.type === "th" && words(child) === "Daily Rate")) return "";
  return words(node.props.children, omitTable);
}
const CONTINUE = /continue|add (?:the )?(?:remaining|unattempted|not.attempted)/i;
const REVIEW = /(?:review|refresh|reload|check|load).*(?:saved|equipment|list)|(?:saved|equipment|list).*(?:review|refresh|reload|check)/i;
const DISMISS = /dismiss|clear (?:the )?(?:remaining|selection)|discard (?:the )?(?:remaining|selection)/i;

function mountEquipment(options: { equipment?: unknown[]; onUpdate?: () => unknown; confirm?: boolean } = {}) {
  const frames = new Map<string, Frame>(), modules = new Map<string, Record<string, unknown>>();
  const effects: Array<() => void> = [], requests: RequestRecord[] = [], callbackErrors: unknown[] = [];
  const unexpected: string[] = [], toasts: string[] = [], notifications: string[] = [];
  let frame: Frame | undefined, active = new Set<string>(), dirty = false, mounted = true, nextId = 0;
  let currentProject = projectA, equipment = options.equipment ?? [], inventory = choices;
  let tree: ReactNode, lastSelectorCallback: ((items: Choice[]) => unknown) | undefined;
  let notify = () => { notifications.push(projectA); return options.onUpdate?.(); };
  function slot() {
    assert.ok(frame, "hooks run only inside a real component frame");
    return { target: frame, index: frame.index++ };
  }
  function useState<T>(initial: T | (() => T)): [T, (value: SetStateAction<T>) => void] {
    const { target, index } = slot();
    if (!(index in target.slots)) target.slots[index] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [target.slots[index] as T, (next) => {
      if (!mounted || !target.active) return;
      const value = typeof next === "function" ? (next as (prior: T) => T)(target.slots[index] as T) : next;
      if (!Object.is(value, target.slots[index])) dirty = true;
      target.slots[index] = value;
    }];
  }
  function useRef<T>(initial: T) {
    const { target, index } = slot();
    if (!(index in target.slots)) target.slots[index] = { current: initial };
    return target.slots[index] as { current: T };
  }
  function memoSlot<T>(factory: () => T, deps?: DependencyList): T {
    const { target, index } = slot(), prior = target.slots[index] as { deps?: DependencyList; value: T } | undefined;
    if (!prior || !sameDeps(prior.deps, deps)) target.slots[index] = { deps, value: factory() };
    return (target.slots[index] as { value: T }).value;
  }
  function useEffect(work: EffectCallback, deps?: DependencyList) {
    const { target, index } = slot(), prior = target.slots[index] as { deps?: DependencyList; cleanup?: () => void } | undefined;
    if (prior && sameDeps(prior.deps, deps)) return;
    effects.push(() => {
      if (!mounted || !target.active) return;
      prior?.cleanup?.();
      const cleanup = work();
      target.slots[index] = { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined };
    });
  }
  const fetchSeam: typeof fetch = (input, init) => new Promise<Response>((resolve, reject) => {
    const url = String(input), method = init?.method ?? "GET";
    // The suggestion row reads its own endpoint on mount. That is an aid, not
    // the roster, so it is answered empty here and kept out of the roster log.
    if (method === "GET" && url.endsWith("/equipment/suggestions")) {
      resolve(new Response(JSON.stringify({ items: [] }), { status: 200, headers: { "Content-Type": "application/json" } }));
      return;
    }
    const allowed = [projectA, projectB].some((id) =>
      (url === api(id) && ["GET", "POST"].includes(method))
      || (url.startsWith(api(id) + "/") && ["PATCH", "DELETE"].includes(method)));
    if (!allowed) unexpected.push(method + " " + url);
    if (init?.credentials !== "include") unexpected.push("missing session credentials");
    if (["POST", "PATCH"].includes(method) && new Headers(init?.headers).get("Content-Type") !== "application/json") unexpected.push("missing JSON content type");
    const request: RequestRecord = {
      url, method, body: typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {},
      settled: false,
      resolve(response) { assert.ok(!request.settled); request.settled = true; resolve(response); },
      reject(error) { assert.ok(!request.settled); request.settled = true; reject(error); },
    };
    requests.push(request);
  });
  function evaluate(file: string) {
    const prior = modules.get(file); if (prior) return prior;
    const code = compiled.get(file); assert.ok(code, "only named live UI modules execute");
    const exports: Record<string, unknown> = {}; modules.set(file, exports);
    new Function("require", "exports", "fetch", code)(scopedRequire, exports, fetchSeam);
    return exports;
  }
  function scopedRequire(id: string): unknown {
    if (id === "react") return {
      ...runtimeRequire("react"), useState, useRef, useEffect, useMemo: memoSlot,
      useCallback: <T,>(callback: T, deps: DependencyList) => memoSlot(() => callback, deps),
      useId: () => memoSlot(() => "equipment-fixture-" + ++nextId, []),
    };
    if (id === "sonner") return { toast: { error: (message: string) => toasts.push(message), success() {} } };
    if (id === "@/components/admin/production/EquipmentSelector") return evaluate(SELECTOR);
    if (id === "@/components/app/LoadFailureNotice") return evaluate(NOTICE);
    if (id === "@/components/app/EmptyState") return evaluate(EMPTY);
    if (id === "@/lib/search/use-jev-search") return { useJevSearch: literalSearch };
    if (id === "@/lib/use-dialog-a11y") return { useDialogA11y() {} };
    if (id === "@/components/admin/ConfirmDialog") return { useConfirmDialog: () => ({ confirm: async () => options.confirm ?? true, ConfirmDialogEl: null }) };
    if (id === "@/components/equipment/GearBotPanel" || id === "@/components/admin/production/EquipmentDistributionModal") return { __esModule: true, default: "unrelated-provider-control" };
    if (id === "@/components/admin/ai/AssistRow") return { __esModule: true, default: () => null };
    if (id === "@/components/admin/DialogShell") return { __esModule: true, default: "add-sheet" };
    if (id === "@/components/admin/AddSheetParts") return { SourceRow: "add-sheet-row", sheetActionClasses: "", sheetPrimaryClasses: "" };
    if (id === "next/link") return { __esModule: true, default: "a" };
    if (id === "next/navigation") throw new Error("the reusable tab must retain its parent callback boundary");
    if (id.startsWith("@/")) assert.ok(["@/lib/safe-error", "@/lib/failure-honesty", "@/lib/money-input", "@/lib/money"].includes(id), "unexpected application dependency: " + id);
    return runtimeRequire(id.startsWith("@/") ? path.join(ROOT, id.slice(2)) : id);
  }
  const component = evaluate(TAB).default as Component;
  function retire(target: Frame) {
    target.active = false;
    for (const value of target.slots) {
      const cleanup = (value as { cleanup?: unknown } | null)?.cleanup;
      if (typeof cleanup === "function") cleanup();
    }
  }
  function renderComponent(fn: Component, props: Props, key: string): ReactNode {
    const frameKey = key + ":" + fn.name; active.add(frameKey);
    const target = frames.get(frameKey) ?? { slots: [], index: 0, active: true };
    frames.set(frameKey, target); target.index = 0; target.active = true;
    const previous = frame; frame = target;
    let result: ReactNode; try { result = fn(props); } finally { frame = previous; }
    return renderNode(result, frameKey);
  }
  function renderNode(node: ReactNode, key: string): ReactNode {
    if (Array.isArray(node)) return node.map((child, index) => renderNode(child, key + "/" + (isValidElement(child) ? child.key ?? index : index)));
    if (!isValidElement<Props>(node)) {
      assert.ok(node == null || typeof node !== "object", "untrusted response cannot become an invalid React child");
      return node;
    }
    if (typeof node.type === "function") {
      let props = node.props;
      if (node.type === evaluate(SELECTOR).default && props.onSelectMultiple) {
        lastSelectorCallback = props.onSelectMultiple;
        const actual = props.onSelectMultiple;
        props = { ...props, onSelectMultiple: (items) => {
          const pending = actual(items);
          void Promise.resolve(pending).catch((error: unknown) => callbackErrors.push(error));
          return pending;
        } };
      }
      return renderComponent(node.type as Component, props, key);
    }
    return cloneElement(node, { children: renderNode(node.props.children, key + "/children") });
  }
  function render() {
    if (!mounted) return;
    let passes = 0;
    do {
      dirty = false; active = new Set();
      tree = renderComponent(component, { projectId: currentProject, equipment, inventory, inventoryCategories: [...new Set(inventory.map((item) => item.category))], onUpdate: notify }, "root");
      for (const [key, target] of frames) if (!active.has(key)) { retire(target); frames.delete(key); }
      for (const effect of effects.splice(0)) effect();
      assert.ok(++passes < 20, "the actual component and effects settle");
    } while (dirty);
  }
  async function flush() {
    for (let pass = 0; pass < 2; pass++) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      assert.doesNotThrow(render, "malformed responses must not crash the real EquipmentTab");
    }
    assert.deepEqual(callbackErrors, [], "no discarded callback rejection");
    assert.deepEqual(unexpected, [], "no provider, send, unrelated route or missing session contract");
  }
  function invoke(work: (() => unknown) | undefined) {
    assert.ok(work, "expected a rendered callback");
    try { void Promise.resolve(work()).catch((error: unknown) => callbackErrors.push(error)); }
    catch (error) { callbackErrors.push(error); }
    render();
  }
  const nodes = () => elements(tree);
  const button = (label: RegExp, within: ReactNode = tree) => elements(within).find((node) => node.type === "button" && label.test(words(node)));
  const clickNode = (node: Element | undefined) => {
    assert.ok(node, "expected a rendered action");
    assert.ok(!node.props.disabled && !node.props["aria-disabled"], "the action is available");
    invoke(node.props.onClick);
  };
  // The tab's sheet opens from the project header's + Add, through a hidden hook.
  const door = () => elements(tree).find((node) => node.type === "button" && (node.props as Record<string, unknown>)["data-project-add-door"] === true);
  const click = (label: RegExp, within: ReactNode = tree) => clickNode(label.source === "^\\+ Add gear$" ? door() : button(label, within));
  const change = (node: Element | undefined, value: string) => {
    assert.ok(node?.props.onChange, "expected an editable rendered field");
    assert.ok(!node.props.disabled && !node.props.readOnly);
    invoke(() => node.props.onChange?.({ target: { value } }));
  };
  const dialog = () => nodes().find((node) => node.props.role === "dialog");
  const inventoryRow = (name: string) => elements(dialog()).find((node) => node.props.role === "button" && words(node).includes(name));
  const table = () => nodes().find((node) => node.type === "table" && elements(node).some((child) => child.type === "th" && words(child) === "Daily Rate"));
  const rows = () => elements(table()).filter((node) => node.type === "tr" && node.key != null);
  const row = (id: string) => rows().find((node) => node.key === id);
  const calls = (method: string, url?: string) => requests.filter((request) => request.method === method && (url === undefined || request.url === url));
  const pending = (method = "POST") => {
    const request = requests.find((candidate) => !candidate.settled && candidate.method === method);
    assert.ok(request, "expected pending " + method); return request;
  };
  function begin(selection = [A, B, C]) {
    click(/^Browse Inventory$/); assert.ok(dialog(), "the real selector opens");
    for (const item of selection) {
      clickNode(inventoryRow(item.name));
      change(elements(inventoryRow(item.name)).find((node) => node.type === "input" && node.props.type === "number"), String(item.quantity));
    }
    const retired = lastSelectorCallback; assert.ok(retired);
    click(/^Add Selected/);
    assert.ok(!dialog(), "the unchanged selector closes itself after selection");
    return retired;
  }
  render();
  return {
    requests, notifications, toasts, flush, render, nodes, button, click, clickNode, change, invoke, dialog, inventoryRow, rows, row, calls, pending, begin,
    words: () => words(tree), outside: () => words(tree, true),
    field: (id: string) => nodes().find((node) => node.props.id === id),
    async reply(response: Response, method = "POST") { pending(method).resolve(response); await flush(); },
    async fail(method = "POST") { pending(method).reject(new Error("PRIVATE_FIXTURE_TRANSPORT_DETAIL")); await flush(); },
    refresh(next: unknown[], nextInventory?: Choice[]) { equipment = next; if (nextInventory) inventory = nextInventory; render(); },
    switchProject(next = projectB, nextEquipment: unknown[] = []) {
      currentProject = next; equipment = nextEquipment;
      notify = () => { notifications.push(next); return options.onUpdate?.(); };
      render();
    },
    unmount() { if (!mounted) return; mounted = false; for (const target of frames.values()) retire(target); frames.clear(); tree = null; },
  };
}
type Harness = ReturnType<typeof mountEquipment>;
const savedId = (item: Choice) => "saved:" + item.id;
function assertRows(h: Harness, items: Choice[]) {
  assert.deepEqual(h.rows().map((row) => row.key).sort(), items.map(savedId).sort(), "only exact confirmed rows are displayed");
}
function assertNamedRecovery(h: Harness, unconfirmed = B, untouched = C) {
  const outside = h.outside();
  assert.ok(outside.includes(A.name), "confirmed item's name remains in the batch outcome, outside its table row");
  assert.ok(outside.includes(unconfirmed.name), "name the item whose result is not confirmed");
  assert.ok(outside.includes(untouched.name), "retain the never-attempted item's name");
  assert.match(outside, /accepted|added|saved/i);
  assert.match(outside, /not confirmed|unconfirmed|could not confirm|refused/i);
  assert.match(outside, /not attempted|not yet attempted|not sent|remaining/i);
  assert.ok(h.button(CONTINUE), "offer an action for never-attempted items");
  assert.ok(h.button(REVIEW), "offer an explicit saved-list read");
  assert.ok(h.button(DISMISS), "offer a local-only dismissal");
  assert.doesNotMatch(outside, /PRIVATE_FIXTURE_TRANSPORT_DETAIL/);
}
async function interrupted(h: Harness, selection = [A, B, C]) {
  const retired = h.begin(selection);
  await h.reply(json(accepted(A), 201));
  await h.fail();
  return retired;
}
function assertCompact(h: Harness) {
  assert.equal(h.nodes().filter((node) => node.props.className?.split(/\s+/).includes("dashboard-card")).length, 1, "no new recovery dashboard card");
  assert.equal(h.nodes().filter((node) => node.type === "nav" || node.type === "a").length, 0, "no new navigation or destination");
  assert.doesNotMatch(h.outside(), /in phase \d|coming soon|future feature|once implemented|idempotency|schema migration/i, "recovery copy explains the actual operation");
}

test("EB boundaries: selector, routes, custom handlers and provider controls stay unchanged", () => {
  const immutable = new Map([
    // Refreshed when Rentals was removed, the empty state began saying
    // "gear list", and the shared JEV search hook was added;
    // the batch behavior tests below still execute the actual shared selector.
    [SELECTOR, "296674151d53642995ab870686055c66bead1c0f767bfcf62a171c3e72e04401"],
    ["app/api/production/projects/[id]/equipment/route.ts", "08253607daec8f0ec75f595e7f0753c4744a04234d1e3b73231e51b3daac8160"],
    ["app/api/production/projects/[id]/equipment/[equipmentId]/route.ts", "3b41043ff2e337a895d0a3d845dcf438127d4b89f7bddd93f3bb4840da333c70"],
  ]);
  for (const [file, sha] of immutable) assert.equal(digest(read(file)), sha, file + " is outside EB2");
  const protectedNodes = new Map([
    ["loadProjectCrew", "519b6234d43e786bcfe20be873be3190748d4d5ba06e8b43d86a9f305d8eb753"],
    ["handleAdd", "71d797c43bbf0060c2c8cf1203f0968040a48a1df607cba652e63dcd34f1b8fd"],
    ["startEdit", "3b09439f828157a4a25d59f231945c383a17cb3e5dc1cf027eebc4a59c598c44"],
    ["cancelEdit", "4faccf3270f86ef35b41bec0a04fa9574f2c5cbb8b3a75ab30587997b1dd78a5"],
    ["handleSaveEdit", "cfa3573d9491cef7bd743acbec53c1e63bd19d238df7cc81c3d44fe0e84fb713"],
    ["handleGearBotMutated", "484257c6eeebb9dadf9cac671bd474560bc68d0e1e4af5a06a62c7fae7b88714"],
    ["handleRemove", "5c8d98662ad011dc36dfbc1cef6001e6fe9d87b9ec5f227e2001fdd24dce6d1c"],
    ["GearBotPanel", "2c3904510921ce16742a7c667a1e14f41a4756e46da81f37a75f48a32425c6bd"],
    ["Download PDF", "35deb97ea1a62ff0df38c0660c4e26b8617e3bf9680f742c4da6bc002192c01b"],
    ["Send to Crew", "d4ac4e5a1d2afdcac4529af511af08992663ef9665ca53d51c3d1d58c9256898"],
    ["EquipmentDistributionModal", "9bbf41d2ae968fca70f3c5ff500015cf539cd2f2178c999fc93a4dbda4bd0f6b"],
  ]);
  const root = ts.createSourceFile(TAB, read(TAB), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = new Map<string, string>();
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && protectedNodes.has(node.name.text)) found.set(node.name.text, digest(node.getText(root)));
    if (ts.isJsxSelfClosingElement(node) && protectedNodes.has(node.tagName.getText(root))) found.set(node.tagName.getText(root), digest(node.getText(root)));
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(root) === "button") {
      for (const child of node.children) if (ts.isJsxText(child) && protectedNodes.has(child.text.trim())) found.set(child.text.trim(), digest(node.getText(root)));
    }
    ts.forEachChild(node, visit);
  }
  visit(root);
  assert.deepEqual(found, protectedNodes, "the packet does not authorize adjacent handler or provider rewrites");
});

test("idle equipment keeps working entry points and no recovery dashboard or automatic read", () => {
  const h = mountEquipment();
  try {
    h.click(/^\+ Add gear$/);
    for (const label of [/^Browse Inventory$/, /^Custom item$/, /^Download PDF$/, /^Send to Crew$/]) assert.ok(h.button(label));
    assert.match(h.words(), /No equipment assigned yet/);
    assert.ok(!h.button(CONTINUE) && !h.button(REVIEW) && !h.button(DISMISS));
    assert.deepEqual(h.requests, []); assertCompact(h);
  } finally { h.unmount(); }
});

test("real selector all-success keeps exact quantities and dollar payloads and refreshes once", async () => {
  const h = mountEquipment({ onUpdate: () => new Promise(() => {}) });
  try {
    h.begin([A, B, C, D]);
    for (const item of choices) {
      assert.deepEqual(h.pending().body, payload(item));
      await h.reply(json(accepted(item), 201));
    }
    assertRows(h, choices); assert.deepEqual(h.notifications, [projectA]);
    assert.equal(h.calls("GET").length, 0);
    assert.equal(h.calls("POST").length, 4);
    assert.ok(!h.button(CONTINUE) && !h.button(REVIEW) && !h.button(DISMISS));
    assertCompact(h);
  } finally { h.unmount(); }
});

test("healthy HTTP partial success still attempts C and retains A/C with one refresh", async () => {
  const h = mountEquipment();
  try {
    h.begin(); await h.reply(json(accepted(A), 201));
    await h.reply(json({ error: "Fixture item refused" }, 503));
    assert.deepEqual(h.pending().body, payload(C));
    await h.reply(json(accepted(C), 201));
    assertRows(h, [A, C]); assert.deepEqual(h.notifications, [projectA]);
    assert.match(h.words() + h.toasts.join(" "), /not confirmed|unconfirmed|refused|could not add/i);
    assert.equal(h.calls("POST").length, 3);
  } finally { h.unmount(); }
});

test("a non-ok HTTP response with unreadable JSON still continues the original selection", async () => {
  const h = mountEquipment();
  try {
    h.begin(); await h.reply(json(accepted(A), 201));
    await h.reply(new Response("{", { status: 503 }));
    assert.deepEqual(h.pending().body, payload(C));
    await h.reply(json(accepted(C), 201));
    assertRows(h, [A, C]); assert.deepEqual(h.notifications, [projectA]);
  } finally { h.unmount(); }
});

for (const nullable of [false, true]) test("accepted result uses returned fields, including " + (nullable ? "nullable rate/category/notes" : "server-shaped values"), async () => {
  const h = mountEquipment();
  try {
    h.begin([A]);
    await h.reply(json(accepted(A, {
      itemName: "Saved Camera Title", name: "Saved Camera Title", quantity: 7,
      category: nullable ? null : "Stored category", notes: nullable ? null : "Stored note",
      dailyRate: nullable ? null : 123.47, dailyRateCents: nullable ? null : 12347,
    }), 201));
    assertRows(h, [A]);
    assert.match(words(h.row(savedId(A))), /Saved Camera Title/);
    assert.doesNotMatch(words(h.row(savedId(A))), /QA Camera A/);
    if (!nullable) assert.match(words(h.row(savedId(A))), /Stored category.*\$123\.47.*7.*Stored note/);
    assert.deepEqual(h.notifications, [projectA]);
  } finally { h.unmount(); }
});

test("all-refused batch names each outcome without inventing rows or refreshing", async () => {
  const h = mountEquipment();
  try {
    h.begin();
    for (let index = 0; index < 3; index++) await h.reply(json({ error: "Fixture item refused" }, 403));
    assertRows(h, []); assert.deepEqual(h.notifications, []);
    for (const item of [A, B, C]) assert.ok(h.outside().includes(item.name), "name the refused item");
    assert.ok(h.button(REVIEW) && h.button(DISMISS)); assert.ok(!h.button(CONTINUE));
    assertCompact(h);
  } finally { h.unmount(); }
});

test("first-item connection loss retains B/C for Continue and never automatically retries A", async () => {
  const h = mountEquipment();
  try {
    h.begin(); await h.fail();
    assertRows(h, []); assert.deepEqual(h.notifications, []);
    assert.equal(h.calls("POST").length, 1);
    for (const item of [A, B, C]) assert.ok(h.outside().includes(item.name), "name each retained outcome");
    assert.match(h.outside(), /not confirmed|unconfirmed|could not confirm/i);
    h.click(CONTINUE);
    for (const item of [B, C]) {
      assert.deepEqual(h.pending().body, payload(item));
      await h.reply(json(accepted(item), 201));
    }
    assertRows(h, [B, C]); assert.deepEqual(h.notifications, [projectA]);
    assert.deepEqual(h.calls("POST").map((request) => request.body.itemName), [A.name, B.name, C.name]);
    assert.ok(h.button(REVIEW) && h.button(DISMISS)); assert.ok(!h.button(CONTINUE));
  } finally { h.unmount(); }
});

const interruptedResponses: Array<[string, () => Response | Error]> = [
  ["network", () => new Error("PRIVATE_FIXTURE_TRANSPORT_DETAIL")],
  ["invalid JSON", () => new Response("{", { status: 201 })],
  ["null body", () => json(null, 201)],
  ["array body", () => json([], 201)],
  ["empty object", () => json({}, 201)],
  ["missing id", () => json(accepted(B, { id: undefined }), 201)],
  ["empty id", () => json(accepted(B, { id: "" }), 201)],
  ["missing project", () => json(accepted(B, { projectId: undefined }), 201)],
  ["wrong project", () => json(accepted(B, { projectId: projectB }), 201)],
  ["missing display name", () => json(accepted(B, { itemName: undefined }), 201)],
  ["object display name", () => json(accepted(B, { itemName: {} }), 201)],
  ["invalid quantity", () => json(accepted(B, { quantity: "3" }), 201)],
  ["invalid daily rate", () => json(accepted(B, { dailyRate: {} }), 201)],
  ["invalid category", () => json(accepted(B, { category: {} }), 201)],
  ["invalid notes", () => json(accepted(B, { notes: {} }), 201)],
];
for (const [label, response] of interruptedResponses) test("accepted A survives B " + label + "; C stays unattempted", async () => {
  const h = mountEquipment({ onUpdate: () => new Promise(() => {}) });
  try {
    h.begin(); await h.reply(json(accepted(A), 201));
    const value = response();
    if (value instanceof Error) { h.pending().reject(value); await h.flush(); } else await h.reply(value);
    assert.equal(h.calls("POST").length, 2, "a thrown or malformed response stops before C");
    assertRows(h, [A]); assert.deepEqual(h.notifications, [projectA]);
    assert.doesNotMatch(h.words(), /No equipment assigned yet/);
    assertNamedRecovery(h); assertCompact(h);
    assert.equal(h.calls("GET").length, 0, "saved-list review is explicit");
  } finally { h.unmount(); }
});

test("same-project stale props retain confirmed rows, named recovery and newer existing rows", async () => {
  const existing = accepted(D, { notes: "Original cable notes" });
  const h = mountEquipment({ equipment: [existing] });
  try {
    await interrupted(h);
    h.refresh([{ ...existing, notes: "Newer server cable notes" }]);
    assertRows(h, [A, D]); assert.match(words(h.row(savedId(D))), /Newer server cable notes/);
    assertNamedRecovery(h);
    h.refresh([]);
    assert.ok(h.row(savedId(A)), "a stale empty parent cannot erase the confirmed addition");
    assertNamedRecovery(h); assert.equal(h.calls("POST").length, 2);
  } finally { h.unmount(); }
});

test("even all-success rows survive stale parent props and later accept a fresh server version", async () => {
  const h = mountEquipment();
  try {
    h.begin([A]); await h.reply(json(accepted(A), 201));
    h.refresh([]); assertRows(h, [A]);
    h.refresh([accepted(A, { notes: "Fresh parent equipment note" })]);
    assertRows(h, [A]); assert.match(words(h.row(savedId(A))), /Fresh parent equipment note/);
    assert.deepEqual(h.notifications, [projectA]); assert.equal(h.calls("POST").length, 1);
  } finally { h.unmount(); }
});

test("Continue sends only unattempted C with its original selection despite newer inventory props", async () => {
  const h = mountEquipment();
  try {
    await interrupted(h);
    h.refresh([], choices.map((item) => ({ ...item, dailyRate: 999, category: "Changed inventory" })));
    h.click(CONTINUE);
    assert.deepEqual(h.pending().body, payload(C));
    await h.reply(json(accepted(C), 201));
    assertRows(h, [A, C]);
    assert.deepEqual(h.calls("POST").map((request) => request.body.itemName), [A.name, B.name, C.name]);
    assert.deepEqual(h.notifications, [projectA, projectA]);
    assert.ok(!h.button(CONTINUE)); assert.ok(h.button(REVIEW));
    assert.ok(h.outside().includes(B.name)); assert.match(h.outside(), /not confirmed|unconfirmed|could not confirm/i);
  } finally { h.unmount(); }
});

test("an original batch is single-flight and visibly pending even through a retired selector callback", async () => {
  const h = mountEquipment();
  try {
    const retired = h.begin();
    h.invoke(() => retired([A, B, C])); h.invoke(() => retired([A, B, C]));
    assert.equal(h.calls("POST").length, 1);
    assert.match(h.outside(), /adding|pending|working|saving/i);
    assert.ok(!h.button(/^Browse Inventory$/) || h.button(/^Browse Inventory$/)?.props.disabled);
    assertCompact(h);
  } finally { h.unmount(); }
});

for (const phase of ["interrupted", "completed", "dismissed"] as const) test("retired selector cannot replay a " + phase + " batch", async () => {
  const h = mountEquipment();
  try {
    let retired: (items: Choice[]) => unknown;
    if (phase === "completed") {
      retired = h.begin([A]); await h.reply(json(accepted(A), 201));
    } else {
      retired = await interrupted(h);
      if (phase === "dismissed") h.click(DISMISS);
    }
    const before = h.calls("POST").length;
    h.invoke(() => retired([A, B, C])); await h.flush();
    assert.equal(h.calls("POST").length, before, "retired selection is not a fresh user intent");
  } finally { h.unmount(); }
});

test("Continue is single-flight; its retired button cannot repost C after success", async () => {
  const h = mountEquipment();
  try {
    await interrupted(h);
    const action = h.button(CONTINUE); assert.ok(action?.props.onClick);
    h.clickNode(action); h.invoke(action.props.onClick); h.invoke(action.props.onClick);
    assert.equal(h.calls("POST").length, 3);
    assert.match(h.outside(), /adding|continuing|pending|working|saving/i);
    await h.reply(json(accepted(C), 201));
    h.invoke(action.props.onClick); await h.flush();
    assert.equal(h.calls("POST").length, 3); assertRows(h, [A, C]);
  } finally { h.unmount(); }
});

test("a pending Continue cannot overlap the retired saved-list review action", async () => {
  const h = mountEquipment();
  try {
    await interrupted(h);
    const review = h.button(REVIEW); assert.ok(review?.props.onClick);
    h.click(CONTINUE); h.invoke(review.props.onClick);
    assert.equal(h.calls("POST").length, 3); assert.equal(h.calls("GET").length, 0);
    await h.reply(json(accepted(C), 201)); assertRows(h, [A, C]);
  } finally { h.unmount(); }
});

const reviewFailures: Array<[string, () => Response | Error]> = [
  ["HTTP refusal", () => json({ error: "Saved equipment could not be loaded." }, 403)],
  ["network", () => new Error("PRIVATE_FIXTURE_TRANSPORT_DETAIL")],
  ["invalid JSON", () => new Response("{", { status: 200 })],
  ["object body", () => json({ equipment: [accepted(A)] })],
  ["null body", () => json(null)],
  ["wrong-project row", () => json([accepted(A), accepted(D, { projectId: projectB })])],
  ["missing project", () => json([accepted(A, { projectId: undefined })])],
  ["malformed row", () => json([accepted(A), {}])],
];
for (const [label, response] of reviewFailures) test("explicit saved-list review " + label + " preserves recovery and exposes safe inline retry", async () => {
  const h = mountEquipment();
  try {
    await interrupted(h); h.click(REVIEW);
    assert.equal(h.pending("GET").url, api()); assert.deepEqual(h.pending("GET").body, {});
    const value = response();
    if (value instanceof Error) { h.pending("GET").reject(value); await h.flush(); } else await h.reply(value, "GET");
    assertRows(h, [A]); assertNamedRecovery(h);
    assert.match(h.outside(), /could not.*(?:load|review|refresh)|unable.*(?:load|review|refresh)|not loaded|review.*failed/i);
    assert.doesNotMatch(h.words() + h.toasts.join(" "), /PRIVATE_FIXTURE_TRANSPORT_DETAIL/);
    assert.equal(h.calls("POST").length, 2); assert.deepEqual(h.notifications, [projectA]);
    h.click(REVIEW); assert.equal(h.calls("GET").length, 2);
  } finally { h.unmount(); }
});

for (const found of [false, true]) test("healthy review with ambiguous B " + (found ? "same-name match" : "absent") + " is not an idempotency receipt", async () => {
  const h = mountEquipment();
  try {
    await interrupted(h); h.click(REVIEW);
    const rows = [accepted(A), ...(found ? [accepted(B, { id: "previous-same-name-b" })] : [])];
    await h.reply(json(rows), "GET");
    assert.equal(h.calls("POST").length, 2);
    if (found) assert.ok(h.row("previous-same-name-b"), "the actual saved-list row is shown");
    assertNamedRecovery(h);
    assert.match(h.outside(), /review|check/i);
    assert.match(h.outside(), /before.*add|add.*again|does not confirm|cannot confirm|could not confirm/i);
    h.click(CONTINUE); assert.deepEqual(h.pending().body, payload(C));
    await h.reply(json(accepted(C), 201));
    assert.equal(h.calls("POST").filter((request) => request.body.itemName === B.name).length, 1);
    assert.ok(h.outside().includes(B.name)); assert.ok(h.button(REVIEW));
  } finally { h.unmount(); }
});

test("GET review is single-flight, visibly pending and cannot overlap Continue or Browse", async () => {
  const h = mountEquipment();
  try {
    await interrupted(h);
    const review = h.button(REVIEW), resume = h.button(CONTINUE); assert.ok(review?.props.onClick && resume?.props.onClick);
    h.clickNode(review); h.invoke(review.props.onClick); h.invoke(resume.props.onClick);
    assert.equal(h.calls("GET").length, 1); assert.equal(h.calls("POST").length, 2);
    assert.match(h.outside(), /loading|reviewing|refreshing|checking|pending/i);
    assert.ok(!h.button(/^Browse Inventory$/) || h.button(/^Browse Inventory$/)?.props.disabled);
    await h.reply(json([accepted(A)]), "GET");
    assertNamedRecovery(h);
  } finally { h.unmount(); }
});

test("dismissing only the local selection keeps saved A and restores ordinary inventory browsing", async () => {
  const h = mountEquipment();
  try {
    await interrupted(h); h.click(DISMISS);
    assertRows(h, [A]); assert.equal(h.calls("DELETE").length, 0); assert.equal(h.calls("POST").length, 2);
    assert.ok(!h.button(CONTINUE) && !h.button(REVIEW) && !h.button(DISMISS));
    h.click(/^Browse Inventory$/);
    assert.equal(h.inventoryRow(A.name)?.props["aria-disabled"], true, "already saved A remains excluded");
    assert.ok(!h.inventoryRow(B.name)?.props["aria-disabled"], "a new explicit selection remains a separate user action");
    assert.equal(h.calls("POST").length, 2);
  } finally { h.unmount(); }
});

for (const phase of ["batch", "continue", "review"] as const) {
  for (const target of ["project", "unmount"] as const) {
    for (const result of ["success", "failure"] as const) test("late " + phase + " " + result + " cannot affect " + target + " or send obsolete items", async () => {
      const h = mountEquipment();
      try {
        if (phase === "batch") h.begin([A, B, C, D]);
        else {
          await interrupted(h, [A, B, C, D]);
          h.click(phase === "continue" ? CONTINUE : REVIEW);
        }
        const method = phase === "review" ? "GET" : "POST", request = h.pending(method);
        const beforeRequests = h.requests.length, beforeNotifies = h.notifications.length, beforeToasts = h.toasts.length;
        if (target === "project") h.switchProject(projectB, [accepted(D, { projectId: projectB })]); else h.unmount();
        if (result === "failure") request.reject(new Error("PRIVATE_FIXTURE_TRANSPORT_DETAIL"));
        else request.resolve(phase === "review" ? json([accepted(A), accepted(B)]) : json(accepted(phase === "continue" ? C : A), 201));
        await h.flush();
        assert.equal(h.requests.length, beforeRequests, "do not continue old-project writes");
        assert.equal(h.notifications.length, beforeNotifies);
        assert.equal(h.toasts.length, beforeToasts);
        if (target === "project") {
          assertRows(h, [D]); assert.ok(!h.button(CONTINUE) && !h.button(REVIEW) && !h.button(DISMISS));
          assert.doesNotMatch(h.outside(), /QA Camera A|QA Light B|QA Stand C/);
        }
      } finally { h.unmount(); }
    });
  }
}

test("a late old-project failure cannot clear a new project's pending batch", async () => {
  const h = mountEquipment();
  try {
    h.begin([A, B]); const old = h.pending();
    h.switchProject(projectB); h.begin([C, D]);
    const current = h.pending(); assert.equal(current, old, "old request is still unresolved");
    const newer = h.calls("POST", api(projectB))[0]; assert.ok(newer);
    old.reject(new Error("PRIVATE_FIXTURE_TRANSPORT_DETAIL")); await h.flush();
    assert.equal(h.toasts.length, 0); assert.match(h.outside(), /adding|pending|working|saving/i);
    assert.ok(!h.button(/^Browse Inventory$/) || h.button(/^Browse Inventory$/)?.props.disabled);
    newer.resolve(json(accepted(C, { projectId: projectB }), 201)); await h.flush();
    const next = h.pending(); assert.equal(next.url, api(projectB)); assert.deepEqual(next.body, payload(D));
    next.resolve(json(accepted(D, { projectId: projectB }), 201)); await h.flush();
    assertRows(h, [C, D]); assert.deepEqual(h.notifications, [projectB]);
  } finally { h.unmount(); }
});

test("healthy custom add retains cents and fields, then a fresh parent acknowledges its row", async () => {
  const h = mountEquipment();
  try {
    h.click(/^\+ Add gear$/); h.click(/^Custom item$/);
    for (const [id, value] of [["item-name", "Custom Fixture"], ["category", "Specialty"], ["daily-rate", "23.45"], ["quantity", "2"], ["notes", "Keep these notes"]]) h.change(h.field("equipment-tab-" + id), value);
    h.click(/^Add Equipment$/);
    assert.deepEqual(h.pending().body, { itemName: "Custom Fixture", category: "Specialty", dailyRate: 23.45, quantity: 2, notes: "Keep these notes" });
    const saved = accepted(A, { id: "custom-saved", name: "Custom Fixture", itemName: "Custom Fixture", dailyRate: 23.45, dailyRateCents: 2345, notes: "Keep these notes" });
    await h.reply(json(saved, 201)); h.refresh([saved]);
    assert.ok(h.row("custom-saved")); assert.deepEqual(h.notifications, [projectA]);
    assert.ok(!h.field("equipment-tab-item-name"));
  } finally { h.unmount(); }
});

test("healthy edit and remove remain exact-row operations after an accepted batch", async () => {
  const h = mountEquipment();
  try {
    h.begin([A]); await h.reply(json(accepted(A), 201)); h.refresh([accepted(A)]);
    h.click(/^Edit$/, h.row(savedId(A)));
    const fields = elements(h.row(savedId(A))).filter((node) => node.type === "input");
    h.change(fields[0], "Edited Camera"); h.change(fields[2], "101.25"); h.change(fields[3], "3");
    h.click(/^Save$/, h.row(savedId(A)));
    assert.equal(h.pending("PATCH").url, api() + "/" + savedId(A));
    assert.equal(h.pending("PATCH").body.dailyRate, 101.25);
    const edited = accepted(A, { name: "Edited Camera", itemName: "Edited Camera", dailyRate: 101.25, dailyRateCents: 10125, quantity: 3 });
    await h.reply(json(edited), "PATCH"); h.refresh([edited]);
    assert.match(words(h.row(savedId(A))), /Edited Camera/);
    h.click(/^Remove$/, h.row(savedId(A))); await h.flush();
    assert.equal(h.pending("DELETE").url, api() + "/" + savedId(A));
    await h.reply(json({ success: true }), "DELETE"); h.refresh([]);
    assertRows(h, []); assert.deepEqual(h.notifications, [projectA, projectA, projectA]);
  } finally { h.unmount(); }
});

test("refused custom add keeps its editable draft and uses its existing error", async () => {
  const h = mountEquipment();
  try {
    h.click(/^\+ Add gear$/); h.click(/^Custom item$/); h.change(h.field("equipment-tab-item-name"), "Keep this custom draft");
    h.click(/^Add Equipment$/); await h.reply(json({ error: "Fixture custom item refused" }, 403));
    assert.equal(h.field("equipment-tab-item-name")?.props.value, "Keep this custom draft");
    assert.match(h.toasts.join(" "), /Fixture custom item refused/);
    assertRows(h, []); assert.deepEqual(h.notifications, []);
  } finally { h.unmount(); }
});

test("refused edit and remove keep their existing row, draft and error behavior", async () => {
  const h = mountEquipment({ equipment: [accepted(A)] });
  try {
    h.click(/^Edit$/, h.row(savedId(A)));
    h.change(elements(h.row(savedId(A))).find((node) => node.type === "input"), "Unsubmitted camera name");
    h.click(/^Save$/, h.row(savedId(A))); await h.reply(json({ error: "Fixture edit refused" }, 403), "PATCH");
    assert.equal(elements(h.row(savedId(A))).find((node) => node.type === "input")?.props.value, "Unsubmitted camera name");
    h.click(/^Cancel$/, h.row(savedId(A))); h.click(/^Remove$/, h.row(savedId(A))); await h.flush();
    await h.reply(json({ error: "Fixture removal refused" }, 403), "DELETE");
    assertRows(h, [A]); assert.match(h.toasts.join(" "), /Fixture edit refused/); assert.match(h.toasts.join(" "), /Fixture removal refused/);
    assert.deepEqual(h.notifications, []);
  } finally { h.unmount(); }
});

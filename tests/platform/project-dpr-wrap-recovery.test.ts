import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { isValidElement, type ReactElement, type ReactNode, type SetStateAction } from "react";
import ts from "typescript";

const componentPath = "components/admin/shoot/DPRWrapButton.tsx";
const sourceRoot = process.env.PE_DPR_WRAP_TEST_SOURCE_ROOT ?? process.cwd();
const file = path.join(sourceRoot, componentPath);
const runtimeRequire = createRequire(import.meta.url);
const compiled = ts.transpileModule(readFileSync(file, "utf8"), {
  fileName: file,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;
const endpoint = "/api/shoot/dprs/fictional-wrap-recovery/wrap";
const confirmation = "Wrap this DPR? The DPR becomes a historical record and cannot be edited after wrap.";
const refusal = "Project is closed. Reopen it to wrap this daily production report.";
const privateDetail = "fixture transport internals must not render";
const failureWords = /could not|couldn't|unable|cannot|try again|retry|failed|check.*status/i;
type Props = { children?: ReactNode; disabled?: boolean; "aria-label"?: string; onClick?: () => unknown };
type Element = ReactElement<Props>;
type Write = { url: string; method: string; body: BodyInit | null | undefined; resolve(response: Response): void; reject(error: Error): void };

function nodes(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  return isValidElement<Props>(node) ? [node, ...nodes(node.props.children)] : [];
}
function textContent(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(textContent).join(" ");
  if (isValidElement<Props>(node)) return textContent(node.props.children);
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}

/**
 * Execute the complete real component and safe-error helper. Only React hook
 * scheduling, window.confirm, fetch settlement and router observation are
 * seams. No API, database, browser, provider or production report is touched.
 */
async function mount(options: { alreadyWrapped?: boolean; confirms?: boolean[] } = {}) {
  const slots: unknown[] = [];
  const writes: Write[] = [];
  const confirmations: string[] = [];
  const callbackErrors: unknown[] = [];
  const unexpected: string[] = [];
  const answers = [...(options.confirms ?? [])];
  let index = 0;
  let tree: ReactNode;
  let alreadyWrapped = options.alreadyWrapped ?? false;
  let refreshes = 0;
  function useState<T>(initial: T | (() => T)): [T, (value: SetStateAction<T>) => void] {
    const slot = index++;
    if (!(slot in slots)) slots[slot] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [slots[slot] as T, (value) => { slots[slot] = typeof value === "function" ? (value as (previous: T) => T)(slots[slot] as T) : value; }];
  }
  function useRef<T>(initial: T): { current: T } {
    const slot = index++;
    if (!(slot in slots)) slots[slot] = { current: initial };
    return slots[slot] as { current: T };
  }
  const fetchSeam: typeof fetch = (input, init) => new Promise<Response>((resolve, reject) => {
    writes.push({ url: String(input), method: init?.method ?? "GET", body: init?.body, resolve, reject });
  });
  const router = {
    refresh: () => { refreshes++; },
    push: () => unexpected.push("router.push"),
    replace: () => unexpected.push("router.replace"),
  };
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", "fetch", "window", compiled)((id: string): unknown => {
    if (id === "react") return { ...runtimeRequire("react"), useState, useRef };
    if (id === "next/navigation") return { useRouter: () => router };
    return runtimeRequire(id.startsWith("@/") ? path.resolve(process.cwd(), id.slice(2)) : id);
  }, exports, fetchSeam, { confirm: (message: string) => { confirmations.push(message); return answers.shift() ?? true; } });
  const component = exports.default as (props: { dprId: string; alreadyWrapped: boolean }) => ReactNode;
  assert.equal(typeof component, "function");
  function render() { index = 0; tree = component({ dprId: "fictional-wrap-recovery", alreadyWrapped }); }
  function button(pattern: RegExp) {
    return nodes(tree).find((node) => node.type === "button" && pattern.test(node.props["aria-label"] ?? textContent(node).trim()));
  }
  const wrapButton = () => button(/^(?:Wrap DPR|Wrapping|DPR wrapped)/i);
  function invoke(callback: () => unknown) {
    try { void Promise.resolve(callback()).catch((error: unknown) => callbackErrors.push(error)); }
    catch (error) { callbackErrors.push(error); }
  }
  async function flush() {
    for (let turn = 0; turn < 2; turn++) { await new Promise<void>((resolve) => setImmediate(resolve)); render(); }
    assert.deepEqual(unexpected, [], "status checks must use the existing route refresh only");
    for (const write of writes) {
      assert.equal(write.url, endpoint); assert.equal(write.method, "POST");
      assert.ok(write.body === undefined || write.body === null, "preserve the existing body-free wrap request");
    }
  }
  render(); await flush();
  return {
    writes, confirmations, flush,
    text: () => textContent(tree), refreshes: () => refreshes,
    disabled: () => { const action = wrapButton(); assert.ok(action); return action.props.disabled === true; },
    clickWrap(timesBeforeRender = 1, force = false) {
      const action = wrapButton(); assert.ok(action);
      if (action.props.disabled && !force) return false;
      assert.ok(action.props.onClick, "an unwrapped report must retain its Wrap action");
      for (let i = 0; i < timesBeforeRender; i++) invoke(action.props.onClick);
      render(); return true;
    },
    checkStatus() {
      const action = button(/^Check report status$/i);
      assert.ok(action?.props.onClick, "an uncertain wrap needs its refresh-only Check report status action");
      assert.notEqual(action.props.disabled, true); invoke(action.props.onClick); render();
    },
    setWrapped(value: boolean) { alreadyWrapped = value; render(); },
    assertHandled() { assert.deepEqual(callbackErrors, [], "the real wrap callback must handle request failures"); },
    async respond(n: number, response: Response | "network") {
      const write = writes[n]; assert.ok(write, "the explicit action must issue its wrap request");
      if (response === "network") write.reject(new TypeError(privateDetail)); else write.resolve(response);
      await flush();
    },
  };
}

test("accepted wrap preserves the exact confirmation, POST and one accepted refresh", async () => {
  const ui = await mount(); assert.equal(ui.disabled(), false); ui.clickWrap(); await ui.flush();
  assert.deepEqual(ui.confirmations, [confirmation]); assert.equal(ui.writes.length, 1);
  assert.equal(ui.disabled(), true); assert.match(ui.text(), /Wrapping/); assert.equal(ui.refreshes(), 0);
  await ui.respond(0, Response.json({ status: "wrapped" }));
  assert.equal(ui.refreshes(), 1); assert.equal(ui.writes.length, 1); assert.equal(ui.disabled(), false);
  assert.doesNotMatch(ui.text(), failureWords); ui.assertHandled();
  ui.setWrapped(true); assert.equal(ui.disabled(), true); assert.match(ui.text(), /DPR wrapped/);
});

test("cancel and already-wrapped controls never write or refresh", async () => {
  const cancelled = await mount({ confirms: [false, true] }); cancelled.clickWrap(); await cancelled.flush();
  assert.deepEqual(cancelled.confirmations, [confirmation]); assert.equal(cancelled.writes.length, 0);
  assert.equal(cancelled.refreshes(), 0); assert.equal(cancelled.disabled(), false);
  cancelled.clickWrap(); await cancelled.flush(); assert.deepEqual(cancelled.confirmations, [confirmation, confirmation]);
  await cancelled.respond(0, Response.json({ status: "wrapped" })); cancelled.assertHandled();
  const wrapped = await mount({ alreadyWrapped: true });
  assert.equal(wrapped.disabled(), true); assert.equal(wrapped.clickWrap(), false); await wrapped.flush();
  assert.equal(wrapped.writes.length, 0); assert.equal(wrapped.refreshes(), 0); assert.deepEqual(wrapped.confirmations, []); wrapped.assertHandled();
});

test("immediate repeated callbacks while pending cannot confirm or POST twice", async () => {
  const ui = await mount(); ui.clickWrap(2); await ui.flush();
  assert.deepEqual(ui.confirmations, [confirmation], "pending protection must run before a second confirmation");
  assert.equal(ui.writes.length, 1, "state rendering alone cannot guard two callbacks from one render");
  assert.equal(ui.disabled(), true); assert.equal(ui.refreshes(), 0);
  await ui.respond(0, Response.json({ status: "wrapped" })); assert.equal(ui.refreshes(), 1); ui.assertHandled();
});

test("an authored HTTP refusal releases pending, preserves its message and permits a confirmed manual retry", async () => {
  const ui = await mount(); ui.clickWrap(); await ui.respond(0, Response.json({ error: refusal }, { status: 409 }));
  assert.match(ui.text(), /Project is closed\. Reopen it to wrap this daily production report\./);
  assert.equal(ui.disabled(), false); assert.equal(ui.refreshes(), 0); assert.equal(ui.writes.length, 1); ui.assertHandled();
  await ui.flush(); assert.equal(ui.writes.length, 1, "a refusal must never auto-retry");
  ui.clickWrap(); await ui.flush(); assert.deepEqual(ui.confirmations, [confirmation, confirmation]);
  assert.equal(ui.writes.length, 2); assert.equal(ui.disabled(), true);
  await ui.respond(1, Response.json({ status: "wrapped" }));
  assert.equal(ui.refreshes(), 1); assert.equal(ui.disabled(), false); assert.doesNotMatch(ui.text(), /Project is closed/); ui.assertHandled();
});

test("malformed and blank HTTP errors use visible safe recovery copy", async () => {
  for (const response of [
    Response.json({ error: { debug: privateDetail } }, { status: 500 }),
    Response.json({ error: "   " }, { status: 500 }),
    new Response("not valid JSON", { status: 500 }),
  ]) {
    const ui = await mount(); ui.clickWrap(); await ui.respond(0, response);
    assert.match(ui.text(), failureWords, "invalid API error fields must fall back to readable recovery copy");
    assert.doesNotMatch(ui.text(), new RegExp(privateDetail)); assert.equal(ui.disabled(), false);
    assert.equal(ui.writes.length, 1); assert.equal(ui.refreshes(), 0); ui.assertHandled();
  }
});

test("a rejected wrap shows uncertainty, checks report status without writing and permits only explicit retry", async () => {
  const ui = await mount(); ui.clickWrap(); await ui.respond(0, "network");
  ui.assertHandled(); assert.equal(ui.disabled(), false); assert.match(ui.text(), failureWords);
  assert.doesNotMatch(ui.text(), new RegExp(privateDetail));
  assert.doesNotMatch(ui.text(), /(?:was|is) not wrapped|did not wrap|nothing (?:was )?(?:saved|changed)/i, "a lost response cannot claim the server did not wrap");
  assert.match(ui.text(), /could not confirm|couldn't confirm|may have|may be|check.*status|not sure/i, "explain that the wrap outcome is not confirmed");
  assert.equal(ui.writes.length, 1); assert.equal(ui.refreshes(), 0);
  ui.checkStatus(); await ui.flush();
  assert.equal(ui.refreshes(), 1); assert.equal(ui.writes.length, 1); assert.deepEqual(ui.confirmations, [confirmation]);
  ui.clickWrap(); await ui.flush();
  assert.equal(ui.writes.length, 2); assert.deepEqual(ui.confirmations, [confirmation, confirmation]);
  await ui.respond(1, Response.json({ status: "wrapped" }));
  assert.equal(ui.refreshes(), 2); assert.doesNotMatch(ui.text(), failureWords); ui.assertHandled();
  ui.setWrapped(true); assert.equal(ui.disabled(), true); assert.equal(ui.clickWrap(), false);
  await ui.flush(); assert.equal(ui.writes.length, 2); assert.equal(ui.refreshes(), 2);
});

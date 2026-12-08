import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { isValidElement, type ReactElement, type ReactNode, type SetStateAction } from "react";
import ts from "typescript";

const file = path.resolve("components/admin/production/ScheduleBlockForm.tsx");
const runtimeRequire = createRequire(import.meta.url);
const sectionHref = "/app/production/projects/fixture/callsheets/sheet#call-sheet-section-06";
type Props = { children?: ReactNode; href?: string; id?: string; value?: string; role?: string; onChange?: (e: { target: { value: string } }) => void; onSubmit?: (e: { preventDefault(): void }) => Promise<void> };
type Element = ReactElement<Props>;
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<Props>(node) ? [node, ...elements(node.props.children)] : [];
}
function text(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(text).join("");
  if (isValidElement<Props>(node)) return text(node.props.children);
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}

/** Execute the form's real save handler; only hooks, fetch and navigation are seams. */
function mount(backHref = sectionHref, edit = false) {
  const slots: unknown[] = []; let index = 0; let tree: ReactNode;
  const assigned: string[] = []; const pushed: string[] = []; let refreshed = 0;
  const requests: { method: string; body: Record<string, unknown> }[] = [];
  let answer: (res: Response) => void = () => { throw new Error("no pending request"); };
  const exports: { default?: (props: Record<string, unknown>) => ReactNode } = {};
  function FrameworkLink() { return null; }
  const source = ts.transpileModule(readFileSync(file, "utf8"), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const scopedRequire = (id: string) => {
    if (id === "react") return { useState<T>(initial: T) {
      const position = index++; if (!(position in slots)) slots[position] = initial;
      return [slots[position], (next: SetStateAction<T>) => { slots[position] = typeof next === "function" ? (next as (v: T) => T)(slots[position] as T) : next; }];
    } };
    if (id === "next/link") return { __esModule: true, default: FrameworkLink };
    if (id === "next/navigation") return { useRouter: () => ({ push: (href: string) => pushed.push(href), refresh: () => { refreshed++; } }) };
    return runtimeRequire(id.startsWith("@/") ? path.resolve(id.slice(2)) : id);
  };
  new Function("require", "exports", "fetch", "window", source)(scopedRequire, exports,
    (_input: unknown, init: RequestInit) => {
      requests.push({ method: init.method!, body: JSON.parse(String(init.body)) });
      return new Promise<Response>((resolve) => { answer = resolve; });
    }, { location: { href: "https://example.invalid/app/production/projects/fixture/callsheets/sheet#call-sheet-section-08", assign: (href: string) => assigned.push(href) } });
  assert.ok(exports.default);
  const props = { projectId: "fixture", scheduleId: "schedule", backHref, ...(edit ? { block: { id: "block", title: "Old title", blockType: "SHOT", track: "PRODUCTION", startTime: "08:00", endTime: "08:30" } } : {}) };
  function render() { index = 0; tree = exports.default!(props); }
  render();
  return {
    assigned, pushed, requests, refreshed: () => refreshed,
    cancel: () => elements(tree).find((node) => text(node) === "Cancel")!,
    changeTitle(value: string) { const input = elements(tree).find((node) => node.props.id === "schedule-block-form-title")!; input.props.onChange!({ target: { value } }); render(); },
    title: () => elements(tree).find((node) => node.props.id === "schedule-block-form-title")!.props.value,
    alert: () => elements(tree).filter((node) => node.props.role === "alert").map(text).join(" "),
    submit() { const form = elements(tree).find((node) => node.type === "form")!; const pending = form.props.onSubmit!({ preventDefault() {} }); render(); return pending.then(render); },
    respond(status: number) { answer(Response.json(status < 400 ? {} : { error: "This project is closed." }, { status })); },
  };
}

for (const edit of [false, true]) test(`${edit ? "editing" : "adding"} a block returns to exactly one schedule fragment only after save`, async () => {
  const form = mount(sectionHref, edit); form.changeTitle("Product demonstration");
  const pending = form.submit();
  assert.deepEqual(form.assigned, []); assert.deepEqual(form.pushed, []);
  form.respond(200); await pending;
  assert.equal(form.requests[0].method, edit ? "PATCH" : "POST");
  assert.equal(form.requests[0].body.title, "Product demonstration");
  assert.deepEqual(form.assigned, [sectionHref]);
  assert.deepEqual(form.pushed, []); assert.equal(form.refreshed(), 0);
  assert.equal(form.cancel().type, "a", "section return cancel must bypass the cached router too");
  assert.equal(form.cancel().props.href, sectionHref);
});

test("refused save keeps the draft and never navigates", async () => {
  const form = mount(); form.changeTitle("Keep this title"); const pending = form.submit(); form.respond(409); await pending;
  assert.equal(form.title(), "Keep this title"); assert.match(form.alert(), /project is closed/);
  assert.deepEqual(form.assigned, []); assert.deepEqual(form.pushed, []); assert.equal(form.refreshed(), 0);
});

test("non-call-sheet returns retain their existing navigation", async () => {
  const href = "/app/production/projects/fixture?tab=schedule";
  const form = mount(href); const pending = form.submit(); form.respond(200); await pending;
  assert.deepEqual(form.assigned, []); assert.deepEqual(form.pushed, [href]); assert.equal(form.refreshed(), 1);
  assert.notEqual(form.cancel().type, "a"); assert.equal(form.cancel().props.href, href);
});

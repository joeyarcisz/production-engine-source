import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { saveProjectScope, type ProjectScopeFields } from "../../lib/project-scope-fields";
import ProjectScopeEditor from "../../components/admin/production/ProjectScopeEditor";

const blank: ProjectScopeFields = { description: null, deliverableNotes: null, notes: null };
const router = { bfcacheId: "scope-test", back() {}, forward() {}, refresh() {}, hmrRefresh() {}, push() {}, replace() {}, async prefetch() {} };
function render(fields = blank, writable = true) {
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router },
    createElement(ProjectScopeEditor, { projectId: "example", initialFields: fields, writable, hasScheduleDays: false })));
}

test("empty scope offers only three labeled brief fields", () => {
  const html = render();
  assert.equal((html.match(/<textarea/g) ?? []).length, 3);
  assert.match(html, /Project description/);
  assert.match(html, /Deliverables/);
  assert.match(html, /Scope notes/);
  assert.match(html, /Save brief/);
  assert.doesNotMatch(html, /Calendar Color|Agency|Budget Low|Run through Bids/);
});

test("saved scope is readable, escaped, and linked to planning without opening settings", () => {
  const html = render({ description: "A <product> launch", deliverableNotes: "One film", notes: "Client supplies product" });
  assert.match(html, /A &lt;product&gt; launch/);
  assert.match(html, /One film/);
  assert.match(html, /Client supplies product/);
  assert.match(html, /Edit brief/);
  assert.match(html, /\/schedule\/new/);
  assert.doesNotMatch(html, /<textarea|Brief locked/);
});

test("read-only and notes-only scope remain readable without mutation controls", () => {
  const html = render({ ...blank, notes: "Already agreed" }, false);
  assert.match(html, /Already agreed/);
  assert.doesNotMatch(html, /<textarea|Edit brief|Save brief|\/schedule\/new/);
  assert.match(render(blank, false), /No brief recorded yet/);
});

test("scope save sends only the three fields and accepts the server values", async (t) => {
  let request: RequestInit | undefined;
  t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(url, "/api/production/projects/example");
    request = init;
    return Response.json({ ...blank, description: "Saved description", title: "Preserved title" });
  });
  const result = await saveProjectScope("example", { description: " Draft ", deliverableNotes: " ", notes: "Notes", title: "Must not send" } as Parameters<typeof saveProjectScope>[1]);
  assert.equal(request?.method, "PATCH");
  assert.deepEqual(JSON.parse(String(request?.body)), { description: "Draft", deliverableNotes: null, notes: "Notes" });
  assert.deepEqual(result, { ...blank, description: "Saved description" });
});

test("a rejected save reports failure instead of confirming success", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: "This workspace is read-only" }, { status: 402 }));
  await assert.rejects(saveProjectScope("example", blank), /read-only/);
});

test("network failures propagate without modifying the draft", async (t) => {
  const draft = { ...blank, description: "Keep my writing" };
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("offline"); });
  await assert.rejects(saveProjectScope("example", draft));
  assert.equal(draft.description, "Keep my writing");
});

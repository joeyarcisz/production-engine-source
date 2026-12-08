import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SectionFrame } from "../../app/app/production/projects/[id]/callsheets/[callSheetId]/CallSheetEditorExtras";

function section(num: string, failure?: string) {
  const props = {
    num, title: num === "04" ? "Weather" : "Schedule", kind: "new" as const, status: "Empty", failure,
    children: createElement("input", { defaultValue: "Keep this draft", "aria-label": "Draft" }),
  };
  return renderToStaticMarkup(createElement(SectionFrame, props));
}

test("optional section starts folded with its status visible and draft still mounted", () => {
  const html = section("04");
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /hidden=""/);
  assert.match(html, /Keep this draft/);
  assert.match(html, /Empty/);
  assert.doesNotMatch(html, />New<|>Existing</);
});

test("an optional section with a failure exposes the error and its draft", () => {
  const html = section("04", "Weather did not save. Try again.");
  assert.doesNotMatch(html, /hidden=""/);
  assert.match(html, /role="alert"/);
  assert.match(html, /Weather did not save/);
  assert.match(html, /Keep this draft/);
});

test("schedule is open initially and is an accessible return destination", () => {
  const html = section("06");
  assert.doesNotMatch(html, /hidden=""/);
  assert.match(html, /id="call-sheet-section-06"/);
  assert.match(html, /tabindex="-1"/);
});

test("print schedule styling is external so strict workspace CSP can apply it", () => {
  const component = readFileSync("components/admin/production/PrintableScheduleDay.tsx", "utf8");
  assert.doesNotMatch(component, /<style[ >]/);
  assert.match(component, /PrintableScheduleDay\.module\.css/);
  const css = readFileSync("components/admin/production/PrintableScheduleDay.module.css", "utf8");
  assert.match(css, /@media screen/);
  assert.match(css, /display:\s*none/);
  assert.match(css, /@media print/);
  assert.match(css, /visibility:\s*visible/);
});

test("schedule block return preserves the calling screen and focuses the call-sheet schedule", () => {
  const source = readFileSync("components/admin/production/ShootDayScheduleEditor.tsx", "utf8");
  const expression = source.match(/const returnPath = ([\s\S]*?);/)?.[1];
  assert.ok(expression);
  const projectRoot = "/app/production/projects/example";
  const resolve = (pathname: string) => vm.runInNewContext(expression, { pathname, projectRoot, scheduleDayId: "day 1", encodeURIComponent });
  assert.equal(resolve(`${projectRoot}/callsheets/sheet`), `${projectRoot}/callsheets/sheet#call-sheet-section-06`);
  assert.equal(resolve(projectRoot), `${projectRoot}?tab=schedule&day=day%201`);
  assert.equal(resolve(`${projectRoot}/schedule/day`), `${projectRoot}/schedule/day`);
});


test("repeated native section links reopen and focus a collapsed target without changing navigation", () => {
  const source = readFileSync("app/app/production/projects/[id]/callsheets/[callSheetId]/CallSheetEditorExtras.tsx", "utf8");
  const effectBody = source.match(/useEffect\(\(\) => \{([\s\S]*?)\n  \}, \[sectionId\]\);/)?.[1];
  assert.ok(effectBody, "exercise the real SectionFrame navigation effect");
  const compiled = ts.transpileModule(`module.exports = () => {${effectBody}}`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  for (const num of ["03", "10"]) {
    const sectionId = `call-sheet-section-${num}`;
    const hash = `#${sectionId}`;
    let opened = false;
    let focusCount = 0;
    let scrollCount = 0;
    const callbacks = new Map<string, (event: unknown) => void>();
    const location = new URL(`http://localhost:3192/app/production/projects/example/callsheets/sheet${hash}`);
    const element = { focus() { focusCount++; }, scrollIntoView() { scrollCount++; } };
    class LinkTarget {
      href = location.href;
      target = "";
      closest() { return this; }
      hasAttribute() { return false; }
      getAttribute(name: string) { return name === "href" ? hash : null; }
    }
    const events = {
      addEventListener(name: string, callback: (event: unknown) => void) { callbacks.set(name, callback); },
      removeEventListener(name: string) { callbacks.delete(name); },
    };
    const effectModule = { exports: () => () => {} };
    vm.runInNewContext(compiled, {
      module: effectModule, sectionId, URL, Element: LinkTarget, HTMLAnchorElement: LinkTarget,
      window: { ...events, location },
      document: { ...events, getElementById: () => element },
      setOpened(value: boolean) { opened = value; },
      requestAnimationFrame(callback: () => void) { callback(); },
    });
    const cleanup = effectModule.exports();
    assert.equal(opened, true, "initial matching hash opens the section");
    opened = false; // The user deliberately folds it without changing the URL.
    focusCount = 0;
    scrollCount = 0;
    const click = callbacks.get("click");
    assert.ok(click, "same-hash activation must work when hashchange does not fire");
    const target = new LinkTarget();
    click({ target, button: 0, defaultPrevented: false });
    assert.equal(opened, true);
    assert.equal(focusCount, 1);
    assert.equal(scrollCount, 1);
    assert.equal(location.hash, hash, "native link navigation owns the URL");
    opened = false;
    click({ target, button: 0, metaKey: true, defaultPrevented: false });
    assert.equal(opened, false, "opening another tab must not change this form");
    target.href = `https://example.test/another-page${hash}`;
    click({ target, button: 0, defaultPrevented: false });
    assert.equal(opened, false, "unrelated links must not activate this section");
    cleanup();
    assert.equal(callbacks.size, 0, "both navigation listeners detach on unmount");
  }
});

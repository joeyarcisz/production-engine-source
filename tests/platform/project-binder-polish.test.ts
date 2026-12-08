import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const CSS = "components/admin/production/project-shell/ProjectBinder.module.css";
const TSX = "components/admin/production/project-shell/ProjectBinder.tsx";

test("the rail pins under the header only when the binder marks it as fitting", () => {
  const css = read(CSS);
  const tsx = read(TSX);
  assert.match(css, /\.railStick \{\s*position: relative;/);
  assert.match(css, /\.railCol\[data-pinned\] \.railStick \{\s*position: sticky;\s*top: var\(--binder-top, 0px\);/);
  // No clip: on a short page in a short window the rail must still scroll into reach.
  assert.doesNotMatch(css.match(/\.railCol \{[^}]*\}/)![0], /overflow/);
  assert.match(tsx, /setPinned\(top \+ rail\.offsetTop \+ rail\.offsetHeight <= window\.innerHeight\)/);
});

test("the Contents page fits under the header and scrolls inside itself", () => {
  const block = read(CSS).match(/\n\.contents \{[^}]*\}/)![0];
  assert.match(block, /max-height: calc\(100vh - var\(--binder-head-bottom, 0px\) - 24px\);/);
  assert.match(block, /overflow-y: auto;/);
});

test("binder tabs show an ink focus ring inside their edge", () => {
  const css = read(CSS);
  assert.match(css, /\.desk :is\(a, button\):focus-visible,\s*\.pocket :is\(a, button\):focus-visible \{\s*outline: 2px solid var\(--b-ink\);\s*outline-offset: -2px;/);
  assert.match(css, /\.desk \.idx:focus-visible,\s*\.pocket \.pIdx:focus-visible \{ outline-color: var\(--b-sheet\); \}/);
});

test("the page leaves room for the dock on desktop and fills the footer reserve below", () => {
  const css = read(CSS);
  assert.match(css, /padding-right: 190px;[\s\S]*?padding-bottom: 64px;\s*background: var\(--b-ground\);/);
  assert.match(css, /@media \(max-width: 1023px\) \{[\s\S]*?\.frame \{\s*padding-bottom: calc\(60px \+ env\(safe-area-inset-bottom, 0px\)\);\s*background: var\(--b-ground\);/);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL(
    "../../app/app/_design-preview/project-shell/page.tsx",
    import.meta.url,
  ),
  "utf8",
);

test("project shell preview preserves the donor verification fixture", () => {
  assert.match(source, /ProjectShell/);
  assert.match(source, /Northstar/);
  assert.match(source, /Orbit Agency/);
  assert.match(source, /National Broadcast/);
  assert.match(source, /production-book/);
  assert.match(source, /Project page content renders here/);
});

test("project shell preview stays out of search indexing", () => {
  assert.match(source, /index: false/);
  assert.match(source, /follow: false/);
});

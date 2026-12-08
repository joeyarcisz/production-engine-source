/**
 * Live 2026-09-23: Open Portal opened its tab only after the save and the link
 * request finished, which Safari blocks as a pop-up, so the button did nothing.
 * A failed save still opened the portal on the older saved version, and the
 * button stayed clickable mid-save.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");
const start = src.indexOf("async function handleOpenPortal()");
const body = src.slice(start, src.indexOf("async function handleDuplicate()"));

test("the portal tab opens inside the click, before any await", () => {
  const open = body.indexOf('window.open("", "_blank")');
  assert.ok(open > 0);
  assert.ok(open < body.indexOf("await"));
});

test("a failed save or link closes the tab instead of opening a stale portal", () => {
  assert.doesNotMatch(body, /savedId \|\| estimateId/);
  assert.match(body, /savedId \? await ensureViewToken\(savedId\) : null/);
  assert.match(body, /if \(!token\) \{\s*tab\?\.close\(\);\s*return;/);
});

test("the button is disabled while saving and the error names the client link", () => {
  assert.match(
    src,
    /onClick=\{handleOpenPortal\}\s*disabled=\{saving \|\| sending \|\| \(!estimateId && !title\.trim\(\)\)\}/,
  );
  assert.doesNotMatch(src, /generate a share link/);
  assert.match(src, /Could not create the client link\. Try again\./);
});

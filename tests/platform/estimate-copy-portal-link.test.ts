/**
 * Live 2026-09-23: Copy Portal Link copied without saving, so unsaved edits
 * and the Detailed/Summary choice never reached the client; it only appeared
 * once another button had minted a link; and nothing said it marked Sent.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");
const copy = src.slice(src.indexOf("function handleCopyPortalLink()")).slice(0, 2500);

test("copying saves first and stops when the save fails", () => {
  assert.match(copy, /const targetId = await handleSave\(\);\s*\/\/?[^\n]*\n?\s*if \(!targetId\) return null;|const targetId = await handleSave\(\);\s*if \(!targetId\) return null;/);
  assert.ok(copy.indexOf("handleSave()") < copy.indexOf("ensureViewToken("));
});

test("copying mints a link when there is none, and the button is always there", () => {
  assert.match(copy, /await ensureViewToken\(targetId\)/);
  assert.match(src, /onClick=\{handleCopyPortalLink\}/);
  assert.doesNotMatch(src, /\{viewToken && \(\s*<button\s*onClick=\{handleCopyPortalLink\}/);
});

test("the clipboard write starts inside the click and the toast says Sent", () => {
  assert.match(copy, /new ClipboardItem\(/);
  assert.match(copy, /"Link copied\. Estimate marked Sent\."/);
});

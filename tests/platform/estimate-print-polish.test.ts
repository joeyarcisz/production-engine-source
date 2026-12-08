/**
 * Live 2026-09-23 on Print / PDF: no print button, no save first, "Status:
 * Draft" on the client's copy, no prepared-for or shoot dates, a 0.00% tax
 * row, and a Rate column that moved from section to section.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lib = readFileSync("lib/estimate-print.tsx", "utf8");
const builder = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");

test("both print pages carry a real print button", () => {
  for (const p of ["app/app/estimates/[id]/preview/page.tsx", "app/estimate/[token]/print/page.tsx"]) {
    const src = readFileSync(p, "utf8");
    assert.match(src, /<PrintNowButton \/>/, p);
    assert.doesNotMatch(src, /Print or save as PDF from your browser/, p);
  }
  assert.match(readFileSync("components/shared/PrintNowButton.tsx", "utf8"), /window\.print\(\)/);
});

test("the document says who and when, not the internal status", () => {
  assert.doesNotMatch(lib, /label: "Status"/);
  assert.match(lib, /label: "Prepared For"/);
  assert.match(lib, /label: "Shoot Dates"/);
  assert.match(lib, /label: "Date"/);
});

test("tax rows print only when there is tax, and columns are fixed", () => {
  assert.match(lib, /\{taxCents > 0 \? \(/);
  assert.match(lib, /table-fixed/);
  assert.match(lib, /<col className="w-44" \/>/);
});

test("Print / PDF saves before it opens the copy", () => {
  const fn = builder.slice(builder.indexOf("async function handleOpenPrint()")).slice(0, 600);
  assert.ok(fn.indexOf('window.open("", "_blank")') < fn.indexOf("await handleSave()"));
  assert.match(fn, /if \(!savedId\) \{\s*tab\?\.close\(\);/);
  assert.match(builder, /onClick=\{handleOpenPrint\}/);
});

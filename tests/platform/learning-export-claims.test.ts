import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * Exporting a wrap learning capture writes one HTML document into the tenant
 * Library. It does not embed anything into a retrieval index: PE has no
 * bid_intel_chunks table, and both scope-context builders return "" rather
 * than query the donor's historical store from tenant generation.
 *
 * The route used to stamp bidIntelExportedAt and bidIntelIngestedAt from the
 * same clock, and the page rendered a green "Ingested" badge off the second
 * one. A producer filling in what went wrong on a job, so the next bid prices
 * it better, was told the system had absorbed it.
 *
 * These hold the claim to what the code does. When ingestion becomes real,
 * these fail, which is the point: the badge comes back with the feature.
 */

function read(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
}

const ROUTE = "app/api/wrap/learning-capture/[projectId]/export-to-kb/route.ts";
const PAGE = "app/app/production/projects/[id]/wrap/learning/page.tsx";

function stripComments(code: string): string {
  return code
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

test("the export route does not claim an ingestion it never performs", () => {
  const code = stripComments(read(ROUTE));
  assert.match(
    code,
    /bidIntelExportedAt:/,
    "the export is the thing that happened and must still be recorded",
  );
  assert.doesNotMatch(
    code,
    /bidIntelIngestedAt:/,
    "stamping bidIntelIngestedAt says the capture joined a retrieval index; this route only writes a Library document",
  );
});

test("nothing embeds the capture, so nothing may report that it did", () => {
  const code = stripComments(read(ROUTE));
  assert.doesNotMatch(
    code,
    /\bembed\s*\(|bid_intel_chunks/,
    "if this route starts embedding, update the claim and this test together",
  );
});

test("the wrap learning page reports only the export", () => {
  const code = stripComments(read(PAGE));
  assert.match(code, /bidIntelExportedAt/, "the export timestamp is true and worth showing");
  assert.doesNotMatch(
    code,
    /bidIntelIngestedAt/,
    "rendering the ingested timestamp promises the estimator is reading these learnings",
  );
  assert.doesNotMatch(
    code,
    /Ingested/,
    "no surface may say ingested while export writes a document and stops",
  );
});

/**
 * The badge went and the page header kept the claim in other words: "Capture
 * once per project. Export feeds the bid-intel KB." Same promise, no
 * `bidIntelIngestedAt` and no "Ingested" for the tests above to catch. A
 * producer reads the sentence under the title before they read a timestamp
 * beside a button, so it was the one that mattered most.
 *
 * Banning the destination by name is what generalises: the failure is always a
 * surface naming a store the export does not write to.
 */
test("the page names no retrieval index anywhere a producer can read it", () => {
  const code = stripComments(read(PAGE));
  // Prose forms only. `bidIntelExportedAt` is a real column the page has to
  // read and test 3 above requires, so the separator is what distinguishes an
  // identifier from a sentence.
  for (const claim of [/bid[-\s]intel/i, /\bKB\b/, /knowledge base/i, /vector/i]) {
    assert.doesNotMatch(
      code,
      claim,
      `the page names a store the export does not write to (${claim})`,
    );
  }
});

test("the page says where the export actually lands", () => {
  const code = stripComments(read(PAGE));
  // Not just an absence of the lie. A producer who fills in five fields at
  // wrap is owed the destination, because the whole value of writing it down
  // is that someone reads it later.
  assert.match(code, /Library/);
});

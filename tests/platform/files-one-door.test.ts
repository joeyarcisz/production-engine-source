import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync("app/app/documents/page.tsx", "utf8");
const dashboard = readFileSync("components/documents/DocumentDashboard.tsx", "utf8");
const button = readFileSync("components/documents/AddPaperworkButton.tsx", "utf8");

/**
 * Files opens on Paperwork. Its create button sat at the end of the filter
 * bar and the other routes in were links inside header prose. They are all
 * rows on one "Add paperwork" sheet now.
 */

test("the page header carries the one add button and no prose links", () => {
  assert.match(page, /action=\{<AddPaperworkButton \/>\}/);
  assert.doesNotMatch(page, /<Link\b/);
});

test("the filter bar no longer has its own create button", () => {
  assert.doesNotMatch(dashboard, /New Document/);
  // The zero-document empty state keeps a direct create path.
  assert.equal((dashboard.match(/href: "\/app\/documents\/templates"/g) ?? []).length, 1);
});

test("the sheet reaches every route that creates paperwork", () => {
  for (const href of [
    "/app/documents/new",
    "/app/production/projects",
    "/app/documents/templates",
  ]) {
    assert.ok(button.includes(`href="${href}"`), `missing route: ${href}`);
  }
});

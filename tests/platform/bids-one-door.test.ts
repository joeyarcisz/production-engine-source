import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync("app/app/project-engine/page.tsx", "utf8");
const button = readFileSync("app/app/project-engine/AddBidButton.tsx", "utf8");
const table = readFileSync("app/app/project-engine/ProjectDraftsTable.tsx", "utf8");

/**
 * The Pipeline header offered "New Job" only. AI Estimate and Price a Brief
 * also write a brief that shows on this list, and were reachable only from
 * the tab strip. All three are rows on one "Add a bid" sheet.
 */

test("the pipeline header mounts the one add button", () => {
  assert.match(page, /<AddBidButton \/>/);
  assert.doesNotMatch(page, /href="\/app\/project-engine\/new"/);
});

test("the sheet reaches all three ways to start a bid", () => {
  for (const href of [
    "/app/project-engine/new",
    "/app/estimator",
    "/app/estimator/intake",
  ]) {
    assert.ok(button.includes(`href="${href}"`), `missing route: ${href}`);
  }
});

test("the empty pipeline keeps a direct create path", () => {
  assert.match(table, /href: "\/app\/project-engine\/new"/);
});

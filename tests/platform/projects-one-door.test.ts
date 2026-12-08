import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const list = readFileSync("app/app/production/projects/ProjectsPageClient.tsx", "utf8");
const button = readFileSync("components/admin/production/AddProjectButton.tsx", "utf8");

/**
 * The Projects list offered a blank form and nothing else. Converting an
 * estimate and duplicating a past project both create a project too, and the
 * duplicate dialog had no trigger anywhere. All three are rows on one sheet.
 */

test("the projects header mounts the one add button", () => {
  assert.match(list, /<AddProjectButton\b/);
  assert.doesNotMatch(list, /\+ New Project/);
});

test("the sheet reaches every route that creates a project", () => {
  assert.ok(button.includes('href="/app/production/projects/new"'));
  assert.ok(button.includes('href="/app/estimates"'));
  assert.match(button, /<DuplicateProjectDialog\b/);
});

test("a copy can only start from a live project", () => {
  assert.match(list, /\.filter\(\(p\) => p\.deletedAt === null\)\s*\.map\(\(p\) => \(\{ id: p\.id, title: p\.title \}\)\)/);
});

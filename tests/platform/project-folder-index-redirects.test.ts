import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

// A project folder that only holds per-item routes (callsheets/[callSheetId],
// schedule/new, ...) used to have no page of its own, so its bare address
// rendered an error. Every section is a tab on the project page; each such
// folder now redirects to its tab. This keeps a new folder from reopening it.
const PROJECT_DIR = path.join(process.cwd(), "app/app/production/projects/[id]");
const CLIENT = readFileSync(path.join(PROJECT_DIR, "ProjectDetailClient.tsx"), "utf8");

// Folders that are not routes a person can land on.
const NOT_ROUTES = new Set(["tabs", "proposal"]);

function routeFolders(): string[] {
  return readdirSync(PROJECT_DIR).filter(
    (name) => statSync(path.join(PROJECT_DIR, name)).isDirectory() && !NOT_ROUTES.has(name),
  );
}

test("every project route folder has an index page", () => {
  const missing = routeFolders().filter((name) => !existsSync(path.join(PROJECT_DIR, name, "page.tsx")));
  assert.deepEqual(missing, [], `these folders render an error at their bare address: ${missing.join(", ")}`);
});

test("each redirecting index page points at a tab the project page renders", () => {
  for (const name of routeFolders()) {
    const source = readFileSync(path.join(PROJECT_DIR, name, "page.tsx"), "utf8");
    const match = source.match(/\?tab=([a-z-]+)`/);
    if (!match) continue;
    const tab = match[1];
    assert.ok(
      CLIENT.includes(`activeTab === "${tab}"`),
      `${name}/page.tsx redirects to ?tab=${tab}, which the project page does not render`,
    );
  }
});

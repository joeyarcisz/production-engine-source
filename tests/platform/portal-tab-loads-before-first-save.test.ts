import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The project's Portal tab must load on a project whose portal settings have
 * never been saved.
 *
 * The config route answers 404 until the first save, and the tab fetched it
 * inside one Promise.all with the clients, access codes, tasks and assets.
 * The rejection took every list down with it: a fresh project showed
 * "Portal config not found", and an access code created on the tab never
 * appeared in the list below the button, so the producer could not read it
 * to the client. These pins keep the missing-config case out of the shared
 * failure path.
 */

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const TAB = "app/app/production/projects/[id]/ProjectDetailClient.tsx";
const ROUTE = "app/api/admin/portal/[projectId]/config/route.ts";

test("the config route still answers 404 before the first save", () => {
  const route = read(ROUTE);
  assert.match(route, /Portal config not found[\s\S]*status: 404/);
});

test("the portal tab treats a 404 config as no settings yet, not as a failed load", () => {
  const tab = read(TAB);
  const loadAll = tab.slice(tab.indexOf("async function loadAll()"));
  const block = loadAll.slice(0, loadAll.indexOf("setConfig(nextConfig)"));
  assert.match(block, /adminJson<typeof config>\(`\/api\/admin\/portal\/\$\{projectId\}\/config`\)\.catch\(/);
  assert.match(block, /error instanceof AdminFetchError && error\.status === 404\) return null/);
  assert.match(tab, /import \{ AdminFetchError, adminJson, adminOk, adminErrorMessage \} from "@\/lib\/admin-fetch"/);
});

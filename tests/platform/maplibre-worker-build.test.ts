/**
 * The Locations map's worker must be copied into public/ by every build.
 *
 * maplibre-gl 6 loads its worker from /maplibre/<version>/ (see
 * scripts/copy-maplibre-worker.mjs). #1000 hung the copy on `prebuild`, but
 * Vercel runs `vercel-build`, which calls `next build` directly, so `prebuild`
 * never ran and production served a 404 for the worker: the map drew its frame
 * with no tiles and no pins. Each script that builds the app has to run the
 * copy itself.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const scripts: Record<string, string> = JSON.parse(
  readFileSync(join(process.cwd(), "package.json"), "utf8"),
).scripts;
const COPY = "node scripts/copy-maplibre-worker.mjs";

test("every script that runs next build copies the MapLibre worker first", () => {
  const builders = Object.entries(scripts).filter(([, cmd]) => /\bnext build\b/.test(cmd));
  assert.ok(builders.some(([name]) => name === "vercel-build"), "vercel-build no longer runs next build");
  for (const [name, cmd] of builders) {
    const copiedHere = cmd.includes(COPY) && cmd.indexOf(COPY) < cmd.indexOf("next build");
    const copiedByPreHook = scripts[`pre${name}`]?.includes(COPY) ?? false;
    assert.ok(copiedHere || copiedByPreHook, `${name} runs next build without copying the MapLibre worker`);
  }
});

test("next dev copies the MapLibre worker too", () => {
  assert.ok(scripts.predev?.includes(COPY), "predev no longer copies the MapLibre worker");
});

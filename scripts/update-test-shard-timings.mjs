#!/usr/bin/env node
/**
 * Refresh scripts/test-shard-timings.json from CI runs.
 *
 *   node scripts/update-test-shard-timings.mjs <run id> [<run id> ...]
 *
 * Downloads each run's `unit-timings-*` artifacts with gh, averages seconds per
 * file across the runs that reported it, and rewrites the JSON. The existing
 * perFileOverheadSeconds is kept (0.37 if absent): it was fitted once against
 * shard wall times and does not come from the artifacts.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const runs = process.argv.slice(2);
if (runs.length === 0) {
  console.error("usage: node scripts/update-test-shard-timings.mjs <run id> [...]");
  process.exit(2);
}

const samples = {};
for (const run of runs) {
  const dir = mkdtempSync(path.join(tmpdir(), `timings-${run}-`));
  execFileSync("gh", ["run", "download", run, "-R", "joeyarcisz/production-engine", "-p", "unit-timings-*", "-D", dir], {
    stdio: "inherit",
  });
  const jsonFiles = readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith(".json"));
  for (const f of jsonFiles) {
    const data = JSON.parse(readFileSync(path.join(dir, String(f)), "utf8"));
    for (const [file, sec] of Object.entries(data)) (samples[file] ??= []).push(sec);
  }
}

const seconds = {};
for (const file of Object.keys(samples).sort()) {
  const v = samples[file];
  seconds[file] = Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10;
}
const target = new URL("./test-shard-timings.json", import.meta.url);
let perFileOverheadSeconds = 0.37;
try {
  const previous = JSON.parse(readFileSync(target, "utf8")).perFileOverheadSeconds;
  if (Number.isFinite(previous)) perFileOverheadSeconds = previous;
} catch {
  // No earlier file: keep the default.
}
writeFileSync(target, `${JSON.stringify({ generatedFrom: runs, perFileOverheadSeconds, seconds }, null, 2)}\n`);
console.log(`wrote ${Object.keys(seconds).length} files from ${runs.length} run(s)`);

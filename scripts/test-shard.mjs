#!/usr/bin/env node
/**
 * Run one shard of the unit suite.
 *
 *   node scripts/test-shard.mjs <index> <total>
 *
 * The suite is the same file set `npm test` runs. Every file lands in exactly
 * one shard and the union of all shards is the whole suite. CI runs the shards
 * as a matrix; locally `npm test` still runs everything in one process.
 *
 * Files are dealt by measured runtime (greedy longest-first packing, see
 * scripts/test-shard-assign.mjs) using scripts/test-shard-timings.json. Files
 * missing from it weigh the median known time, and every file also carries
 * `perFileOverheadSeconds` from that file, the startup cost its test durations
 * leave out (fitted against shard wall times). If the timings file is missing
 * or unreadable, files are dealt round-robin instead. Files run concurrently
 * within a shard, so the predicted load is approximate.
 *
 * Refreshing timings: CI sets TEST_TIMINGS_OUT, which adds a reporter that
 * writes per-file seconds, and uploads them as `unit-timings-<shard>` artifacts.
 * Run `node scripts/update-test-shard-timings.mjs <run id> ...` on green runs
 * and commit the rewritten scripts/test-shard-timings.json.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import { assignShards } from "./test-shard-assign.mjs";

const [indexArg, totalArg] = process.argv.slice(2);
const index = Number(indexArg);
const total = Number(totalArg);
if (!Number.isInteger(index) || !Number.isInteger(total) || total < 1 || index < 1 || index > total) {
  console.error("usage: node scripts/test-shard.mjs <index 1..total> <total>");
  process.exit(2);
}

const root = process.cwd();
const platform = readdirSync(path.join(root, "tests/platform"))
  .filter((name) => name.endsWith(".test.ts"))
  .map((name) => path.join("tests/platform", name));
// The public REST API suites live in their own folder (tests/platform/api-v1).
const apiV1 = readdirSync(path.join(root, "tests/platform/api-v1"))
  .filter((name) => name.endsWith(".test.ts"))
  .map((name) => path.join("tests/platform/api-v1", name));
const top = readdirSync(path.join(root, "tests"))
  .filter((name) => name.endsWith(".test.mjs"))
  .map((name) => path.join("tests", name));
const files = [...platform, ...apiV1, ...top].sort();

let timings = null;
let overhead = 0;
try {
  const parsed = JSON.parse(readFileSync(new URL("./test-shard-timings.json", import.meta.url), "utf8"));
  if (parsed && typeof parsed.seconds === "object" && parsed.seconds !== null) timings = parsed.seconds;
  if (Number.isFinite(parsed?.perFileOverheadSeconds)) overhead = parsed.perFileOverheadSeconds;
} catch (error) {
  console.error(`test-shard: no usable timings (${error.code ?? error.message}); dealing round-robin`);
}
const mine = assignShards(files, timings, total, overhead)[index - 1];

console.log(`shard ${index}/${total}: ${mine.length} of ${files.length} files`);
const result = spawnSync(
  process.execPath,
  [
    "--import",
    "tsx",
    "--test",
    `--test-concurrency=${availableParallelism()}`,
    ...(process.env.TEST_TIMINGS_OUT
      ? [
          "--test-reporter=tap",
          "--test-reporter-destination=stdout",
          "--test-reporter=./scripts/test-file-timing-reporter.mjs",
          "--test-reporter-destination=stderr",
        ]
      : []),
    ...mine,
  ],
  { stdio: "inherit" },
);
process.exit(result.status ?? 1);

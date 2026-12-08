/**
 * node:test reporter that records wall time per test file.
 *
 * Sums `duration_ms` of every top-level (nesting 0) pass/fail event per file
 * and, when TEST_TIMINGS_OUT is set, writes `{ "<repo-relative path>": seconds }`
 * to that path. It yields nothing, so pair it with another reporter for output.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";

export default async function* timingReporter(source) {
  const seconds = {};
  for await (const event of source) {
    if (event.type !== "test:pass" && event.type !== "test:fail") continue;
    const { nesting, file, details } = event.data;
    if (nesting !== 0 || !file) continue;
    const rel = path.relative(process.cwd(), file).split(path.sep).join("/");
    seconds[rel] = (seconds[rel] ?? 0) + (details?.duration_ms ?? 0) / 1000;
  }
  const out = process.env.TEST_TIMINGS_OUT;
  if (out) {
    const sorted = Object.fromEntries(
      Object.keys(seconds)
        .sort()
        .map((k) => [k, Math.round(seconds[k] * 1000) / 1000]),
    );
    writeFileSync(out, `${JSON.stringify(sorted, null, 2)}\n`);
  }
}

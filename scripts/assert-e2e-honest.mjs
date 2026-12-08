#!/usr/bin/env node
/**
 * Fail the CI job when the e2e suite reports success while its load-bearing
 * tests never ran.
 *
 * A green suite that skips its important tests is worse than a red one,
 * because it reads as proof. tests/e2e/two-tenant-isolation.spec.ts existed
 * for months and had never executed once: every signed-in test skipped for a
 * missing env var, and the run reported all-passed. This script closes that
 * hole: a quietly-stopped test now fails the build.
 *
 *   node scripts/assert-e2e-honest.mjs [report.json ...]
 *
 * Several reports (one per CI shard) are read as one suite, so a required
 * spec only has to have run in one of them.
 *
 * Contract:
 *   - Every test in REQUIRED_SPECS must have actually run in every project.
 *   - Any other skip must carry a reason matching ALLOWED_SKIP_REASONS.
 *   - It also prints the ran/passed/skipped tally, so the numbers are in the
 *     job log rather than in someone's summary.
 */
import { readFileSync } from "node:fs";

const reportPaths = process.argv.length > 2 ? process.argv.slice(2) : ["test-results/results.json"];

/**
 * Specs that must execute. Add a spec here when it proves a property no other
 * gate proves; removing one is a deliberate, reviewable act.
 */
const REQUIRED_SPECS = [
  "tests/e2e/two-tenant-isolation.spec.ts",
  // The status line is the failure signal that is always on. Error monitoring
  // (instrumentation.ts, 2026-07-31) is opt-in and unconfigured here: CI has
  // no SENTRY_DSN, so in this job the status line is still the only signal.
  // These two are what keep it truthful: the first that no boundary sits above
  // an authenticated page body, the second that the in-page boundaries on
  // /app/settings and /app/financials did not quietly become one.
  "tests/e2e/authenticated-status-codes.spec.ts",
  "tests/e2e/in-page-suspense-status.spec.ts",
];

/**
 * Skips that are legitimate, each with the reason it is legitimate.
 * Anything not matched here fails the job.
 */
const ALLOWED_SKIP_REASONS = [
  {
    // Owner constraint: CI makes no paid model calls. The live-generation
    // tests are exercised locally and by the estimator eval harness.
    match: /needs env: .*AI_GATEWAY_API_KEY/,
    why: "no paid AI API calls in CI",
  },
  {
    // A surface the spec itself declares unbuilt, in its own words.
    match: /not shipped yet/,
    why: "spec-declared unbuilt surface",
  },
];

function collect(suite, out, filePath) {
  const file = suite.file ?? filePath;
  for (const spec of suite.specs ?? []) {
    for (const testCase of spec.tests ?? []) {
      const result = testCase.results?.[testCase.results.length - 1] ?? {};
      out.push({
        file,
        title: [...(spec.titlePath?.() ?? []), spec.title].filter(Boolean).join(" › ") || spec.title,
        project: testCase.projectName ?? "",
        status: testCase.status ?? result.status ?? "unknown",
        reason:
          result.annotations?.find?.((a) => a.type === "skip")?.description ??
          testCase.annotations?.find?.((a) => a.type === "skip")?.description ??
          result.error?.message ??
          "",
      });
    }
  }
  for (const child of suite.suites ?? []) collect(child, out, file);
}

const tests = [];
for (const reportPath of reportPaths) {
  let report;
  try {
    report = JSON.parse(readFileSync(reportPath, "utf8"));
  } catch (error) {
    console.error(`::error::Could not read the Playwright JSON report at ${reportPath}: ${error.message}`);
    process.exit(1);
  }
  for (const suite of report.suites ?? []) collect(suite, tests, suite.file);
}

const tally = tests.reduce((acc, t) => ({ ...acc, [t.status]: (acc[t.status] ?? 0) + 1 }), {});
const skipped = tests.filter((t) => t.status === "skipped");
console.log(`e2e honesty check, ${tests.length} tests: ${JSON.stringify(tally)}`);

let failed = false;

// 1. The load-bearing specs must have run.
for (const required of REQUIRED_SPECS) {
  const inSpec = tests.filter((t) => (t.file ?? "").endsWith(required.replace(/^tests\/e2e\//, "")));
  if (inSpec.length === 0) {
    console.error(`::error::${required} contributed no tests to the report. It did not run at all.`);
    failed = true;
    continue;
  }
  const ran = inSpec.filter((t) => t.status !== "skipped");
  const didNotRun = inSpec.filter((t) => t.status === "skipped");
  if (ran.length === 0) {
    console.error(`::error::${required} ran ZERO tests: every one skipped. This spec is the proof of fail-closed multi-tenancy; a skipped run is not proof.`);
    failed = true;
  }
  for (const t of didNotRun) {
    const allowed = ALLOWED_SKIP_REASONS.find((rule) => rule.match.test(t.reason));
    if (allowed) {
      console.log(`  allowed skip in ${required}: "${t.title}" [${t.project}]; ${allowed.why}`);
    } else {
      console.error(`::error::${required} skipped "${t.title}" [${t.project}] with an unjustified reason: ${t.reason || "(none given)"}`);
      failed = true;
    }
  }
}

// 2. Every other skip needs a named, allowed reason.
for (const t of skipped) {
  const allowed = ALLOWED_SKIP_REASONS.find((rule) => rule.match.test(t.reason));
  if (!allowed) {
    console.error(`::error::Unjustified skip: ${t.file} › ${t.title} [${t.project}], reason: ${t.reason || "(none given)"}`);
    failed = true;
  }
}

if (failed) {
  console.error("::error::The e2e suite is not honest: a load-bearing test did not run, or a skip has no justified reason.");
  process.exit(1);
}
console.log(`e2e honesty check passed (${skipped.length} justified skips).`);

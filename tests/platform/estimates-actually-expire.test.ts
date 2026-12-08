import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isEstimateDateOnlyExpired } from "@/lib/estimate-shoot-window";
import { OPEN_ESTIMATE_STATUSES } from "@/lib/estimate-status";
import { OPEN_OFFER_STATUSES } from "@/lib/scenario-options";

/**
 * An estimate never expired.
 *
 * `Estimate.validUntil` is a promise printed on the estimate itself: the
 * builder writes "This estimate is valid until August 15" and the client portal
 * repeats it. The client's half of that promise was already kept, by `isExpired`
 * in lib/estimate-response.ts.
 *
 * The producer's half was not. Nothing in the product ever wrote
 * `EstimateStatus.EXPIRED`, though the enum, the "Expired" label and the yellow
 * badge all existed for it. A lapsed offer kept its blue "Sent" pill, stayed in
 * the Sent filter, and kept counting toward the Pipeline total on
 * /app/estimates, whose header calls that work that can still close. It cannot:
 * the client's own door is already shut.
 */

const SWEEP = readFileSync(
  "lib/estimates/expire-lapsed-estimates.ts",
  "utf8",
);
/** The sweep with comments and imports stripped, so assertions read code. */
const SWEEP_CODE = SWEEP.replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "")
  .replace(/^import [\s\S]*?;$/gm, "");
const ROUTE = readFileSync("app/api/cron/expire-estimates/route.ts", "utf8");
const PATCH = readFileSync("app/api/estimates/[id]/route.ts", "utf8");

test("the sweep and the client's door read the same definition of open", () => {
  // Not a copy of ["SENT", "REVISION_REQUESTED"]. If the two sides ever
  // disagreed about which estimates are live, one of them would be lying.
  assert.match(SWEEP, /status: \{ in: \[\.\.\.OPEN_OFFER_STATUSES\] \}/);
  assert.deepEqual([...OPEN_OFFER_STATUSES], ["SENT", "REVISION_REQUESTED"]);
});

test("expiring removes the estimate from the pipeline total", () => {
  // This is the money half of the defect: the list header sums
  // OPEN_ESTIMATE_STATUSES and calls it work that can still close.
  for (const status of OPEN_OFFER_STATUSES) {
    assert.equal(OPEN_ESTIMATE_STATUSES.has(status), true, status);
  }
  assert.equal(OPEN_ESTIMATE_STATUSES.has("EXPIRED"), false);
});

test("only an estimate that carries a date can lapse", () => {
  assert.match(SWEEP, /validUntil: \{ not: null,/);
  assert.equal(isEstimateDateOnlyExpired(null), false);
});

test("a day is not an instant", () => {
  // The whole reason the decision is not `WHERE validUntil < now()`. An
  // estimate good through the 15th is good for all of the 15th in the
  // workspace's own zone, and a UTC instant comparison closes it the evening
  // before for every tenant west of UTC.
  const validUntil = new Date("2026-08-15T00:00:00.000Z");
  const centralEveningOfTheFourteenth = new Date("2026-08-15T01:00:00.000Z");
  assert.equal(
    isEstimateDateOnlyExpired(validUntil, {
      now: centralEveningOfTheFourteenth,
      timeZone: "America/Chicago",
    }),
    false,
  );
  assert.equal(
    isEstimateDateOnlyExpired(validUntil, {
      now: new Date("2026-08-16T12:00:00.000Z"),
      timeZone: "America/Chicago",
    }),
    true,
  );
  // And the sweep routes every row through that helper with the workspace zone
  // rather than deciding in SQL.
  assert.match(SWEEP_CODE, /isEstimateDateOnlyExpired\(estimate\.validUntil, \{ now, timeZone \}\)/);
  assert.match(SWEEP_CODE, /ianaTimezone: true/);
});

test("the SQL narrowing can never exclude a row the day comparison would catch", () => {
  // One day of slack covers every offset on earth, so the cheap bound is a
  // narrowing and not a second, wrong, expiry rule.
  assert.match(SWEEP, /ZONE_SLACK_MS = 24 \* 60 \* 60 \* 1000/);
  assert.match(SWEEP_CODE, /lt: new Date\(now\.getTime\(\) \+ ZONE_SLACK_MS\)/);
});

test("the clock is an input, not a call to new Date inside the sweep", () => {
  assert.match(SWEEP, /runExpireLapsedEstimatesSweep\(\s*now: Date,?\s*\)/);
  // The one construction inside is the slack bound, which is derived from the
  // passed clock. Nothing reads the wall clock on its own.
  assert.doesNotMatch(SWEEP_CODE, /new Date\(\)/);
  assert.match(ROUTE, /runExpireLapsedEstimatesSweep\(new Date\(\)\)/);
});

test("one workspace failing does not stop the rest", () => {
  assert.match(SWEEP, /failed\+\+/);
  assert.match(SWEEP, /logError\(\{ route: "cron\/expire-estimates"/);
});

test("the status lands before the courtesy activity lines", () => {
  const updateAt = SWEEP_CODE.indexOf("prisma.estimate.updateMany");
  const activityAt = SWEEP_CODE.indexOf("await logActivity(");
  assert.ok(
    updateAt > 0 && activityAt > updateAt,
    "a failed activity line must not cost an honest pipeline number",
  );
});

test("the sweep carries the full cron contract", () => {
  assert.match(ROUTE, /verifyCronSecret\(request\)/);
  assert.match(ROUTE, /claimWorkflowLock\(WORKFLOW_LOCKS\.expireEstimates/);
  assert.match(ROUTE, /releaseWorkflowLock\(WORKFLOW_LOCKS\.expireEstimates\)/);
  assert.match(ROUTE, /\} finally \{/);
  assert.match(ROUTE, /skipped: "already_running"/);
  assert.match(
    readFileSync("lib/workflow-lock.ts", "utf8"),
    /expireEstimates: "cron:expire-estimates"/,
  );
  // tests/platform/cron-schedule.test.ts proves the vercel.json registration.
});

test("reopening a lapsed offer without moving the date is refused", () => {
  // Otherwise the flip looks like it worked and the sweep undoes it by
  // morning, while the client's door stays shut the whole time.
  assert.match(PATCH, /OPEN_OFFER_STATUSES as readonly string\[\]\)\.includes\(nextStatus\)/);
  assert.match(PATCH, /isEstimateDateOnlyExpired\(/);
  assert.match(PATCH, /status: 422/);
});

test("reopening AND extending in one save is allowed", () => {
  // The guard reads the INCOMING validUntil when the same PATCH carries one,
  // mirroring the write below it. A producer who moves the date and the status
  // together is doing the right thing and must not be blocked.
  const guard = PATCH.slice(
    PATCH.indexOf("const nextStatus: unknown = body.status;"),
    PATCH.indexOf("Audit P1-3"),
  );
  assert.ok(guard.length > 0, "the guard moved");
  assert.match(guard, /body\.validUntil !== undefined/);
  assert.match(guard, /: existing\.validUntil/);
});

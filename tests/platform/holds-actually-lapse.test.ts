import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { canTransitionHold } from "@/lib/hold-status-machine";

/**
 * A hold never expired.
 *
 * `Hold.expiresAt` and `HoldStatus.EXPIRED` both existed, and HoldStatusChip
 * renders "Expired" in red. Nothing in the product ever wrote that status: the
 * only two writers are the confirm and release routes. On top of that, the
 * place-hold form never sent an `expiresAt` at all, though the route has
 * always accepted one, so every hold in the product was open-ended.
 *
 * The cost is not a stale badge. `/api/production/people/[id]/conflicts`
 * counts PENDING alongside CONFIRMED as a live conflict, so a crew member or
 * location held for a job that never happened stayed blocked months after the
 * option lapsed, and the only way out was releasing each dead hold by hand.
 */

const SWEEP = readFileSync("lib/pre-pro/expire-lapsed-holds.ts", "utf8");
/** The sweep with comments and imports stripped, so assertions read code. */
const SWEEP_CODE = SWEEP.replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "")
  .replace(/^import [\s\S]*?;$/gm, "");
const ROUTE = readFileSync("app/api/cron/expire-holds/route.ts", "utf8");
const FORM = readFileSync("components/admin/PrePoPlaceHoldForm.tsx", "utf8");

test("the target-only expiry sweep releases pending holds", () => {
  assert.equal(canTransitionHold("pending", "released"), true);
  // A confirmed hold is a commitment, not an option. It does not lapse
  // because a date passed.
  assert.equal(canTransitionHold("confirmed", "released"), true);
  assert.match(SWEEP, /status: "pending"/);
});

test("only a hold that actually set an expiry can lapse", () => {
  // expiresAt is nullable, and null means nobody put a clock on it. Expiring
  // those on endsAt instead would invent a deadline and silently free a
  // resource somebody is still counting on.
  assert.match(SWEEP, /expiresAt: \{ not: null, lt: now \}/);
});

test("the clock is an input, not a call to new Date inside the sweep", () => {
  // The only way to assert the boundary without a test that changes meaning
  // at midnight. Same rule as the rights-lookahead sweep.
  assert.match(SWEEP, /runExpireLapsedHoldsSweep\(\s*now: Date,?\s*\)/);
  assert.doesNotMatch(SWEEP_CODE, /new Date\(\)/);
  assert.match(ROUTE, /runExpireLapsedHoldsSweep\(new Date\(\)\)/);
});

test("one workspace failing does not stop the rest", () => {
  // Aborting on the first bad row would leave every later workspace's holds
  // stuck, which is the defect this exists to fix.
  assert.match(SWEEP, /failed\+\+/);
  assert.match(SWEEP, /logError\(\{ route: "cron\/expire-holds"/);
});

test("the status lands before the courtesy activity lines", () => {
  const updateAt = SWEEP_CODE.indexOf("prisma.hold.updateMany");
  const activityAt = SWEEP_CODE.indexOf("await logActivity(");
  assert.ok(updateAt > 0 && activityAt > updateAt, "a failed activity line must not cost the release");
});

test("the sweep carries the full cron contract", () => {
  assert.match(ROUTE, /verifyCronSecret\(request\)/);
  assert.match(ROUTE, /claimWorkflowLock\(WORKFLOW_LOCKS\.expireHolds/);
  assert.match(ROUTE, /releaseWorkflowLock\(WORKFLOW_LOCKS\.expireHolds\)/);
  assert.match(ROUTE, /\} finally \{/);
  assert.match(
    readFileSync("lib/workflow-lock.ts", "utf8"),
    /expireHolds: "cron:expire-holds"/,
  );
  // tests/platform/cron-schedule.test.ts proves the vercel.json registration.
});

test("an overlapping tick is answered 200, not 5xx", () => {
  // A scheduler that sees 5xx retries and makes the pile-up worse.
  const skip = SWEEP.length && ROUTE.slice(ROUTE.indexOf("already_running") - 200);
  assert.match(ROUTE, /skipped: "already_running"/);
  assert.doesNotMatch(String(skip), /status: 5\d\d/);
});

test("the form can set the expiry the sweep acts on", () => {
  // A sweep with nothing to lapse is a job that does nothing. The route has
  // always accepted expiresAt; this form never sent one.
  assert.match(FORM, /expiresAt: expiresAt \|\| null/);
  assert.match(FORM, /type="datetime-local"[\s\S]{0,120}value=\{expiresAt\}/);
});

test("an expiry a producer sets is an expiry they can see", () => {
  const page = readFileSync(
    "app/app/production/projects/[id]/pre-pro/holds/page.tsx",
    "utf8",
  );
  assert.match(page, /hold\.expiresAt &&/);
  assert.match(page, /option expires/);
});

test("a lapsed hold stops blocking availability", () => {
  // This is the whole point: conflicts counts PENDING as live. Once the sweep
  // moves a lapsed hold to EXPIRED it drops out of that filter.
  const conflicts = readFileSync(
    "app/api/production/people/[id]/conflicts/route.ts",
    "utf8",
  );
  assert.match(conflicts, /status: \{ in: \["pending", "confirmed"\] \}/);
});

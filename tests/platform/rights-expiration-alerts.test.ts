import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  acknowledgedByClause,
  expirationAlertState,
} from "@/lib/traffic/expiration-alert-view";
import { expirationTriggerAt } from "@/lib/rights-expiration";

/**
 * Rights-window expiry warnings.
 *
 * The defect: opening a rights window schedules three alerts (60, 30 and 7
 * days out) with `firedAt: null`, and NOTHING in the product ever stamped
 * `firedAt`. Both rights views computed "action needed" as
 * `firedAt !== null && acknowledgedAt === null`, so the badge and the
 * acknowledge button were unreachable, every alert read "pending" forever, and
 * a workspace could run a campaign straight past the end of its licence.
 *
 * lib/rights-expiration.ts already held the correct rule and had zero
 * importers.
 */

const ENDS_AT = new Date("2026-12-01T00:00:00Z");
const UNFIRED = { daysBefore: 30, firedAt: null, acknowledgedAt: null };

test("an alert is not due before its lookahead window opens", () => {
  const justBefore = new Date(
    expirationTriggerAt(ENDS_AT, 30).getTime() - 1000,
  );
  assert.equal(expirationAlertState(UNFIRED, ENDS_AT, justBefore).due, false);
});

test("an alert is due at the instant its window opens", () => {
  const exactly = expirationTriggerAt(ENDS_AT, 30);
  assert.equal(expirationAlertState(UNFIRED, ENDS_AT, exactly).due, true);
});

test("an alert stays due after the window opens", () => {
  const later = new Date("2026-11-20T00:00:00Z");
  assert.equal(expirationAlertState(UNFIRED, ENDS_AT, later).due, true);
});

test("a due alert needs action even though nothing ever fired it", () => {
  // The regression this whole change exists for. `firedAt` is null here
  // because no cron has run in this workspace, which is the state every fresh
  // workspace is in. The producer must still be told.
  const later = new Date("2026-11-20T00:00:00Z");
  const state = expirationAlertState(UNFIRED, ENDS_AT, later);
  assert.equal(state.needsAction, true);
});

test("acknowledging clears the action, firing does not", () => {
  const later = new Date("2026-11-20T00:00:00Z");
  const acked = {
    daysBefore: 30,
    firedAt: new Date("2026-11-01T08:00:00Z"),
    acknowledgedAt: new Date("2026-11-02T00:00:00Z"),
  };
  assert.equal(expirationAlertState(acked, ENDS_AT, later).needsAction, false);
  assert.equal(expirationAlertState(acked, ENDS_AT, later).due, true);

  const firedNotAcked = {
    daysBefore: 30,
    firedAt: new Date("2026-11-01T08:00:00Z"),
    acknowledgedAt: null,
  };
  assert.equal(
    expirationAlertState(firedNotAcked, ENDS_AT, later).needsAction,
    true,
  );
});

test("the tighter alerts open later than the looser ones", () => {
  const at60 = expirationTriggerAt(ENDS_AT, 60);
  const at30 = expirationTriggerAt(ENDS_AT, 30);
  const at7 = expirationTriggerAt(ENDS_AT, 7);
  assert.ok(at60 < at30 && at30 < at7 && at7 < ENDS_AT);
});

test("an unnamed acknowledger yields no clause rather than a raw id", () => {
  const names = new Map([["user_1", "Dana Reyes"]]);
  const acked = {
    daysBefore: 7,
    firedAt: null,
    acknowledgedAt: new Date(),
    acknowledgedByUserId: "user_1",
  };
  assert.equal(acknowledgedByClause(acked, names), " by Dana Reyes");

  // A deleted account leaves its id behind. The clause disappears; the cuid
  // never reaches the page.
  const orphan = { ...acked, acknowledgedByUserId: "user_gone" };
  assert.equal(acknowledgedByClause(orphan, names), "");
  assert.equal(
    acknowledgedByClause({ ...acked, acknowledgedByUserId: null }, names),
    "",
  );
});

test("neither rights view gates action on firedAt or prints a raw user id", () => {
  const pages = [
    "app/app/production/projects/[id]/traffic/rights/page.tsx",
    "app/app/traffic/rights-windows/[id]/page.tsx",
  ];
  for (const page of pages) {
    const source = readFileSync(page, "utf8");
    assert.doesNotMatch(
      source,
      /firedAt !== null && \w+\.acknowledgedAt === null/,
      `${page} still derives action from firedAt`,
    );
    assert.doesNotMatch(
      source,
      /\$\{[^}]*acknowledgedByUserId[^}]*\}|` by \$\{/,
      `${page} still renders a raw acknowledgedByUserId`,
    );
  }
});

test("the lookahead cron exists and is actually scheduled", () => {
  // A cron route with no vercel.json entry never runs, which is the same
  // silence as having no route at all.
  const path = "/api/cron/rights-lookahead";
  assert.ok(existsSync("app" + path + "/route.ts"));
  const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as {
    crons: Array<{ path: string; schedule: string }>;
  };
  const entry = vercel.crons.find((cron) => cron.path === path);
  assert.ok(entry, "rights-lookahead is not in vercel.json crons");
  assert.match(entry.schedule, /^\S+ \S+ \S+ \S+ \S+$/);
});

test("the lookahead cron is guarded like every other cron", () => {
  const route = readFileSync("app/api/cron/rights-lookahead/route.ts", "utf8");
  assert.match(route, /verifyCronSecret/);
  assert.match(route, /claimWorkflowLock/);
  assert.match(route, /releaseWorkflowLock/);
  // Its own lock name, not a borrowed one: sharing a key would let the
  // QuickBooks sweep block this one and vice versa.
  const locks = readFileSync("lib/workflow-lock.ts", "utf8");
  assert.match(locks, /rightsLookahead: "cron:rights-lookahead"/);
});

test("the sweep takes its clock as a parameter", () => {
  // Same rule as the trial-expiry sweep: a sweep that reads the wall clock
  // internally cannot be tested at a boundary without a test that changes
  // meaning at midnight.
  const sweep = readFileSync("lib/traffic/rights-lookahead-sweep.ts", "utf8");
  assert.match(sweep, /runRightsLookaheadSweep\(\s*now: Date,?\s*\)/);
  const body = sweep.slice(sweep.indexOf("export async function"));
  assert.doesNotMatch(body, /new Date\(\)/);
});

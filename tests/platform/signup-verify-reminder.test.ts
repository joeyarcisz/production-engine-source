import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  isVerifyReminderDue,
  VERIFY_REMINDER_MAX_AGE_DAYS,
} from "@/lib/signup/verify-reminder";
import { VERIFY_REMINDER_DELAY_MS } from "@/lib/signup/service";
import { NO_EXPIRY } from "@/lib/link-expiry";

/**
 * The one reminder to an unconfirmed signup (lib/signup/verify-reminder.ts).
 * isVerifyReminderDue is the pure boundary the sweep runs on; these tests
 * exercise it with no database and no sender. The sweep itself, against a
 * real database and a fake sender, is in signup-verify-reminder.integration.
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const CREATED = new Date("2026-11-05T12:00:00.000Z");

function row(
  overrides: Partial<{
    createdAt: Date;
    consumedAt: Date | null;
    expiresAt: Date;
    verifyReminderDueAt: Date | null;
    verifyReminderSentAt: Date | null;
  }> = {},
) {
  return {
    createdAt: CREATED,
    consumedAt: null,
    expiresAt: NO_EXPIRY,
    verifyReminderDueAt: new Date(CREATED.getTime() + VERIFY_REMINDER_DELAY_MS),
    verifyReminderSentAt: null,
    ...overrides,
  };
}

test("the reminder falls due a day after signup", () => {
  assert.equal(VERIFY_REMINDER_DELAY_MS, DAY_MS);
});

test("due once the due time has passed, not before", () => {
  assert.equal(isVerifyReminderDue(row(), new Date(CREATED.getTime() + 23 * HOUR_MS)), false);
  assert.equal(isVerifyReminderDue(row(), new Date(CREATED.getTime() + DAY_MS)), true);
  assert.equal(isVerifyReminderDue(row(), new Date(CREATED.getTime() + 25 * HOUR_MS)), true);
});

test("a row with no due time never qualifies: no backfill of old signups", () => {
  const legacy = row({ verifyReminderDueAt: null });
  assert.equal(isVerifyReminderDue(legacy, new Date(CREATED.getTime() + 2 * DAY_MS)), false);
});

test("never for a verified or superseded request", () => {
  const consumed = row({ consumedAt: new Date(CREATED.getTime() + HOUR_MS) });
  assert.equal(isVerifyReminderDue(consumed, new Date(CREATED.getTime() + 2 * DAY_MS)), false);
});

test("never a second time", () => {
  const sent = row({ verifyReminderSentAt: new Date(CREATED.getTime() + DAY_MS) });
  assert.equal(isVerifyReminderDue(sent, new Date(CREATED.getTime() + 2 * DAY_MS)), false);
});

test("never for a link that has expired", () => {
  const expired = row({ expiresAt: new Date(CREATED.getTime() + 2 * HOUR_MS) });
  assert.equal(isVerifyReminderDue(expired, new Date(CREATED.getTime() + 2 * DAY_MS)), false);
});

test("a stale signup past the cap is skipped, so an outage never mails late reminders", () => {
  const justInside = new Date(CREATED.getTime() + VERIFY_REMINDER_MAX_AGE_DAYS * DAY_MS - HOUR_MS);
  const past = new Date(CREATED.getTime() + VERIFY_REMINDER_MAX_AGE_DAYS * DAY_MS);
  assert.equal(isVerifyReminderDue(row(), justInside), true);
  assert.equal(isVerifyReminderDue(row(), past), false);
});

test("the cron route is guarded, locked, and runs hourly", () => {
  const route = readFileSync(
    join(process.cwd(), "app", "api", "cron", "signup-verify-reminders", "route.ts"),
    "utf8",
  );
  assert.match(route, /verifyCronSecret\(request\)/);
  assert.match(route, /claimWorkflowLock\(WORKFLOW_LOCKS\.signupVerifyReminders/);
  assert.match(route, /releaseWorkflowLock\(WORKFLOW_LOCKS\.signupVerifyReminders\)/);

  const crons = (
    JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8")) as {
      crons: { path: string; schedule: string }[];
    }
  ).crons;
  const entry = crons.find((c) => c.path === "/api/cron/signup-verify-reminders");
  assert.ok(entry, "the reminder cron is registered in vercel.json");
  assert.match(entry.schedule, /^\d{1,2} \* \* \* \*$/, "hourly, so about a day means 24 to 25 hours");
});

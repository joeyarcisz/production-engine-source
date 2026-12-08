import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  isW9ReminderDue,
  W9_REMINDER_INTERVAL_DAYS,
  W9_REMINDER_MAX,
} from "@/lib/w9-reminders";

/**
 * The daily sweep that re-emails crew who were sent a W-9 request and have
 * not uploaded. isW9ReminderDue is the pure boundary the sweep runs on; these
 * tests exercise it directly, with no database.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-09-23T00:00:00.000Z");

function baseRow(overrides: Partial<{
  status: string;
  recipientEmail: string | null;
  lastEmailSentAt: Date | null;
  lastReminderAt: Date | null;
  reminderCount: number;
}> = {}) {
  return {
    status: "REQUESTED",
    recipientEmail: "crew@example.com",
    lastEmailSentAt: new Date(NOW.getTime() - W9_REMINDER_INTERVAL_DAYS * DAY_MS),
    lastReminderAt: null,
    reminderCount: 0,
    ...overrides,
  };
}

test("due once the interval has passed since the first send", () => {
  assert.equal(isW9ReminderDue(baseRow(), NOW), true);
});

test("not due before the interval has passed", () => {
  const row = baseRow({
    lastEmailSentAt: new Date(NOW.getTime() - 2 * DAY_MS),
  });
  assert.equal(isW9ReminderDue(row, NOW), false);
});

test("uses lastReminderAt over lastEmailSentAt once a reminder has gone out", () => {
  const row = baseRow({
    lastEmailSentAt: new Date(NOW.getTime() - 10 * DAY_MS),
    lastReminderAt: new Date(NOW.getTime() - 1 * DAY_MS),
    reminderCount: 1,
  });
  assert.equal(isW9ReminderDue(row, NOW), false);

  const dueRow = baseRow({
    lastEmailSentAt: new Date(NOW.getTime() - 10 * DAY_MS),
    lastReminderAt: new Date(NOW.getTime() - W9_REMINDER_INTERVAL_DAYS * DAY_MS),
    reminderCount: 1,
  });
  assert.equal(isW9ReminderDue(dueRow, NOW), true);
});

test("not due once the reminder cap is reached", () => {
  const row = baseRow({ reminderCount: W9_REMINDER_MAX });
  assert.equal(isW9ReminderDue(row, NOW), false);
});

test("not due for a request that already resolved or died", () => {
  for (const status of ["RECEIVED", "CANCELLED", "EXPIRED"]) {
    assert.equal(isW9ReminderDue(baseRow({ status }), NOW), false);
  }
});

test("not due without a recipient email or without a first send", () => {
  assert.equal(isW9ReminderDue(baseRow({ recipientEmail: null }), NOW), false);
  assert.equal(isW9ReminderDue(baseRow({ lastEmailSentAt: null }), NOW), false);
});

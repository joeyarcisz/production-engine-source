/**
 * Every email sender is classified against the workspace email cap. Platform
 * mail (sign-in, recovery, signup, trial and billing notices, request-access)
 * sets `platform: true` and is never counted or blocked. Every other send
 * inside a workspace counts toward the cap, so a new sender fails this test
 * until it is classified here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const RESEND_CLIENT = "lib/resend-client.ts";

const PLATFORM_SENDERS: readonly string[] = [
  "app/api/marketing/request-access/route.ts",
  "lib/billing/free-idle-notice.ts",
  "lib/billing/trial-expiry-notice.ts",
  "lib/billing/yearly-renewal-notice.ts",
  "lib/password-recovery.ts",
  "lib/signup/service.ts",
];

const COUNTED_SENDERS: readonly string[] = [
  "app/api/blog/notify/route.ts",
  "app/api/documents/[id]/share/route.ts",
  "app/api/estimates/[id]/send/route.ts",
  "app/api/estimator/email/route.ts",
  "app/api/library/documents/[id]/share/route.ts",
  "app/api/people/[id]/w9-request/route.ts",
  "app/api/people/contacts/[id]/email/route.ts",
  "app/api/people/crew/[id]/email/route.ts",
  "app/api/people/opportunities/[id]/messages/[messageId]/send/route.ts",
  "app/api/production/callsheets/[id]/send/route.ts",
  "app/api/production/projects/[id]/crew/[crewId]/availability/route.ts",
  "app/api/production/projects/[id]/equipment/send/route.ts",
  "app/api/production/projects/[id]/treatment/[treatmentId]/send/route.ts",
  "app/api/production/shoot-day-schedules/[id]/send/route.ts",
  "app/api/production/talent-callsheets/[id]/send/route.ts",
  "app/api/scope-engine/briefs/[id]/send-options/route.ts",
  "app/api/vendors/[id]/w9-request/route.ts",
  "lib/assistant-approval-executors.ts",
  "lib/crew-intake-email.ts",
  "lib/email-alerts.ts",
  "lib/estimate-response-effects.ts",
  "lib/timecard-signoff-email.ts",
  "lib/w9-bulk.ts",
];

function occurrences(source: string, needle: string): number {
  return source.split(needle).length - 1;
}

test("every file that calls sendEmail under app and lib is classified", () => {
  const tracked = execFileSync("git", ["ls-files", "app", "lib"], { encoding: "utf8" })
    .split("\n")
    .filter((file) => /\.tsx?$/.test(file) && file !== RESEND_CLIENT);
  const callers = tracked
    .filter((file) => readFileSync(file, "utf8").includes("sendEmail("))
    .sort();
  const classified = [...PLATFORM_SENDERS, ...COUNTED_SENDERS].sort();
  assert.deepEqual(callers, classified);
});

for (const path of PLATFORM_SENDERS) {
  test(`${path} marks every sendEmail call as platform`, () => {
    const source = readFileSync(path, "utf8");
    const calls = occurrences(source, "sendEmail(");
    assert.ok(calls > 0, `${path}: no sendEmail call found`);
    assert.ok(
      occurrences(source, "platform: true") >= calls,
      `${path}: ${calls} sendEmail call(s) without platform: true`,
    );
  });
}

for (const path of COUNTED_SENDERS) {
  test(`${path} leaves its sends counted against the cap`, () => {
    const source = readFileSync(path, "utf8");
    assert.equal(
      occurrences(source, "platform: true"),
      0,
      `${path}: production or contact mail must not set platform: true`,
    );
  });
}

test("resend-client has no route-pattern exemption", () => {
  const source = readFileSync(RESEND_CLIENT, "utf8");
  assert.equal(source.includes("PLATFORM_ROUTE_PATTERNS"), false);
});

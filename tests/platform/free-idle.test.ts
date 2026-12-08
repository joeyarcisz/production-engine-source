/**
 * The idle-release decision and the warning email (lib/billing/free-idle.ts,
 * lib/billing/free-idle-notice.ts), without a database.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { decideFreeIdle, FREE_IDLE_DAYS, FREE_IDLE_WARNING_DAYS } from "../../lib/billing/free-idle";
import { buildFreeIdleWarningEmail } from "../../lib/billing/free-idle-notice";

const DAY = 24 * 60 * 60_000;
const now = new Date("2026-12-01T09:30:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * DAY);

test("a Free workspace with no freeSince is stamped first", () => {
  assert.deepEqual(decideFreeIdle({ now, freeSince: null, lastSeenAt: null, warnedAt: null }), { action: "stamp" });
});

test("nothing happens before the warning point", () => {
  const warnAt = FREE_IDLE_DAYS - FREE_IDLE_WARNING_DAYS;
  assert.equal(decideFreeIdle({ now, freeSince: daysAgo(warnAt - 1), lastSeenAt: null, warnedAt: null }).action, "none");
});

test("53 idle days brings a warning with the release a week out", () => {
  const decision = decideFreeIdle({ now, freeSince: daysAgo(90), lastSeenAt: daysAgo(53), warnedAt: null });
  assert.equal(decision.action, "warn");
  if (decision.action !== "warn") return;
  assert.equal(decision.idleDays, 53);
  assert.equal(decision.releaseAt.getTime(), now.getTime() + FREE_IDLE_WARNING_DAYS * DAY);
});

test("idle time counts from landing on Free, not from a sign-in during the trial", () => {
  // Signed in 100 days ago, landed on Free 10 days ago: 10 idle days, not 100.
  assert.equal(decideFreeIdle({ now, freeSince: daysAgo(10), lastSeenAt: daysAgo(100), warnedAt: null }).action, "none");
});

test("a week after the warning, still idle, the workspace is released", () => {
  // The sweep runs a few seconds early or late; an hour of slack still releases.
  const warnedAt = new Date(daysAgo(FREE_IDLE_WARNING_DAYS).getTime() + 30_000);
  assert.equal(decideFreeIdle({ now, freeSince: daysAgo(90), lastSeenAt: daysAgo(60), warnedAt }).action, "release");
});

test("never released before the warning has had its week", () => {
  assert.equal(
    decideFreeIdle({ now, freeSince: daysAgo(200), lastSeenAt: daysAgo(200), warnedAt: daysAgo(6) }).action,
    "none",
  );
});

test("a sign-in after the warning clears it", () => {
  assert.equal(
    decideFreeIdle({ now, freeSince: daysAgo(90), lastSeenAt: daysAgo(2), warnedAt: daysAgo(5) }).action,
    "clear_warning",
  );
});

test("the warning names the date, says signing in keeps it, and promises nothing is deleted", () => {
  const { subject, html } = buildFreeIdleWarningEmail({
    workspaceName: "Willow & Pine <Films>",
    idleDays: 53,
    limitDays: FREE_IDLE_DAYS,
    releaseOn: "December 8, 2026",
    settingsUrl: "https://production-engine.com/app/settings",
  });
  assert.match(subject, /goes read-only on December 8, 2026/);
  assert.match(html, /in the last 53 days/);
  assert.match(html, /goes 60 days without a sign-in/);
  assert.match(html, /sign in before December 8, 2026/);
  assert.match(html, /Nothing will be deleted/);
  assert.match(html, /reopen the workspace on Free from Plan &amp; Billing/);
  assert.match(html, /href="https:\/\/production-engine\.com\/app\/settings"/);
  assert.match(html, /Willow &amp; Pine &lt;Films&gt;/);
  const emDash = String.fromCharCode(0x2014);
  assert.equal(html.includes(emDash) || subject.includes(emDash), false, "no em dash");
});

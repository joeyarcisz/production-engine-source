/**
 * The yearly renewal window, the preview check and the notice copy
 * (lib/billing/yearly-renewal.ts, lib/billing/yearly-renewal-notice.ts),
 * without a database.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readYearlyRenewal,
  renewalNoticeDue,
  RENEWAL_NOTICE_EARLIEST_DAYS,
  RENEWAL_NOTICE_LATEST_DAYS,
} from "../../lib/billing/yearly-renewal";
import { buildYearlyRenewalEmail, formatRenewalAmount } from "../../lib/billing/yearly-renewal-notice";

const DAY = 24 * 60 * 60_000;
const now = new Date("2026-12-01T10:00:00Z");
const inDays = (n: number) => new Date(now.getTime() + n * DAY);
const unix = (d: Date) => Math.floor(d.getTime() / 1000);

test("the window sits between 15 and 45 days, past the end of any monthly period", () => {
  assert.ok(RENEWAL_NOTICE_LATEST_DAYS > 31 && RENEWAL_NOTICE_LATEST_DAYS >= 15);
  assert.ok(RENEWAL_NOTICE_EARLIEST_DAYS <= 45);
  assert.equal(renewalNoticeDue(now, inDays(46)), false);
  assert.equal(renewalNoticeDue(now, inDays(45)), true);
  assert.equal(renewalNoticeDue(now, inDays(33)), true);
  assert.equal(renewalNoticeDue(now, inDays(RENEWAL_NOTICE_LATEST_DAYS)), false);
  assert.equal(renewalNoticeDue(now, inDays(31)), false, "a monthly renewal is never in the window");
});

test("the preview counts only when it is the yearly renewal of the period the row knows", () => {
  const periodEnd = inDays(40);
  const line = (start: Date, days: number) => ({ period: { start: unix(start), end: unix(start) + days * 86400 } });
  const preview = (lines: { period: { start: number; end: number } }[]) => ({
    amount_due: 399000,
    currency: "usd",
    lines: { data: lines },
  });

  assert.deepEqual(readYearlyRenewal(preview([line(periodEnd, 365)]), periodEnd), {
    amountMinor: 399000,
    currency: "usd",
  });
  assert.equal(readYearlyRenewal(preview([line(periodEnd, 30)]), periodEnd), null, "a monthly term is not yearly");
  assert.equal(
    readYearlyRenewal(preview([line(inDays(80), 365)]), periodEnd),
    null,
    "a renewal that does not start on currentPeriodEnd means the row is stale",
  );
});

test("amounts are formatted in the invoice's own currency", () => {
  assert.equal(formatRenewalAmount(399000, "usd"), "$3,990.00");
  assert.equal(formatRenewalAmount(50000, "jpy"), "¥50,000");
});

test("the notice names the date, the amount and how to cancel", () => {
  const { subject, html } = buildYearlyRenewalEmail({
    workspaceName: "Willow & Pine <Films>",
    renewsOn: "January 10, 2027",
    amount: "$3,990.00",
    settingsUrl: "https://production-engine.com/app/settings?tab=billing",
  });
  assert.equal(subject, "Willow & Pine <Films>: your Production Engine yearly plan renews on January 10, 2027");
  assert.match(html, /Willow &amp; Pine &lt;Films&gt;/);
  assert.doesNotMatch(html, /<Films>/);
  assert.match(html, /renews automatically on January 10, 2027 for another year/);
  assert.match(html, /charged \$3,990\.00/);
  assert.match(html, /open Plan &amp; Billing in Production Engine before January 10, 2027/);
  assert.match(html, /stays on to the end of the year already paid for/);
  assert.doesNotMatch(subject + html, new RegExp(String.fromCharCode(0x2014)));
});

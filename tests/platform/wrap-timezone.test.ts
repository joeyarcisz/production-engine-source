import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  formatAdminDateIso,
  formatAdminDateTime,
  formatAdminDateTimeInZone,
  isoDayInZone,
} from "@/lib/dates";
import { withTenant } from "@/lib/tenant-context";

/**
 * The rest of Wrap printed its dates in UTC too.
 *
 * The closeouts page was the first fix. The archive page's "Verified" date,
 * the issues log's "Created" date and the wrap packet's change order approval
 * and rights window end dates all went through `d.toISOString().slice(0, 10)`,
 * so anything recorded late in the evening in a Chicago workspace read as the
 * next day.
 *
 * Each site gets the zone a different way:
 *
 *  - The archive page formats inside its own page body, which runs inside
 *    runPageInTenantScope, so formatAdminDateIso finds the stamped zone.
 *  - WrapIssuesList is a child component, but it re-enters scope itself
 *    through runPageInTenantScope, so the same holds.
 *  - WrapPacketView is a child component that does NOT re-enter scope. By the
 *    time it renders the packet page's scope has unwound, so formatAdminDateIso
 *    would quietly fall back to UTC. The page resolves the zone with
 *    getTenantTimeZone() and passes it down for isoDayInZone.
 *
 * Two dates stay on the UTC day on purpose: a collection note's invoiceSentAt
 * and followUpAt. Both come from an <input type="date"> and are stored as
 * midnight UTC of the picked day, so reading them in a zone west of UTC would
 * name the day before. That is the same bug in the other direction.
 */

function read(path: string): string {
  return readFileSync(path, "utf8");
}

const ARCHIVE_PAGE = read("app/app/production/projects/[id]/wrap/archive/page.tsx");
const COLLECTIONS_PAGE = read("app/app/production/projects/[id]/wrap/collections/page.tsx");
const PACKET_PAGE = read("app/app/production/projects/[id]/wrap/packet/page.tsx");
const ISSUES_LIST = read("components/admin/wrap/WrapIssuesList.tsx");
const PACKET_VIEW = read("components/admin/wrap/WrapPacketView.tsx");
const NOTE_FORM = read("components/admin/wrap/CollectionNoteForm.tsx");
const NOTE_ACTIONS = read("components/admin/wrap/CollectionNoteActions.tsx");

const RAW_UTC_DAY = /\.toISOString\(\)\s*\.slice\(0,\s*10\)/;

// 2026-09-26 21:30 America/Chicago (CDT, UTC-5) is 2026-09-27 02:30 UTC.
const LATE_EVENING = new Date("2026-09-27T02:30:00.000Z");

// A follow-up picked as 2026-10-03 in a date input, stored as that day's
// midnight UTC.
const PICKED_FOLLOW_UP = new Date("2026-10-03T00:00:00.000Z");

test("a late-evening Chicago timestamp prints as that local day in scope", async () => {
  assert.equal(
    LATE_EVENING.toISOString().slice(0, 10),
    "2026-09-27",
    "the old UTC rendering names the next day, which is the bug",
  );

  const printed = await withTenant(
    { tenantId: "wrap-tz", timezone: "America/Chicago" },
    () => formatAdminDateIso(LATE_EVENING),
  );
  assert.equal(printed, "2026-09-26");
});

test("outside the scope only an explicit zone gets the day right", () => {
  // What WrapPacketView would print if it called formatAdminDateIso: no scope,
  // so no zone, so the UTC day.
  assert.equal(formatAdminDateIso(LATE_EVENING), "2026-09-27");
  // What it prints with the zone the packet page hands it.
  assert.equal(isoDayInZone(LATE_EVENING, "America/Chicago"), "2026-09-26");
});

test("a date-only value keeps its picked day only when read in UTC", () => {
  assert.equal(PICKED_FOLLOW_UP.toISOString().slice(0, 10), "2026-10-03");
  assert.equal(isoDayInZone(PICKED_FOLLOW_UP, "UTC"), "2026-10-03");
  // The shift that converting it to the workspace zone would introduce.
  assert.equal(isoDayInZone(PICKED_FOLLOW_UP, "America/Chicago"), "2026-10-02");
});

test("the archive page formats the verified date in the workspace zone", () => {
  assert.doesNotMatch(ARCHIVE_PAGE, RAW_UTC_DAY, "a raw UTC calendar day is back on the archive page");
  assert.match(ARCHIVE_PAGE, /return formatAdminDateIso\(d\);/);
  assert.ok(ARCHIVE_PAGE.includes("formatDate(r.verifiedAt)"));
  // The zone only reaches formatAdminDateIso through the page's tenant scope.
  assert.match(ARCHIVE_PAGE, /runPageInTenantScope\(\(\) =>\s*ProjectWrapArchivePage\(/);
});

test("the issues log formats the created date in the workspace zone", () => {
  assert.doesNotMatch(ISSUES_LIST, RAW_UTC_DAY, "a raw UTC calendar day is back in the issues log");
  assert.match(ISSUES_LIST, /return formatAdminDateIso\(date\);/);
  assert.ok(ISSUES_LIST.includes("formatShortDate(issue.createdAt)"));
  // It re-enters scope itself; without this, formatAdminDateIso would be UTC.
  assert.match(ISSUES_LIST, /runPageInTenantScope\(\(\) => WrapIssuesListBody\(props\)\)/);
});

test("the wrap packet takes the zone from its page, not from scope", () => {
  assert.doesNotMatch(PACKET_VIEW, RAW_UTC_DAY, "a raw UTC calendar day is back in the wrap packet");
  // formatAdminDateIso finds no zone here, so any use of it is a UTC renderer.
  // Imports and calls only: the file's comments name it to say why.
  assert.doesNotMatch(PACKET_VIEW, /import[^;]*formatAdminDateIso|formatAdminDateIso\(/);
  assert.match(PACKET_VIEW, /isoDayInZone\(value, timeZone\)/);
  assert.ok(PACKET_VIEW.includes("formatShortDate(co.approvedAt, timeZone)"));
  assert.ok(PACKET_VIEW.includes("formatShortDate(r.endsAt, timeZone)"));

  assert.match(PACKET_PAGE, /const timeZone = await getTenantTimeZone\(\);/);
  assert.ok(PACKET_PAGE.includes("<WrapPacketView packet={latest} timeZone={timeZone} />"));
  // getTenantTimeZone reads the stamped zone, which only exists in scope.
  assert.match(PACKET_PAGE, /runPageInTenantScope\(\(\) =>\s*ProjectWrapPacketPage\(/);
});

test("a follow-up date stays on the day the producer picked", () => {
  // The premise: both writers store midnight UTC of a picked calendar day.
  assert.equal(NOTE_FORM.match(/type="date"/g)?.length, 2, "invoice sent and follow up are date inputs");
  assert.ok(NOTE_FORM.includes("new Date(followUpAt).toISOString()"));
  assert.ok(NOTE_ACTIONS.includes('type="date"'));

  // So the collections page reads them in UTC, in the table and in the value
  // that seeds the follow-up date input.
  assert.doesNotMatch(
    COLLECTIONS_PAGE,
    /import[^;]*(formatAdminDateIso|isoDayInZone)|(formatAdminDateIso|isoDayInZone)\(/,
  );
  assert.match(COLLECTIONS_PAGE, /return d\.toISOString\(\)\.slice\(0, 10\);/);
  assert.ok(COLLECTIONS_PAGE.includes("formatDate(n.invoiceSentAt)"));
  assert.ok(COLLECTIONS_PAGE.includes("formatDate(n.followUpAt)"));
  assert.match(COLLECTIONS_PAGE, /n\.followUpAt\.toISOString\(\)\.slice\(0, 10\)/);

  // And the packet's copy of the same field.
  assert.ok(PACKET_VIEW.includes("formatCalendarDay(n.followUpAt)"));
  assert.match(PACKET_VIEW, /isoDayInZone\(value, "UTC"\)/);
});

/**
 * The packet's other formatter printed date AND time with toLocaleString(),
 * which reads the server's zone: UTC on Vercel. Compiled, payroll Closed,
 * Delivered and archive Verified all went through it, so a packet compiled at
 * 9:30 PM in Chicago read as 2:30 AM the next day. It now takes the same zone
 * prop as the day formatter, in the rest of the admin UI's shape.
 */

// Intl puts a narrow no-break space before AM/PM on newer ICU builds.
function plain(text: string): string {
  return text.replace(/\s/g, " ");
}

test("a late-evening Chicago timestamp prints its local date and time", () => {
  assert.equal(
    LATE_EVENING.toLocaleString("en-US", { timeZone: "UTC" }).slice(0, 9),
    "9/27/2026",
    "what toLocaleString() printed on a UTC server names the next day, which is the bug",
  );
  assert.equal(
    plain(formatAdminDateTimeInZone(LATE_EVENING, "America/Chicago")),
    "Sep 26, 2026, 9:30 PM",
  );
  // Out of scope with no zone to pass, it is no worse than the UTC default.
  assert.equal(plain(formatAdminDateTimeInZone(LATE_EVENING, "")), "Sep 27, 2026, 2:30 AM");
  assert.equal(
    plain(formatAdminDateTimeInZone(LATE_EVENING, "")),
    plain(formatAdminDateTime(LATE_EVENING)),
  );
});

test("a zone Intl does not know prints UTC instead of throwing", () => {
  // TenantConfig.ianaTimezone is free-form, and toLocaleString() never threw,
  // so the fix must not turn a typo into a 500 on the packet page.
  assert.equal(
    plain(formatAdminDateTimeInZone(LATE_EVENING, "America/Chicgo")),
    "Sep 27, 2026, 2:30 AM",
  );
  assert.equal(
    formatAdminDateTime(LATE_EVENING, { month: "numeric", day: "numeric", year: "numeric", timeZone: "Not/AZone" }),
    "9/27/2026",
  );
});

test("the wrap packet prints compiled, closed, delivered and verified in its zone", () => {
  // Calls only: the file's comment names toLocaleString() to say why it went.
  assert.doesNotMatch(PACKET_VIEW, /\.toLocaleString\(/, "a server-zone date is back in the wrap packet");
  assert.match(PACKET_VIEW, /return formatAdminDateTimeInZone\(value, timeZone\);/);
  for (const call of [
    "formatDate(packet.compiledAt, timeZone)",
    "formatDate(content.payrollCloseStatus.closedAt, timeZone)",
    "formatDate(d.deliveredAt, timeZone)",
    "formatDate(a.verifiedAt, timeZone)",
  ]) {
    assert.ok(PACKET_VIEW.includes(call), `${call} is missing`);
  }
  // No call site may drop the zone.
  assert.doesNotMatch(PACKET_VIEW, /formatDate\([^,)]*\)/);
});

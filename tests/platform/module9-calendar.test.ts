import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseIcs } from "../../lib/ics-parser";
import {
  calendarOverlapFilter,
  parseCalendarRange,
} from "../../lib/calendar-range";

test("TZID calendar events are converted to UTC across standard and daylight time", () => {
  const events = parseIcs(`BEGIN:VCALENDAR\r
BEGIN:VEVENT\r
UID:winter\r
SUMMARY:Winter call\r
DTSTART;TZID=America/New_York:20260115T090000\r
DTEND;TZID=America/New_York:20260115T100000\r
END:VEVENT\r
BEGIN:VEVENT\r
UID:summer\r
SUMMARY:Summer call\r
DTSTART;TZID=America/New_York:20260715T090000\r
DTEND;TZID=America/New_York:20260715T100000\r
END:VEVENT\r
END:VCALENDAR`);
  assert.equal(events[0]?.startAt.toISOString(), "2026-01-15T14:00:00.000Z");
  assert.equal(events[1]?.startAt.toISOString(), "2026-07-15T13:00:00.000Z");
});

test("all-day and floating events retain deterministic calendar semantics", () => {
  const events = parseIcs(
    `BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:day\nSUMMARY:Shoot day\nDTSTART;VALUE=DATE:20260720\nDTEND;VALUE=DATE:20260721\nEND:VEVENT\nBEGIN:VEVENT\nUID:floating\nSUMMARY:Floating hold\nDTSTART:20260720T093000\nEND:VEVENT\nEND:VCALENDAR`,
  );
  assert.equal(events[0]?.allDay, true);
  assert.equal(events[0]?.startAt.toISOString(), "2026-07-20T00:00:00.000Z");
  assert.equal(events[1]?.startAt.toISOString(), "2026-07-20T09:30:00.000Z");
});

test("calendar mutation and feed-fetch boundaries fail closed", () => {
  const detail = readFileSync(
    "app/api/production/calendar/events/[id]/route.ts",
    "utf8",
  );
  const parser = readFileSync("lib/ics-parser.ts", "utf8");
  assert.match(
    detail,
    /assertProjectTenant\(\s*data\.projectId,\s*auth\.tenantId,?\s*\)/,
  );
  assert.match(detail, /endAt must not be before startAt/);
  // The feed fetch goes through the one pinned public fetcher: every redirect
  // hop is re-checked, and names resolve once, through the socket's lookup.
  const fetcher = readFileSync("lib/safe-public-fetch.ts", "utf8");
  assert.match(parser, /await safePublicFetch\(httpUrl,/);
  assert.match(fetcher, /const parsed = assertPublicUrl\(current\)/);
  assert.match(fetcher, /lookup: publicOnlyLookup\(\)/);
});

test("calendar date ranges reject malformed input and include overlapping intervals", () => {
  assert.throws(() => parseCalendarRange("2026-02-30", null), /invalid/);
  assert.throws(
    () => parseCalendarRange("2026-07-20", "2026-07-19"),
    /inverted/,
  );
  assert.deepEqual(
    calendarOverlapFilter(parseCalendarRange("2026-07-01", "2026-07-31")),
    {
      AND: [
        { startAt: { lte: new Date("2026-07-31T23:59:59.999Z") } },
        {
          OR: [
            { endAt: { gte: new Date("2026-07-01T00:00:00.000Z") } },
            {
              endAt: null,
              startAt: { gte: new Date("2026-07-01T00:00:00.000Z") },
            },
          ],
        },
      ],
    },
  );
});

/*
 * The calendar chrome must be able to break across lines.
 *
 * Both offenders sat inside `.dashboard-card`, which is `overflow-hidden`, so
 * nothing scrolled and nothing spilled onto the page. The text was simply cut,
 * which is the failure mode that hides itself: the page looked finished.
 * Measured in Chromium against the running route before the fix, the legend's
 * "Released" ran 40px past the viewport at 375px (95px at 320px) and the
 * toggle's "Month" ran 10px past its own clip box and read "MONT". At 428px and
 * wider nothing was clipped, which is why this survived to PR #227.
 *
 * A source assertion cannot measure a layout, so what it guards is the specific
 * affordance that carries the fix: each group's ability to wrap. Delete the
 * `flex-wrap` and the clipping returns exactly as it was. Pixel proof lives in
 * a browser sweep, not here.
 */
test("calendar legend and header can wrap instead of clipping at phone widths", () => {
  const client = readFileSync(
    "app/app/production/calendar/CalendarPageClient.tsx",
    "utf8",
  );

  // The five hold tiers are the vocabulary a producer books against. They were
  // one atomic flex child inside an already-wrapping row, so the row could only
  // place the group whole or push it off the edge.
  assert.match(
    client,
    /<div className="flex flex-wrap items-center gap-2">\s*<span className="text-muted\/60">Hold:<\/span>/,
  );

  // Status is language, not colour: a swatch that wraps away from its word
  // states nothing. Every legend item keeps the two welded together.
  const legendItems = [...client.matchAll(/className="flex items-center gap-1\.5([^"]*)"/g)];
  assert.equal(legendItems.length, 3, "expected the three legend item shapes");
  for (const [, rest] of legendItems) {
    assert.match(rest, /\bwhitespace-nowrap\b/);
  }

  // Range label, Today and the Week/Month toggle now share a wrapping group, so
  // the controls drop under the label rather than being sheared by the card.
  assert.match(
    client,
    /<div className="flex min-w-0 flex-wrap items-center justify-center gap-x-3 gap-y-1\.5">/,
  );

  // Desktop is not paid for out of this. `gap-x-3` between the label and the
  // Today/toggle pair plus `gap-3` inside that pair reproduce the old flat
  // `gap-3` row, so a wide viewport renders the same single line: verified at
  // 768px through 1440px, where the header stays 20px tall and the legend 15px,
  // the same heights they were before the change.
  assert.match(client, /gap-x-3 gap-y-1\.5">\s*<h2/);
  assert.match(client, /<\/h2>\s*<div className="flex items-center gap-3">/);

  // Both arrows keep their size so the label can never squeeze them into it.
  const arrows = [...client.matchAll(/aria-label="(?:Previous|Next) period" className="([^"]*)"/g)];
  assert.equal(arrows.length, 2);
  for (const [, cls] of arrows) {
    assert.match(cls, /\bshrink-0\b/);
  }
});

test("calendar routes and page retain tenant wrappers", () => {
  for (const path of [
    "app/api/production/calendar/events/route.ts",
    "app/api/production/calendar/events/[id]/route.ts",
    "app/api/production/calendar/feeds/route.ts",
    "app/api/production/calendar/feeds/[id]/route.ts",
    "app/api/production/calendar/feeds/[id]/refresh/route.ts",
  ]) {
    assert.match(readFileSync(path, "utf8"), /withTenantRoute/);
  }
  assert.match(
    readFileSync("app/app/production/calendar/page.tsx", "utf8"),
    /runPageInTenantScope/,
  );
});

/**
 * /demo/booked reads Cal.com's redirect parameters off a public URL, so every
 * one of them is attacker controlled text. These tests hold two lines:
 *
 *   1. The DEGRADED render is the default. No parameters must produce a
 *      confirmation that still carries the trial path and the capability list,
 *      because that is what a direct visit, a stripped referrer, or a Cal
 *      parameter rename all look like.
 *   2. A hostile parameter can neither reach the markup nor become a
 *      destination. Values are shape checked before use and React escapes what
 *      survives; nothing on the page is raw HTML.
 */
import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  formatMeetingTime,
  parseBookedMeeting,
} from "@/app/demo/booking-params";
import type * as BookingConfirmationModule from "@/app/demo/BookingConfirmation";
import type * as DemoBriefingModule from "@/app/demo/DemoBriefing";
import { loadWithCssModules } from "./helpers/load-with-css-modules";

// The components style themselves with CSS modules, which node cannot import.
// They load through the CSS-module seam and render their real markup.
const { BookingConfirmation } = loadWithCssModules<typeof BookingConfirmationModule>("app/demo/BookingConfirmation.tsx");
const { DemoBriefing } = loadWithCssModules<typeof DemoBriefingModule>("app/demo/DemoBriefing.tsx");

const HOSTILE_STRINGS = [
  "<script>alert(1)</script>",
  '"><img src=x onerror=alert(1)>',
  "javascript:alert(document.cookie)",
  "https://evil.example.com/phish",
  "//evil.example.com",
  "' OR 1=1 --",
  "{{7*7}}",
  "   ",
  "x".repeat(500),
];

/**
 * Everything above, plus two values that are harmless as text but wrong as a
 * meeting time: a bare year, and an ISO string carrying no offset. The second
 * is the dangerous one. Rendering it would put a confident wall clock time on
 * the page that could be hours away from the real meeting.
 */
const REFUSED_START_TIMES = [...HOSTILE_STRINGS, "2026", "2026-08-11T14:00:00"];

test("no parameters renders the confirmation, the trial path, and the capability list", () => {
  const meeting = parseBookedMeeting({});
  assert.equal(meeting, null, "an empty query string must yield no meeting");

  const html = renderToStaticMarkup(
    React.createElement(
      React.Fragment,
      null,
      React.createElement(BookingConfirmation, { meeting }),
      React.createElement(DemoBriefing),
    ),
  );

  assert.match(html, /Your demo is booked/);
  assert.match(html, /calendar invitation/i);
  // The impatient path: every new account is paid, so a reader who does not
  // want to wait for the meeting picks a plan. No trial is promised.
  assert.match(html, /href="\/pricing"[^>]*>See plans</);
  assert.doesNotMatch(html, /day trial|free trial|No card/i);
  // The capability list, all six rows.
  assert.match(html, /A few things worth knowing before we talk/);
  for (const stage of [
    "Estimate",
    "Client",
    "Call sheet",
    "Shoot day",
    "Cost",
    "Wrap",
  ]) {
    assert.ok(html.includes(stage), `capability row missing: ${stage}`);
  }
  // A way to keep looking around.
  assert.match(html, /href="\/pricing"/);
  assert.match(html, /href="\/security"/);
  // Nothing invented: with no time from Cal, no time is shown.
  assert.doesNotMatch(html, /Meeting time/);
});

test("a well formed start time renders with an explicit time zone label", () => {
  const meeting = parseBookedMeeting({
    startTime: "2026-08-11T19:00:00.000Z",
    attendeeTimezone: "America/Chicago",
    bookingUid: "hZ9x_bQ2-7",
  });
  assert.ok(meeting, "a valid ISO instant with an offset must parse");
  assert.equal(meeting.timeZone, "America/Chicago");
  assert.equal(meeting.timeZoneFromCal, true);
  assert.equal(meeting.reference, "hZ9x_bQ2-7");

  const formatted = formatMeetingTime(meeting);
  assert.match(formatted, /August 11, 2026/);
  assert.match(formatted, /CDT/, "the zone label must be printed, not implied");

  const html = renderToStaticMarkup(
    React.createElement(BookingConfirmation, { meeting }),
  );
  assert.match(html, /Meeting time/);
  assert.match(html, /CDT/);
  assert.match(html, /hZ9x_bQ2-7/);
});

test("a missing or unusable time zone falls back to UTC and says so", () => {
  for (const zone of [undefined, "Not/AZone", '"><script>', "../../etc"]) {
    const meeting = parseBookedMeeting({
      startTime: "2026-08-11T19:00:00Z",
      ...(zone === undefined ? {} : { timeZone: zone }),
    });
    assert.ok(meeting, `expected a meeting for zone ${String(zone)}`);
    assert.equal(meeting.timeZone, "UTC");
    assert.equal(meeting.timeZoneFromCal, false);
    assert.match(formatMeetingTime(meeting), /UTC/);
  }

  const html = renderToStaticMarkup(
    React.createElement(BookingConfirmation, {
      meeting: parseBookedMeeting({ startTime: "2026-08-11T19:00:00Z" }),
    }),
  );
  assert.match(html, /Shown in UTC/);
});

test("hostile start times are refused, so the page degrades instead of rendering them", () => {
  for (const value of REFUSED_START_TIMES) {
    assert.equal(
      parseBookedMeeting({ startTime: value }),
      null,
      `expected refusal for startTime=${value}`,
    );
  }
  // Repeated parameters arrive as arrays; the first value is read and checked
  // like any other.
  assert.equal(parseBookedMeeting({ startTime: REFUSED_START_TIMES }), null);
  // Out of range instants are refused even though they parse as dates.
  assert.equal(parseBookedMeeting({ startTime: "1919-01-01T00:00:00Z" }), null);
  assert.equal(parseBookedMeeting({ startTime: "2999-01-01T00:00:00Z" }), null);
});

test("hostile booking references are dropped rather than rendered", () => {
  for (const value of HOSTILE_STRINGS) {
    const meeting = parseBookedMeeting({
      startTime: "2026-08-11T19:00:00Z",
      bookingUid: value,
    });
    assert.ok(meeting);
    assert.equal(
      meeting.reference,
      null,
      `expected refusal for bookingUid=${value}`,
    );
  }
});

test("no hostile parameter can inject markup into the confirmation", () => {
  for (const value of HOSTILE_STRINGS) {
    const html = renderToStaticMarkup(
      React.createElement(BookingConfirmation, {
        meeting: parseBookedMeeting({
          startTime: value,
          timeZone: value,
          bookingUid: value,
          // Parameters the page reads nothing from at all.
          attendeeName: value,
          email: value,
          redirect: value,
          returnTo: value,
        }),
      }),
    );
    assert.doesNotMatch(html, /<script/i, `script tag reached markup for ${value}`);
    assert.doesNotMatch(html, /onerror=/i);
    assert.doesNotMatch(html, /javascript:/i);
    assert.doesNotMatch(html, /evil\.example\.com/);
    // Every link on the confirmation is a fixed internal destination.
    for (const href of html.matchAll(/href="([^"]*)"/g)) {
      assert.ok(
        href[1].startsWith("/"),
        `confirmation rendered an off site href: ${href[1]}`,
      );
    }
  }
});

test("the attendee name and email Cal may forward are never rendered", () => {
  const html = renderToStaticMarkup(
    React.createElement(BookingConfirmation, {
      meeting: parseBookedMeeting({
        startTime: "2026-08-11T19:00:00Z",
        attendeeName: "Dana Whitfield",
        email: "dana@example.com",
        name: "Dana Whitfield",
      }),
    }),
  );
  assert.doesNotMatch(html, /Dana Whitfield/);
  assert.doesNotMatch(html, /dana@example\.com/);
});

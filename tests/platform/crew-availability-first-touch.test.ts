/**
 * Crew availability first touch: ask from Crew & Pay, answer on /avail/[token],
 * hold on "available", book on signed crew deal memo.
 *
 * Ported from GLM Admin (commit 4efdd18c) under PE tenancy, integer cents,
 * and tenant-branded mail. Source-contract tests keep the donor rules from
 * drifting; the pure helpers are run for real.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildAvailabilityEmail,
  buildAvailabilitySmsBody,
  buildAvailabilitySmsHref,
  buildHoldIcs,
  formatRate,
  formatWorkDates,
  isCrewAvailabilityAnswer,
  nextBookingStatusForResponse,
} from "../../lib/crew-availability";
import { crewAnswerSignature } from "../../lib/crew-availability-view";

const read = (path: string) => readFileSync(path, "utf8");

const SEP_9 = new Date("2026-09-09T00:00:00.000Z");
const SEP_11 = new Date("2026-09-11T00:00:00.000Z");

test("nextBookingStatusForResponse holds only unadvanced lines", () => {
  assert.equal(nextBookingStatusForResponse(null, "available"), "held");
  assert.equal(nextBookingStatusForResponse("suggested", "available"), "held");
  assert.equal(nextBookingStatusForResponse("held", "available"), null);
  assert.equal(nextBookingStatusForResponse("booked", "available"), null);
  assert.equal(nextBookingStatusForResponse("paid", "available"), null);
  assert.equal(nextBookingStatusForResponse("cancelled", "available"), null);
  assert.equal(nextBookingStatusForResponse("suggested", "unavailable"), null);
  assert.equal(nextBookingStatusForResponse("suggested", "tentative"), null);
});

test("isCrewAvailabilityAnswer accepts only the three real answers", () => {
  assert.equal(isCrewAvailabilityAnswer("available"), true);
  assert.equal(isCrewAvailabilityAnswer("unavailable"), true);
  assert.equal(isCrewAvailabilityAnswer("tentative"), true);
  assert.equal(isCrewAvailabilityAnswer("pending"), false);
  assert.equal(isCrewAvailabilityAnswer("yes"), false);
  assert.equal(isCrewAvailabilityAnswer(""), false);
  assert.equal(isCrewAvailabilityAnswer(undefined), false);
});

test("formatWorkDates reads stored UTC days, not the day before", () => {
  assert.equal(formatWorkDates(SEP_9, SEP_9), "Wed, Sep 9, 2026");
  assert.equal(formatWorkDates(SEP_9, SEP_11), "Wed, Sep 9 to Fri, Sep 11, 2026");
  assert.equal(formatWorkDates(null, null), "Dates TBD");
});

test("formatRate treats the value as dollars, never cents", () => {
  assert.equal(formatRate(650), "$650");
  assert.equal(formatRate(1200.5), "$1,200.50");
  assert.notEqual(formatRate(650), "$6.50");
  assert.equal(formatRate(null), null);
});

test("availability email carries facts, the link, and tenant identity", () => {
  const { subject, html, text } = buildAvailabilityEmail({
    name: "Dana Reyes",
    role: "Gaffer",
    projectTitle: "Ridgeline Spring Campaign",
    clientName: "Ridgeline Outfitters",
    locationName: "Fort Worth, TX",
    startDate: SEP_9,
    endDate: SEP_11,
    dayRate: 750,
    kitFee: 150,
    message: null,
    url: "https://production-engine.com/avail/abc123",
    workspaceName: "Northstar Pictures",
  });
  assert.match(subject, /Ridgeline Spring Campaign/);
  assert.match(subject, /Sep 9/);
  for (const body of [html, text]) {
    assert.match(body, /Gaffer/);
    assert.match(body, /Fort Worth, TX/);
    assert.match(body, /\$750/);
    assert.match(body, /\$150/);
    assert.match(body, /https:\/\/production-engine.com\/avail\/abc123/);
    assert.match(body, /not a booking/);
    assert.match(body, /Northstar Pictures/);
    assert.doesNotMatch(body, /Geared Like A Machine/);
    assert.doesNotMatch(body, /gearedlikeamachine\.com/);
    assert.doesNotMatch(body, /\u2014/);
  }
});

test("availability email omits unset rate rows", () => {
  const { html, text } = buildAvailabilityEmail({
    name: "Dana Reyes",
    role: "Gaffer",
    projectTitle: "Ridgeline Spring Campaign",
    startDate: SEP_9,
    endDate: SEP_11,
    dayRate: null,
    kitFee: null,
    url: "https://production-engine.com/avail/abc123",
    workspaceName: "Northstar Pictures",
  });
  assert.doesNotMatch(html, /Day rate/);
  assert.doesNotMatch(text, /Kit fee/);
});

test("availability email escapes markup in the producer note", () => {
  const { html } = buildAvailabilityEmail({
    name: "Dana",
    role: "Gaffer",
    projectTitle: "Job",
    url: "https://example.test/avail/x",
    workspaceName: "Studio",
    message: '<script>alert("x")</script>',
  });
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
});

test("sms deep link strips the phone and encodes the body", () => {
  const body = buildAvailabilitySmsBody({
    name: "Dana Reyes",
    role: "Gaffer",
    projectTitle: "Ridgeline Spring Campaign",
    startDate: SEP_9,
    endDate: SEP_11,
    dayRate: 750,
    url: "https://production-engine.com/avail/abc123",
  });
  assert.ok(body.startsWith("Hi Dana,"));
  assert.match(body, /\$750\/day/);
  const href = buildAvailabilitySmsHref("(817) 555-0134", body);
  assert.ok(href.startsWith("sms:8175550134?&body="));
  assert.doesNotMatch(href, / /);
  assert.equal(buildAvailabilitySmsHref(null, "hi"), "sms:?&body=hi");
});

test("hold ics is a tentative all-day event with exclusive DTEND", () => {
  const ics = buildHoldIcs({
    uid: "crew-hold-abc@production-engine.com",
    projectTitle: "Ridgeline Spring Campaign",
    role: "Gaffer",
    locationName: "Fort Worth, TX",
    startDate: SEP_9,
    endDate: SEP_11,
    url: "https://production-engine.com/avail/abc123",
    stamp: new Date("2026-09-03T18:30:00.000Z"),
  })!;
  assert.match(ics, /STATUS:TENTATIVE/);
  assert.match(ics, /DTSTART;VALUE=DATE:20260909/);
  assert.match(ics, /DTEND;VALUE=DATE:20260912/);
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  assert.match(ics, /PRODID:-\/\/Production Engine\/\/Crew Hold\/\/EN/);
  assert.doesNotMatch(ics, /Geared Like A Machine/);
  assert.equal(
    buildHoldIcs({
      uid: "x",
      projectTitle: "Job",
      role: "Gaffer",
      url: "https://example.test",
      startDate: null,
      endDate: null,
    }),
    null,
  );
});

test("crewAnswerSignature is order-stable and changes on a new answer", () => {
  const rows = [
    { projectCrewId: "pc_1", response: "available" },
    { projectCrewId: "pc_2", response: "pending" },
  ];
  assert.equal(crewAnswerSignature(rows), crewAnswerSignature([rows[1], rows[0]]));
  assert.notEqual(
    crewAnswerSignature(rows),
    crewAnswerSignature([rows[0], { projectCrewId: "pc_2", response: "unavailable" }]),
  );
  assert.equal(crewAnswerSignature([]), "");
});

test("CrewAvailabilityRequest is scoped, cents, and token-gated", () => {
  const schema = read("prisma/schema.prisma");
  const registry = read("lib/model-registry.ts");
  const tenancy = read("scripts/check-tenancy.mjs");
  assert.match(schema, /model CrewAvailabilityRequest \{[\s\S]*?tenantId\s+String/);
  assert.match(schema, /dayRateCents\s+Int\?/);
  assert.match(schema, /kitFeeCents\s+Int\?/);
  assert.doesNotMatch(
    schema.slice(schema.indexOf("model CrewAvailabilityRequest")),
    /dayRate\s+Float/,
  );
  assert.match(schema, /projectCrewId String @unique/);
  assert.match(registry, /"CrewAvailabilityRequest"/);
  assert.match(tenancy, /CrewAvailabilityRequest\.token/);
});

test("public avail routes resolve the tenant from the token then enter scope", () => {
  const respond = read("app/api/avail/public/[token]/respond/route.ts");
  const calendar = read("app/api/avail/public/[token]/calendar/route.ts");
  const page = read("app/avail/[token]/page.tsx");
  const tokens = read("lib/public-tokens.ts");
  for (const source of [respond, calendar, page]) {
    assert.match(source, /resolveCrewAvailabilityToken/);
    assert.match(source, /withTenant/);
  }
  assert.match(tokens, /export async function resolveCrewAvailabilityToken/);
  assert.match(tokens, /isPublicToken\(token\)/);
  assert.match(respond, /nextBookingStatusForResponse/);
  assert.match(respond, /bookingStatus: \{ in: \["suggested"\] \}/);
});

test("the send route snapshots cents and mails from tenant config", () => {
  const send = read(
    "app/api/production/projects/[id]/crew/[crewId]/availability/route.ts",
  );
  assert.match(send, /dayRateCents: crew\.dayRateCents/);
  assert.match(send, /generatePublicToken/);
  assert.match(send, /resendSenderEmail/);
  assert.match(send, /workspaceName/);
  assert.doesNotMatch(send, /gearedlikeamachine\.com/);
  assert.doesNotMatch(send, /Geared Like A Machine/);
  assert.match(send, /emailDeliveryFailureStatus/);
});

test("Crew & Pay asks availability from the roster line", () => {
  const tab = read("app/app/production/projects/[id]/tabs/CrewTab.tsx");
  assert.match(tab, /Ask avail/);
  assert.match(tab, /handleAskAvailability/);
  assert.match(tab, /buildAvailabilitySmsHref/);
  assert.match(tab, /AvailabilityLine/);
  assert.match(tab, /\/api\/production\/projects\/\$\{projectId\}\/crew\/\$\{c\.id\}\/availability/);
});

test("signing a crew deal memo books the roster line it was raised against", () => {
  const sign = read("app/api/doc/[token]/sign/route.ts");
  const booking = read("lib/project-crew-deal-memo.ts");
  const create = read("app/api/documents/route.ts");
  const creator = read("components/documents/DocumentCreator.tsx");
  const schema = read("prisma/schema.prisma");
  assert.match(schema, /model Document \{[\s\S]*?projectCrewId\s+String\?/);
  assert.match(create, /projectCrewId,/);
  assert.match(creator, /projectCrewId: isCrewDocument \? projectCrewId \|\| null : null/);
  assert.match(sign, /bookRosterLineForSignedDealMemo/);
  assert.match(booking, /crew-deal-memo/);
  assert.match(booking, /bookingStatus: "booked"/);
  assert.match(booking, /bookingStatus: \{ in: \["suggested", "held"\] \}/);
});

test("robots keeps /avail/ out of the crawl", () => {
  assert.match(read("app/robots.ts"), /"\/avail\/"/);
});

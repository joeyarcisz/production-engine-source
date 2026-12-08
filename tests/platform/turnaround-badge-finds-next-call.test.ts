import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { parseCallTimeOnDate } from "../../lib/call-time";
import { computeTurnaround } from "../../lib/turnaround";

/**
 * Turnaround is the rest between one day's wrap and the next day's call, and
 * the badge on the DPR page could never compute it. It took an optional
 * `nextCallSheetId` and its one caller never passed it, so every wrapped DPR
 * read "Next call not set" with tomorrow's call sheet already published, and
 * the tight and violation states were unreachable.
 */

const BADGE = "components/admin/shoot/TurnaroundRiskBadge.tsx";
const PAGE = "app/app/production/projects/[id]/shoot/dprs/[dprId]/page.tsx";
const MEAL = "components/admin/shoot/MealPenaltyBadge.tsx";
const read = (path: string) =>
  readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const day = (iso: string) => new Date(`${iso}T00:00:00`);

test("the badge finds the next call itself instead of waiting to be handed it", () => {
  const badge = read(BADGE);
  assert.doesNotMatch(badge, /nextCallSheetId/);
  assert.match(badge, /prisma\.callSheet\.findFirst/);
  assert.match(badge, /shootDate: \{ gt: dpr\.shootDate \}/);
  // Several days ahead is the normal case, so the soonest one has to win.
  assert.match(badge, /orderBy: \{ shootDate: "asc" \}/);
  // The page renders it with the dpr id alone, which is now the whole contract.
  assert.match(read(PAGE), /<TurnaroundRiskBadge dprId=\{dpr\.id\} \/>/);
});

test("a short overnight turnaround is a violation, which is the point of the badge", () => {
  const wrap = new Date("2026-04-01T23:00:00");
  const call = parseCallTimeOnDate(day("2026-04-02"), "06:00");
  assert.ok(call);
  const result = computeTurnaround({ previousWrapAt: wrap, nextCallAt: call });
  assert.equal(result.hours, 7);
  assert.equal(result.severity, "red");
  assert.equal(result.violation, true);
});

test("an hour or less short is tight, and a full rest is green", () => {
  const wrap = new Date("2026-04-01T20:30:00");
  const tight = parseCallTimeOnDate(day("2026-04-02"), "6:00 AM");
  assert.ok(tight);
  assert.equal(computeTurnaround({ previousWrapAt: wrap, nextCallAt: tight }).severity, "yellow");
  const rested = parseCallTimeOnDate(day("2026-04-02"), "7:00 AM");
  assert.ok(rested);
  assert.equal(computeTurnaround({ previousWrapAt: wrap, nextCallAt: rested }).severity, "green");
});

test("the call time parser accepts what a call sheet actually carries", () => {
  const shoot = day("2026-04-02");
  assert.equal(parseCallTimeOnDate(shoot, "18:00")?.getHours(), 18);
  assert.equal(parseCallTimeOnDate(shoot, "6:00 PM")?.getHours(), 18);
  assert.equal(parseCallTimeOnDate(shoot, "6:00 pm")?.getHours(), 18);
  assert.equal(parseCallTimeOnDate(shoot, " 06:30 ")?.getMinutes(), 30);
  // Midnight and noon are the two the am/pm arithmetic gets wrong if written
  // carelessly, so pin both.
  assert.equal(parseCallTimeOnDate(shoot, "12:00 AM")?.getHours(), 0);
  assert.equal(parseCallTimeOnDate(shoot, "12:00 PM")?.getHours(), 12);
  for (const junk of ["", "6am", "6 PM", "dawn", "0600"]) {
    assert.equal(parseCallTimeOnDate(shoot, junk), null, junk);
  }
});

test("no next day and an unreadable call time are told apart", () => {
  const badge = read(BADGE);
  assert.match(badge, /No later call sheet on this project/);
  assert.match(badge, /no readable call time/);
  // It names the sheet by date so the producer knows which one to open. It
  // must NOT echo the stored string: that would put an unformatted time on
  // screen, which tests/platform/call-sheet-time-format.ts forbids.
  assert.match(badge, /nextCallSheet\.shootDate\.toLocaleDateString/);
  assert.doesNotMatch(badge.slice(badge.indexOf("no readable call time") - 400), /\$\{[^}]*callTime/);
});

test("one parser, so the two badges on this page cannot disagree", () => {
  for (const file of [BADGE, MEAL, PAGE]) {
    assert.match(read(file), /from "@\/lib\/call-time"/, file);
    assert.doesNotMatch(read(file), /function parseCallTimeOnDate/, file);
  }
});

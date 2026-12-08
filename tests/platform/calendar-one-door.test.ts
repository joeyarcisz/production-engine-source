import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const calendar = readFileSync("app/app/production/calendar/CalendarPageClient.tsx", "utf8");

/**
 * The Calendar header carried "Add to my calendar", "Sources" and "+ New
 * Event" side by side, and the fourth route in, a shoot day, was a footnote.
 * Everything that puts something ON the grid is a row on one sheet. Sending
 * the calendar out to a phone is a different verb and stays as Subscribe.
 */

test("the header has one add button and no separate New Event or Sources button", () => {
  assert.match(calendar, /onClick=\{\(\) => setAddOpen\(true\)\}/);
  // As rendered button text; the comments in the file still name the old label.
  assert.doesNotMatch(calendar, />\s*\+ New Event\s*</);
  // The panel keeps its own "Active Sources (n)" heading; only the header button went.
  assert.doesNotMatch(calendar, />\s*Sources \(\{feeds\.length\}\)/);
});

test("the sheet reaches all three ways onto the grid", () => {
  const sheet = calendar.slice(calendar.indexOf('title="Add to calendar"'));
  assert.match(sheet, /setPanel\(\{ kind: "new" \}\)/);
  assert.match(sheet, /href="\/app\/production\/projects"/);
  assert.match(sheet, /setPanel\(\{ kind: "sources" \}\)/);
});

test("sending the calendar out keeps its own control", () => {
  assert.match(calendar, /setPanel\(\{ kind: "subscribe" \}\)/);
});

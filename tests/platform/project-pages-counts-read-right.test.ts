import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const DIR = "app/app/production/projects/[id]";

// A live sweep of the example projects read "1 TRAVELERS", "1 GAPS",
// "1 ACTIONS NEEDED" and "OPEN DPR (2026-09-25)". Counts agree with their noun,
// and the Shoot page shows a date the way every other project page does.

test("travel counts agree with their noun", () => {
  const tsx = read(`${DIR}/tabs/TravelTab.tsx`);
  assert.match(tsx, /counts\.travelers === 1 \? "Traveler" : "Travelers"/);
  assert.match(tsx, /counts\.flights === 1 \? "Flight" : "Flights"/);
  assert.match(tsx, /counts\.lodgingNights === 1 \? "Hotel night" : "Hotel nights"/);
  assert.match(tsx, /counts\.gaps === 1 \? "Gap" : "Gaps"/);
  assert.match(tsx, /counts\.gaps === 1 \? "gap" : "gaps"/);
  assert.doesNotMatch(tsx, /<\/span> Travelers<\/span>/);
});

test("one open action reads as one", () => {
  assert.match(read(`${DIR}/tabs/TasksTab.tsx`), /liveCount === 1 \? "action needed" : "actions needed"/);
});

test("the Shoot page links its DPR with a readable date", () => {
  const tsx = read(`${DIR}/shoot/page.tsx`);
  assert.match(tsx, /Open DPR \(\{formatAdminDate\(featuredDpr\.shootDate\)\}\)/);
  assert.doesNotMatch(tsx, /formatAdminDateIso/);
});

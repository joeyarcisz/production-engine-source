import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  lodgingCostCents,
  lodgingNights,
  parseCostCents,
  parseDateOnlyUTC,
} from "@/lib/travel";

/**
 * TravelBooking has `costCents`, LodgingBooking has `nightlyRateCents` and
 * `totalCostCents`, all three carry a `currency`, and the cross-project
 * roll-up at /app/pre-pro/travel renders a Cost column. Its empty state told
 * the producer "the confirmation numbers and costs you record there roll up
 * here across every project so you can see the whole week at once."
 *
 * There was nowhere to record a cost. The Travel tab's form had carrier,
 * confirmation, hotel, address and dates; the API accepted none of the money
 * columns on create or update; `nightlyRateCents` appeared nowhere in the
 * source at all. Every Cost cell on that page was blank and always would be,
 * and the sentence explaining where the numbers came from is why nobody
 * looked.
 */

const API = "app/api/production/projects/[id]/travel/route.ts";
const PATCH = "app/api/production/projects/[id]/travel/[recordId]/route.ts";
const TAB = "app/app/production/projects/[id]/tabs/TravelTab.tsx";
const ROLLUP = "app/app/pre-pro/travel/page.tsx";
/** Source with comments removed, for assertions about what the code does. */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

test("an amount becomes integer cents and blank stays unrecorded", () => {
  assert.equal(parseCostCents("189"), 18_900);
  assert.equal(parseCostCents("189.50"), 18_950);
  assert.equal(parseCostCents("$1,240.50"), 124_050);
  assert.equal(parseCostCents(189.5), 18_950);
  // Unrecorded is not zero: a hotel with no rate typed is unknown, a hotel
  // that cost nothing is a comp, and the roll-up must not print $0.00 for the
  // first one.
  assert.equal(parseCostCents(""), null);
  assert.equal(parseCostCents("   "), null);
  assert.equal(parseCostCents(null), null);
  assert.equal(parseCostCents(undefined), null);
  assert.equal(parseCostCents(0), 0);
  // A typo throws, so the route answers 400 instead of saving a null that
  // looks exactly like a cost nobody entered.
  assert.throws(() => parseCostCents("1,2OO"));
  assert.throws(() => parseCostCents("free"));
});

test("nights are whole and a same-day stay is not a night", () => {
  const at = (day: string) => parseDateOnlyUTC(day)!;
  assert.equal(lodgingNights(at("2026-08-10"), at("2026-08-13")), 3);
  assert.equal(lodgingNights(at("2026-08-10"), at("2026-08-11")), 1);
  assert.equal(lodgingNights(at("2026-08-10"), at("2026-08-10")), null);
  // Check-out before check-in is bad data, not a negative stay.
  assert.equal(lodgingNights(at("2026-08-13"), at("2026-08-10")), null);
  assert.equal(lodgingNights(null, at("2026-08-13")), null);
  assert.equal(lodgingNights(at("2026-08-10"), null), null);
  // Across a US daylight-saving boundary. Both ends are stamped noon UTC, so
  // the 23-hour local day cannot round a night away.
  assert.equal(lodgingNights(at("2026-11-01"), at("2026-11-04")), 3);
  assert.equal(lodgingNights(at("2026-03-07"), at("2026-03-09")), 2);
});

test("a total the producer typed always beats the arithmetic", () => {
  const stay = {
    checkIn: parseDateOnlyUTC("2026-08-10"),
    checkOut: parseDateOnlyUTC("2026-08-13"),
  };
  // The folio carries taxes, resort fees, and the night the rate changed.
  assert.deepEqual(
    lodgingCostCents({ ...stay, nightlyRateCents: 18_900, totalCostCents: 62_431 }),
    { cents: 62_431, derived: false },
  );
  assert.deepEqual(
    lodgingCostCents({ ...stay, nightlyRateCents: 18_900, totalCostCents: null }),
    { cents: 56_700, derived: true },
  );
  // A comped stay is a real total and must not fall through to the rate.
  assert.deepEqual(
    lodgingCostCents({ ...stay, nightlyRateCents: 18_900, totalCostCents: 0 }),
    { cents: 0, derived: false },
  );
  // Nothing to work from stays blank rather than reading as free.
  assert.deepEqual(
    lodgingCostCents({ ...stay, nightlyRateCents: null, totalCostCents: null }),
    { cents: null, derived: false },
  );
  assert.deepEqual(
    lodgingCostCents({
      nightlyRateCents: 18_900,
      totalCostCents: null,
      checkIn: null,
      checkOut: null,
    }),
    { cents: null, derived: false },
  );
});

test("the derived total is never written back to the row", () => {
  // Storing it would turn a convenience into a number the producer never
  // typed, and the next edit would show it as if they had.
  const create = code(API);
  assert.doesNotMatch(create, /totalCostCents:\s*lodgingCostCents/);
  assert.doesNotMatch(create, /totalCostCents:\s*mulCents/);
  assert.match(create, /nightlyRateCents: nightlyRate/);
  assert.match(create, /totalCostCents: totalCost/);
  const tab = code(TAB);
  // The edit form seeds from the stored column, not the derived value.
  assert.match(tab, /totalCost: centsToInput\(l\.totalCostCents\)/);
  assert.doesNotMatch(tab, /totalCost: centsToInput\(lodgingCostCents/);
});

test("both write paths accept cost and refuse a typo", () => {
  for (const [label, source] of [
    ["create", code(API)],
    ["update", code(PATCH)],
  ] as const) {
    assert.match(source, /parseCostCents/, label);
    assert.match(source, /status: 400/, label);
    assert.match(source, /Cost must be an amount/, label);
  }
  // PATCH only touches a column the request actually named, so saving the
  // dates does not blank a cost recorded earlier.
  const patch = code(PATCH);
  assert.match(patch, /if \("cost" in body\) data\.costCents = cost\.cost;/);
  assert.match(patch, /if \("nightlyRate" in body\) data\.nightlyRateCents/);
  assert.match(patch, /if \("totalCost" in body\) data\.totalCostCents/);
});

test("what was written can be read back", () => {
  // The GET is what the tab renders from. A column written and not returned is
  // the same defect one step later.
  const source = code(API);
  assert.match(source, /costCents: t\.costCents/);
  assert.match(source, /nightlyRateCents: l\.nightlyRateCents/);
  assert.match(source, /totalCostCents: l\.totalCostCents/);
  assert.equal(source.split("currency:").length - 1, 2, "both record types carry it");
});

test("the producer has somewhere to type each amount", () => {
  const tab = readFileSync(TAB, "utf8");
  assert.match(tab, /set\("cost", e\.target\.value\)/);
  assert.match(tab, /set\("nightlyRate", e\.target\.value\)/);
  assert.match(tab, /set\("totalCost", e\.target\.value\)/);
  // And can see the arithmetic before deciding whether to override it.
  assert.match(tab, /derivedTotalHint/);
});

test("money is formatted through the sanctioned helper on every surface", () => {
  for (const path of [TAB, ROLLUP]) {
    const source = code(path);
    assert.match(source, /formatCents\(/, path);
    // The 100x class: cents handed straight to a currency formatter.
    assert.doesNotMatch(source, /toLocaleString\("en-US", \{ style: "currency"/, path);
  }
});

test("the roll-up honours the same total rule the tab does", () => {
  const rollup = code(ROLLUP);
  assert.match(rollup, /lodgingCostCents\(/);
  // Reading totalCostCents alone is what left every nightly-rate-only stay
  // blank under a column the page's own copy promised to fill.
  assert.doesNotMatch(rollup, /fmtCost\(booking\.totalCostCents/);
  const copy = readFileSync(ROLLUP, "utf8");
  assert.match(copy, /costs you record there roll up here/);
});

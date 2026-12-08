/**
 * Pricing one crew member's shoot day from their timecard and their
 * crew-line terms (lib/timecard-pay.ts). Every check works in integer
 * minutes, tenths and cents so there is nothing for floating point to drift.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { parseClockTime, priceTimecardDay, type TimecardPayResult } from "../../lib/timecard-pay";

function ok(result: ReturnType<typeof priceTimecardDay>): TimecardPayResult {
  assert.ok(!("error" in result), `expected a priced result, got error: ${"error" in result ? result.error : ""}`);
  return result as TimecardPayResult;
}

test("parseClockTime accepts valid 24-hour times", () => {
  assert.equal(parseClockTime("00:00"), 0);
  assert.equal(parseClockTime("09:30"), 570);
  assert.equal(parseClockTime("23:59"), 1439);
});

test("parseClockTime rejects malformed times", () => {
  assert.equal(parseClockTime("24:00"), null);
  assert.equal(parseClockTime("9:30"), null);
  assert.equal(parseClockTime("09:60"), null);
  assert.equal(parseClockTime("not-a-time"), null);
  assert.equal(parseClockTime(""), null);
});

test("8 hour day pays the guaranteed day rate", () => {
  const result = ok(
    priceTimecardDay({
      callMinutes: parseClockTime("08:00")!,
      wrapMinutes: parseClockTime("16:00")!,
      dayRateCents: 85000,
      terms: {},
    }),
  );
  assert.equal(result.workedTenths, 80);
  assert.equal(result.laborCents, 85000);
  assert.equal(result.guaranteeApplied, true);
  assert.equal(result.totalCents, 85000);
});

test("10 hour day exactly meets the default guarantee", () => {
  const result = ok(
    priceTimecardDay({
      callMinutes: parseClockTime("08:00")!,
      wrapMinutes: parseClockTime("18:00")!,
      dayRateCents: 85000,
      terms: {},
    }),
  );
  assert.equal(result.workedTenths, 100);
  assert.equal(result.laborCents, 85000);
  assert.equal(result.guaranteeApplied, false);
});

test("12 hour day pays out overtime past the guarantee", () => {
  const result = ok(
    priceTimecardDay({
      callMinutes: parseClockTime("08:00")!,
      wrapMinutes: parseClockTime("20:00")!,
      dayRateCents: 85000,
      terms: {},
    }),
  );
  assert.equal(result.workedTenths, 120);
  assert.equal(result.overtimeTenths, 20);
  assert.equal(result.doubleTimeTenths, 0);
  assert.equal(result.laborCents, 110500);
});

test("14 hour day pays out double time", () => {
  const result = ok(
    priceTimecardDay({
      callMinutes: parseClockTime("08:00")!,
      wrapMinutes: parseClockTime("22:00")!,
      dayRateCents: 85000,
      terms: {},
    }),
  );
  assert.equal(result.workedTenths, 140);
  assert.equal(result.overtimeTenths, 20);
  assert.equal(result.doubleTimeTenths, 20);
  assert.equal(result.laborCents, 144500);
});

test("a 10-over-12 line pays exactly the day rate at 12 hours", () => {
  const result = ok(
    priceTimecardDay({
      callMinutes: parseClockTime("08:00")!,
      wrapMinutes: parseClockTime("20:00")!,
      dayRateCents: 85000,
      terms: { guaranteedHours: 12, overtimeAfterHours: 10 },
    }),
  );
  assert.equal(result.workedTenths, 120);
  assert.equal(result.laborCents, 85000);
  assert.equal(result.guaranteeApplied, false);
});

test("a wrap past midnight is priced as the next day", () => {
  const result = ok(
    priceTimecardDay({
      callMinutes: parseClockTime("18:00")!,
      wrapMinutes: parseClockTime("04:00")!,
      dayRateCents: 85000,
      terms: {},
    }),
  );
  assert.equal(result.workedTenths, 100);
  assert.equal(result.laborCents, 85000);
});

test("an unpaid meal is subtracted from worked time", () => {
  const result = ok(
    priceTimecardDay({
      callMinutes: parseClockTime("08:00")!,
      wrapMinutes: parseClockTime("18:00")!,
      mealOutMinutes: parseClockTime("12:00")!,
      mealInMinutes: parseClockTime("12:30")!,
      dayRateCents: 85000,
      terms: {},
    }),
  );
  // 10 scheduled hours minus a 30 minute meal is 9.5 worked hours.
  assert.equal(result.workedTenths, 95);
  assert.equal(result.guaranteeApplied, true);
  assert.equal(result.laborCents, 85000);
});

test("a meal that rolls past midnight is still subtracted", () => {
  const result = ok(
    priceTimecardDay({
      callMinutes: parseClockTime("20:00")!,
      wrapMinutes: parseClockTime("06:00")!,
      mealOutMinutes: parseClockTime("00:00")!,
      mealInMinutes: parseClockTime("00:30")!,
      dayRateCents: 85000,
      terms: {},
    }),
  );
  assert.equal(result.workedTenths, 95);
});

test("worked minutes round up to the next 6 minute mark", () => {
  const oneMinute = ok(
    priceTimecardDay({
      callMinutes: 0,
      wrapMinutes: 1,
      dayRateCents: 85000,
      terms: {},
    }),
  );
  assert.equal(oneMinute.workedTenths, 1);

  const sixMinutes = ok(
    priceTimecardDay({
      callMinutes: 0,
      wrapMinutes: 6,
      dayRateCents: 85000,
      terms: {},
    }),
  );
  assert.equal(sixMinutes.workedTenths, 1);

  const sixtyOneMinutes = ok(
    priceTimecardDay({
      callMinutes: 0,
      wrapMinutes: 61,
      dayRateCents: 85000,
      terms: {},
    }),
  );
  assert.equal(sixtyOneMinutes.workedTenths, 11);

  const zeroMinutes = ok(
    priceTimecardDay({
      callMinutes: 480,
      wrapMinutes: 480,
      dayRateCents: 85000,
      terms: {},
    }),
  );
  // Wrap at or before call rolls to the next day, so this is a full 24 hours.
  assert.equal(zeroMinutes.workedTenths, 240);
});

test("a meal start without an end is an error", () => {
  const result = priceTimecardDay({
    callMinutes: parseClockTime("08:00")!,
    wrapMinutes: parseClockTime("18:00")!,
    mealOutMinutes: parseClockTime("12:00")!,
    dayRateCents: 85000,
    terms: {},
  });
  assert.ok("error" in result);
});

test("a meal end before the meal start is an error", () => {
  const result = priceTimecardDay({
    callMinutes: parseClockTime("08:00")!,
    wrapMinutes: parseClockTime("18:00")!,
    mealOutMinutes: parseClockTime("13:00")!,
    mealInMinutes: parseClockTime("12:30")!,
    dayRateCents: 85000,
    terms: {},
  });
  assert.ok("error" in result);
});

test("a meal outside call to wrap is an error", () => {
  const result = priceTimecardDay({
    callMinutes: parseClockTime("08:00")!,
    wrapMinutes: parseClockTime("18:00")!,
    mealOutMinutes: parseClockTime("19:00")!,
    mealInMinutes: parseClockTime("19:30")!,
    dayRateCents: 85000,
    terms: {},
  });
  assert.ok("error" in result);
});

test("call and wrap at the same clock time is a full 24 hour day, not an error", () => {
  // Minute-of-day inputs cap at 1439, so wrap rolling to the next day can
  // reach exactly 24 hours but never exceed it; the >24h guard in
  // priceTimecardDay is defensive for callers that build minutes differently.
  const result = ok(
    priceTimecardDay({
      callMinutes: parseClockTime("08:00")!,
      wrapMinutes: parseClockTime("08:00")!,
      dayRateCents: 85000,
      terms: {},
    }),
  );
  assert.equal(result.workedTenths, 240);
});

test("kit fee, per diem and mileage are added on top of labor", () => {
  const result = ok(
    priceTimecardDay({
      callMinutes: parseClockTime("08:00")!,
      wrapMinutes: parseClockTime("16:00")!,
      dayRateCents: 85000,
      kitFeeCents: 15000,
      terms: { perDiemCents: 5000, mileageRateCents: 65 },
      miles: 42.5,
    }),
  );
  assert.equal(result.kitCents, 15000);
  assert.equal(result.perDiemCents, 5000);
  // 42.5 miles at 65 cents rounds 2762.5 up to 2763.
  assert.equal(result.mileageCents, 2763);
  assert.equal(result.totalCents, 85000 + 15000 + 5000 + 2763);
});

test("mileage is zero when miles or a mileage rate is missing", () => {
  const noRate = ok(
    priceTimecardDay({
      callMinutes: parseClockTime("08:00")!,
      wrapMinutes: parseClockTime("16:00")!,
      dayRateCents: 85000,
      terms: {},
      miles: 10,
    }),
  );
  assert.equal(noRate.mileageCents, 0);

  const noMiles = ok(
    priceTimecardDay({
      callMinutes: parseClockTime("08:00")!,
      wrapMinutes: parseClockTime("16:00")!,
      dayRateCents: 85000,
      terms: { mileageRateCents: 65 },
    }),
  );
  assert.equal(noMiles.mileageCents, 0);
});

test("meal penalties are off until a line sets an amount", () => {
  const r = priceTimecardDay({ callMinutes: 360, wrapMinutes: 1140, dayRateCents: 100000, terms: {} });
  assert.ok(!("error" in r));
  assert.equal(r.mealPenaltyCount, 0);
  assert.equal(r.mealPenaltyCents, 0);
});

test("each half hour, or part of one, past the meal limit in a span owes one penalty", () => {
  const terms = { mealPenaltyCents: 2500 };
  // 06:00 call, meal 12:00 to 12:30: first span is exactly 6 hours, no penalty.
  const onTime = priceTimecardDay({ callMinutes: 360, mealOutMinutes: 720, mealInMinutes: 750, wrapMinutes: 1110, dayRateCents: 100000, terms });
  assert.ok(!("error" in onTime));
  assert.equal(onTime.mealPenaltyCount, 0);
  // Meal at 13:10: 70 minutes late is three half hours (30, 30, 10).
  const late = priceTimecardDay({ callMinutes: 360, mealOutMinutes: 790, mealInMinutes: 820, wrapMinutes: 1110, dayRateCents: 100000, terms });
  assert.ok(!("error" in late));
  assert.equal(late.mealPenaltyCount, 3);
  assert.equal(late.mealPenaltyCents, 7500);
  assert.equal(late.totalCents, late.laborCents + 7500);
  // No meal at all on a 13-hour day: 7 hours past the limit is 14 half hours.
  const none = priceTimecardDay({ callMinutes: 360, wrapMinutes: 1140, dayRateCents: 100000, terms });
  assert.ok(!("error" in none));
  assert.equal(none.mealPenaltyCount, 14);
  // The second span counts too: meal 12:00 to 12:30, wrap 19:00 is 6.5 hours after.
  const second = priceTimecardDay({ callMinutes: 360, mealOutMinutes: 720, mealInMinutes: 750, wrapMinutes: 1140, dayRateCents: 100000, terms });
  assert.ok(!("error" in second));
  assert.equal(second.mealPenaltyCount, 1);
  // A line can move the limit.
  const five = priceTimecardDay({ callMinutes: 360, mealOutMinutes: 720, mealInMinutes: 750, wrapMinutes: 1110, dayRateCents: 100000, terms: { ...terms, mealPenaltyAfterHours: 5 } });
  assert.ok(!("error" in five));
  assert.equal(five.mealPenaltyCount, 2 + 2);
});

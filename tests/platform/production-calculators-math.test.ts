import assert from "node:assert/strict";
import test from "node:test";

import {
  CALIFORNIA_DAILY_OVERTIME,
  NO_DAILY_OVERTIME,
  calculateCrewCost,
  calculateMealPenalties,
  calculateOvertime,
  californiaMealPremium,
  contractPenalty,
  contractPenaltyTotal,
  formatClock,
  halfHoursLate,
  hourlyFromDayRate,
  parseClock,
  splitHours,
} from "@/lib/production-calculators/math";

function close(actual: number, expected: number, label?: string) {
  assert.ok(Math.abs(actual - expected) < 0.005, `${label ?? ""} ${actual} is not ${expected}`);
}

// ─── Overtime ──────────────────────────────────────────────

test("California daily overtime splits a day into its three bands", () => {
  assert.deepEqual(splitHours(6, CALIFORNIA_DAILY_OVERTIME), { straight: 6, timeAndHalf: 0, doubleTime: 0 });
  assert.deepEqual(splitHours(8, CALIFORNIA_DAILY_OVERTIME), { straight: 8, timeAndHalf: 0, doubleTime: 0 });
  assert.deepEqual(splitHours(12, CALIFORNIA_DAILY_OVERTIME), { straight: 8, timeAndHalf: 4, doubleTime: 0 });
  assert.deepEqual(splitHours(14.5, CALIFORNIA_DAILY_OVERTIME), { straight: 8, timeAndHalf: 4, doubleTime: 2.5 });
});

test("with no daily rule every hour is straight time", () => {
  assert.deepEqual(splitHours(14, NO_DAILY_OVERTIME), { straight: 14, timeAndHalf: 0, doubleTime: 0 });
});

test("a custom rule with time and a half only never reaches double time", () => {
  assert.deepEqual(splitHours(15, { timeAndHalfAfter: 10, doubleTimeAfter: null }), {
    straight: 10,
    timeAndHalf: 5,
    doubleTime: 0,
  });
});

test("a 12-hour day rate under California bands divides by 14, the DGA arithmetic", () => {
  close(hourlyFromDayRate(1400, 12, CALIFORNIA_DAILY_OVERTIME), 100);
  const twelve = calculateOvertime({
    rateType: "day",
    rate: 1400,
    hoursCovered: 12,
    hoursWorked: 12,
    rule: CALIFORNIA_DAILY_OVERTIME,
  });
  assert.ok(twelve.ok);
  close(twelve.value.total, 1400, "12 hours pays the day rate");
  close(twelve.value.overDayRate, 0);

  const fourteen = calculateOvertime({
    rateType: "day",
    rate: 1400,
    hoursCovered: 12,
    hoursWorked: 14,
    rule: CALIFORNIA_DAILY_OVERTIME,
  });
  assert.ok(fourteen.ok);
  close(fourteen.value.pay.straight, 800);
  close(fourteen.value.pay.timeAndHalf, 600);
  close(fourteen.value.pay.doubleTime, 400);
  close(fourteen.value.total, 1800, "two hours of double time on top");
  close(fourteen.value.overDayRate, 400);
});

test("a 10-hour day rate divides by 11 and pays the guarantee on a short day", () => {
  close(hourlyFromDayRate(660, 10, CALIFORNIA_DAILY_OVERTIME), 60);
  const short = calculateOvertime({
    rateType: "day",
    rate: 660,
    hoursCovered: 10,
    hoursWorked: 7,
    rule: CALIFORNIA_DAILY_OVERTIME,
  });
  assert.ok(short.ok);
  assert.equal(short.value.guaranteeApplied, true);
  close(short.value.total, 660, "the day rate is the floor");

  const long = calculateOvertime({
    rateType: "day",
    rate: 660,
    hoursCovered: 10,
    hoursWorked: 13,
    rule: CALIFORNIA_DAILY_OVERTIME,
  });
  assert.ok(long.ok);
  assert.equal(long.value.guaranteeApplied, false);
  // 8 x 60 + 4 x 90 + 1 x 120
  close(long.value.total, 960);
});

test("an hourly rate pays exactly the hours in each band, with no floor", () => {
  const result = calculateOvertime({
    rateType: "hour",
    rate: 40,
    hoursCovered: 0,
    hoursWorked: 13,
    rule: CALIFORNIA_DAILY_OVERTIME,
  });
  assert.ok(result.ok);
  close(result.value.hourlyRate, 40);
  // 8 x 40 + 4 x 60 + 1 x 80
  close(result.value.total, 640);
  assert.equal(result.value.guaranteeApplied, false);
});

test("overtime input errors name the field and say what to enter", () => {
  const base = {
    rateType: "day" as const,
    rate: 600,
    hoursCovered: 10,
    hoursWorked: 12,
    rule: CALIFORNIA_DAILY_OVERTIME,
  };
  const cases: Array<[Partial<typeof base>, string]> = [
    [{ rate: 0 }, "rate"],
    [{ rate: Number.NaN }, "rate"],
    [{ hoursWorked: 0 }, "hoursWorked"],
    [{ hoursWorked: 25 }, "hoursWorked"],
    [{ hoursCovered: 0 }, "hoursCovered"],
    [{ rule: { timeAndHalfAfter: 12, doubleTimeAfter: 10 } } as Partial<typeof base>, "doubleTimeAfter"],
    [{ rule: { timeAndHalfAfter: 0, doubleTimeAfter: null } } as Partial<typeof base>, "timeAndHalfAfter"],
  ];
  for (const [change, field] of cases) {
    const result = calculateOvertime({ ...base, ...change });
    assert.equal(result.ok, false, JSON.stringify(change));
    if (!result.ok) {
      assert.equal(result.field, field);
      assert.ok(result.message.length > 10);
    }
  }
});

// ─── Meal penalties ────────────────────────────────────────

test("clock times parse to minutes after midnight, and bad times do not", () => {
  assert.equal(parseClock("07:00"), 420);
  assert.equal(parseClock("23:59"), 1439);
  assert.equal(parseClock("00:00"), 0);
  assert.equal(parseClock("24:00"), null);
  assert.equal(parseClock("7am"), null);
  assert.equal(parseClock(""), null);
  assert.equal(formatClock(13 * 60 + 45), "1:45 PM");
  assert.equal(formatClock(24 * 60 + 30), "12:30 AM");
});

test("a late meal counts each half hour or part of one", () => {
  assert.equal(halfHoursLate(0), 0);
  assert.equal(halfHoursLate(1), 1);
  assert.equal(halfHoursLate(30), 1);
  assert.equal(halfHoursLate(31), 2);
  assert.equal(halfHoursLate(95), 4);
});

test("a contract schedule escalates by half hour", () => {
  const schedule = { firstHalfHour: 10, secondHalfHour: 15, eachAfter: 20 };
  assert.equal(contractPenalty(0, schedule), 0);
  assert.equal(contractPenalty(1, schedule), 10);
  assert.equal(contractPenalty(2, schedule), 25);
  assert.equal(contractPenalty(4, schedule), 65);
});

test("a meal inside six hours owes nothing", () => {
  const result = calculateMealPenalties({
    call: "07:00",
    wrap: "19:00",
    meals: [{ start: "12:30", end: "13:00" }],
  });
  assert.ok(result.ok);
  assert.equal(result.value.periods.length, 1, "six hours from 13:00 is 19:00, so no second meal is due");
  assert.equal(result.value.periods[0].minutesLate, 0);
  assert.equal(result.value.anyLate, false);
});

test("a first meal 45 minutes late is two half hours, and the second meal clock starts when it ends", () => {
  const result = calculateMealPenalties({
    call: "07:00",
    wrap: "21:00",
    meals: [{ start: "13:45", end: "14:15" }],
  });
  assert.ok(result.ok);
  const [first, second] = result.value.periods;
  assert.equal(first.due, 13 * 60, "due six hours after a 7:00 call");
  assert.equal(first.minutesLate, 45);
  assert.equal(first.halfHours, 2);
  // Second meal due six hours after 14:15, at 20:15. Wrap at 21:00 with no
  // second meal is 45 minutes late.
  assert.equal(second.due, 20 * 60 + 15);
  assert.equal(second.mealStart, null);
  assert.equal(second.minutesLate, 45);
  assert.equal(result.value.totalHalfHours, 4);

  // Two late periods, one California premium for the day.
  assert.equal(californiaMealPremium(result.value, 48), 48);
  // A contract schedule applies to each late period, for each person.
  const schedule = { firstHalfHour: 10, secondHalfHour: 15, eachAfter: 20 };
  assert.equal(contractPenaltyTotal(result.value, schedule, 3), (25 + 25) * 3);
});

test("no late meal owes no California premium", () => {
  const result = calculateMealPenalties({ call: "07:00", wrap: "18:00", meals: [{ start: "12:00", end: "12:30" }] });
  assert.ok(result.ok);
  assert.equal(californiaMealPremium(result.value, 48), 0);
});

test("a night shift crossing midnight keeps its order", () => {
  const result = calculateMealPenalties({
    call: "18:00",
    wrap: "06:00",
    meals: [{ start: "00:30", end: "01:00" }],
  });
  assert.ok(result.ok);
  assert.equal(result.value.periods[0].due, 24 * 60, "due at midnight");
  assert.equal(result.value.periods[0].minutesLate, 30, "taken at 00:30");
  assert.equal(result.value.periods.length, 1, "wrap at 06:00 is inside six hours of 01:00");
});

test("a break shorter than 30 minutes is not a meal period, so the clock keeps running", () => {
  const result = calculateMealPenalties({
    call: "07:00",
    wrap: "16:00",
    meals: [{ start: "12:00", end: "12:20" }],
  });
  assert.ok(result.ok);
  assert.deepEqual(result.value.shortBreaks, [0]);
  assert.equal(result.value.periods.length, 1);
  assert.equal(result.value.periods[0].mealStart, null);
  // Due at 13:00, never met, wrap at 16:00.
  assert.equal(result.value.periods[0].minutesLate, 180);
});

test("a day with no meal and a wrap inside six hours owes nothing", () => {
  const result = calculateMealPenalties({ call: "08:00", wrap: "13:30", meals: [] });
  assert.ok(result.ok);
  assert.equal(result.value.periods.length, 0);
  assert.equal(result.value.anyLate, false);
});

test("meal times out of order are rejected with the field to fix", () => {
  const cases: Array<[Parameters<typeof calculateMealPenalties>[0], string]> = [
    [{ call: "", wrap: "18:00", meals: [] }, "call"],
    [{ call: "07:00", wrap: "07:00", meals: [] }, "wrap"],
    [{ call: "07:00", wrap: "18:00", meals: [{ start: "13:00", end: "12:30" }] }, "meal-0-end"],
    [
      {
        call: "07:00",
        wrap: "18:00",
        meals: [
          { start: "12:00", end: "12:30" },
          { start: "12:15", end: "13:00" },
        ],
      },
      "meal-1-start",
    ],
    [{ call: "07:00", wrap: "12:00", meals: [{ start: "12:30", end: "13:00" }] }, "wrap"],
  ];
  for (const [input, field] of cases) {
    const result = calculateMealPenalties(input);
    assert.equal(result.ok, false, JSON.stringify(input));
    if (!result.ok) assert.equal(result.field, field, JSON.stringify(input));
  }
});

// ─── Crew cost ─────────────────────────────────────────────

test("crew cost multiplies people, rate and days, then adds fringe", () => {
  const result = calculateCrewCost(
    [
      { position: "Gaffer", people: 1, dayRate: 700, days: 2 },
      { position: "Grip", people: 2, dayRate: 500, days: 2 },
    ],
    20,
  );
  assert.ok(result.ok);
  assert.deepEqual(
    result.value.lines.map((line) => line.subtotal),
    [1400, 2000],
  );
  assert.equal(result.value.labor, 3400);
  close(result.value.fringe, 680);
  close(result.value.total, 4080);
  assert.equal(result.value.personDays, 6);
});

test("crew cost rejects bad rows and fringe with the field to fix", () => {
  const bad = calculateCrewCost([{ position: "Gaffer", people: 1, dayRate: -5, days: 1 }], 0);
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.field, "line-0-dayRate");
  const noLines = calculateCrewCost([], 10);
  assert.equal(noLines.ok, false);
  const fringe = calculateCrewCost([{ position: "Gaffer", people: 1, dayRate: 500, days: 1 }], 120);
  assert.equal(fringe.ok, false);
  if (!fringe.ok) assert.equal(fringe.field, "fringe");
});

/**
 * The arithmetic behind the free crew calculators at
 * /production-resources/calculators. Pure functions only: no React, no data,
 * no rates. Readers type every rate and penalty amount themselves, and the
 * rule presets cite their public sources in ./index.ts.
 *
 * Every function that takes reader input returns a Result. A failure names the
 * form field to fix and says what to enter, so the page can put the message
 * next to that field instead of showing a blank total.
 */

export type CalculatorResult<T> = { ok: true; value: T } | { ok: false; field: string; message: string };

function fail(field: string, message: string): { ok: false; field: string; message: string } {
  return { ok: false, field, message };
}

function isPositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

// ─── Overtime ──────────────────────────────────────────────

/** Hours in a workday after which each premium starts. Null means never. */
export interface OvertimeRule {
  timeAndHalfAfter: number | null;
  doubleTimeAfter: number | null;
}

/** IWC Wage Order 12, section 3(A): 1.5x after 8 hours, 2x after 12, in a workday. */
export const CALIFORNIA_DAILY_OVERTIME: OvertimeRule = { timeAndHalfAfter: 8, doubleTimeAfter: 12 };

/** Every hour of the day at the straight rate. */
export const NO_DAILY_OVERTIME: OvertimeRule = { timeAndHalfAfter: null, doubleTimeAfter: null };

export interface HourBands {
  straight: number;
  timeAndHalf: number;
  doubleTime: number;
}

/** Sort a day's hours into straight time, time and a half, and double time. */
export function splitHours(hours: number, rule: OvertimeRule): HourBands {
  const timeAndHalfAfter = rule.timeAndHalfAfter ?? Number.POSITIVE_INFINITY;
  const doubleTimeAfter = rule.doubleTimeAfter ?? Number.POSITIVE_INFINITY;
  return {
    straight: Math.min(hours, timeAndHalfAfter, doubleTimeAfter),
    timeAndHalf: Math.max(0, Math.min(hours, doubleTimeAfter) - timeAndHalfAfter),
    doubleTime: Math.max(0, hours - doubleTimeAfter),
  };
}

function weightedHours(bands: HourBands): number {
  return bands.straight + 1.5 * bands.timeAndHalf + 2 * bands.doubleTime;
}

/**
 * The hourly rate a day rate implies when the day rate covers a set number of
 * hours with their overtime built in. A 12-hour day under California's daily
 * bands is 8 straight hours plus 4 at time and a half, so the day rate divides
 * by 8 + 4 x 1.5 = 14.
 */
export function hourlyFromDayRate(dayRate: number, hoursCovered: number, rule: OvertimeRule): number {
  return dayRate / weightedHours(splitHours(hoursCovered, rule));
}

export interface OvertimeInput {
  rateType: "day" | "hour";
  rate: number;
  /** Hours the day rate covers. Ignored for an hourly rate. */
  hoursCovered: number;
  hoursWorked: number;
  rule: OvertimeRule;
}

export interface OvertimeResult {
  hourlyRate: number;
  bands: HourBands;
  pay: HourBands;
  /** Pay for the hours actually worked, band by band. */
  earned: number;
  /** What the day pays. A day rate never pays less than the day rate. */
  total: number;
  /** True when a short day was paid up to the day rate. */
  guaranteeApplied: boolean;
  /** Overtime pay above the day rate. Zero for an hourly rate. */
  overDayRate: number;
}

export function validateOvertimeRule(rule: OvertimeRule): CalculatorResult<OvertimeRule> {
  const { timeAndHalfAfter, doubleTimeAfter } = rule;
  if (timeAndHalfAfter !== null && (!isPositive(timeAndHalfAfter) || timeAndHalfAfter > 24)) {
    return fail("timeAndHalfAfter", "Enter the hour time and a half starts, between 1 and 24.");
  }
  if (doubleTimeAfter !== null) {
    if (!isPositive(doubleTimeAfter) || doubleTimeAfter > 24) {
      return fail("doubleTimeAfter", "Enter the hour double time starts, between 1 and 24, or leave it blank.");
    }
    if (timeAndHalfAfter !== null && doubleTimeAfter <= timeAndHalfAfter) {
      return fail("doubleTimeAfter", "Double time has to start after time and a half does.");
    }
  }
  return { ok: true, value: rule };
}

export function calculateOvertime(input: OvertimeInput): CalculatorResult<OvertimeResult> {
  const { rateType, rate, hoursCovered, hoursWorked, rule } = input;
  if (!isPositive(rate)) {
    return fail("rate", rateType === "day" ? "Enter the day rate in dollars." : "Enter the hourly rate in dollars.");
  }
  const checkedRule = validateOvertimeRule(rule);
  if (!checkedRule.ok) return checkedRule;
  if (!isPositive(hoursWorked) || hoursWorked > 24) {
    return fail("hoursWorked", "Enter the hours worked in the day, between 0 and 24.");
  }
  if (rateType === "day" && (!Number.isFinite(hoursCovered) || hoursCovered < 1 || hoursCovered > 24)) {
    return fail("hoursCovered", "Enter the hours the day rate covers, such as 10 or 12.");
  }

  const hourlyRate = rateType === "day" ? hourlyFromDayRate(rate, hoursCovered, rule) : rate;
  const bands = splitHours(hoursWorked, rule);
  const pay: HourBands = {
    straight: bands.straight * hourlyRate,
    timeAndHalf: bands.timeAndHalf * hourlyRate * 1.5,
    doubleTime: bands.doubleTime * hourlyRate * 2,
  };
  const earned = pay.straight + pay.timeAndHalf + pay.doubleTime;

  if (rateType === "hour") {
    return {
      ok: true,
      value: { hourlyRate, bands, pay, earned, total: earned, guaranteeApplied: false, overDayRate: 0 },
    };
  }
  // A cent of tolerance keeps a full day from reading as short after the
  // division and multiplication above.
  const guaranteeApplied = earned < rate - 0.005;
  const total = Math.max(rate, earned);
  return {
    ok: true,
    value: { hourlyRate, bands, pay, earned, total, guaranteeApplied, overDayRate: Math.max(0, total - rate) },
  };
}

// ─── Meal penalties ────────────────────────────────────────

const MINUTES_PER_DAY = 24 * 60;
/** Wage Order 12, section 11: no work period of more than six hours without a meal. */
export const MEAL_WINDOW_MINUTES = 6 * 60;
/** Wage Order 12, section 11: a meal period is not less than 30 minutes. */
export const MINIMUM_MEAL_MINUTES = 30;

/** "07:30" or "7:30" to minutes after midnight. Anything else is null. */
export function parseClock(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Minutes on the shoot day's clock to "1:45 PM". Times past midnight wrap. */
export function formatClock(minutes: number): string {
  const inDay = ((Math.round(minutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours24 = Math.floor(inDay / 60);
  const mins = inDay % 60;
  const suffix = hours24 < 12 ? "AM" : "PM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(mins).padStart(2, "0")} ${suffix}`;
}

/** Each half hour late, or part of one, counts as a full half hour. */
export function halfHoursLate(minutesLate: number): number {
  return minutesLate <= 0 ? 0 : Math.ceil(minutesLate / 30);
}

/** A reader's contract penalty schedule, in dollars per person. */
export interface MealPenaltySchedule {
  firstHalfHour: number;
  secondHalfHour: number;
  eachAfter: number;
}

/** The penalty for one late meal period under an escalating schedule. */
export function contractPenalty(halfHours: number, schedule: MealPenaltySchedule): number {
  if (halfHours <= 0) return 0;
  return (
    schedule.firstHalfHour +
    (halfHours >= 2 ? schedule.secondHalfHour : 0) +
    Math.max(0, halfHours - 2) * schedule.eachAfter
  );
}

export interface MealInput {
  call: string;
  wrap: string;
  meals: Array<{ start: string; end: string }>;
}

export interface MealPeriod {
  /** 1 for the first meal period of the day. */
  number: number;
  /** When the meal was due, in minutes on the shoot day's clock (past 1440 after midnight). */
  due: number;
  /** When the counted meal started, or null when none was taken before wrap. */
  mealStart: number | null;
  mealEnd: number | null;
  minutesLate: number;
  halfHours: number;
}

export interface MealResult {
  call: number;
  wrap: number;
  periods: MealPeriod[];
  /** Index of each break shorter than 30 minutes, which does not count as a meal. */
  shortBreaks: number[];
  anyLate: boolean;
  totalHalfHours: number;
}

export function calculateMealPenalties(input: MealInput): CalculatorResult<MealResult> {
  const call = parseClock(input.call);
  if (call === null) return fail("call", "Enter the crew call time.");
  // Any time earlier than call is read as the next morning.
  const onShootClock = (minutes: number) => (minutes < call ? minutes + MINUTES_PER_DAY : minutes);

  const meals: Array<{ start: number; end: number }> = [];
  let previous = call;
  for (const [index, meal] of input.meals.entries()) {
    const start = parseClock(meal.start);
    if (start === null) return fail(`meal-${index}-start`, `Enter when meal ${index + 1} started.`);
    const end = parseClock(meal.end);
    if (end === null) return fail(`meal-${index}-end`, `Enter when meal ${index + 1} ended.`);
    const startOnClock = onShootClock(start);
    const endOnClock = onShootClock(end);
    if (startOnClock <= previous) {
      return fail(
        `meal-${index}-start`,
        index === 0
          ? "Meal 1 has to start after call."
          : `Meal ${index + 1} has to start after meal ${index} ends.`,
      );
    }
    if (endOnClock <= startOnClock) {
      return fail(`meal-${index}-end`, `Meal ${index + 1} has to end after it starts.`);
    }
    meals.push({ start: startOnClock, end: endOnClock });
    previous = endOnClock;
  }

  const wrapRaw = parseClock(input.wrap);
  if (wrapRaw === null) return fail("wrap", "Enter the wrap time.");
  const wrap = onShootClock(wrapRaw);
  if (wrap <= previous) {
    return fail("wrap", meals.length ? "Wrap has to come after the last meal ends." : "Wrap has to come after call.");
  }

  const shortBreaks: number[] = [];
  const counted: Array<{ start: number; end: number }> = [];
  meals.forEach((meal, index) => {
    if (meal.end - meal.start < MINIMUM_MEAL_MINUTES) shortBreaks.push(index);
    else counted.push(meal);
  });

  const periods: MealPeriod[] = [];
  let due = call + MEAL_WINDOW_MINUTES;
  for (const meal of counted) {
    const minutesLate = Math.max(0, meal.start - due);
    periods.push({
      number: periods.length + 1,
      due,
      mealStart: meal.start,
      mealEnd: meal.end,
      minutesLate,
      halfHours: halfHoursLate(minutesLate),
    });
    due = meal.end + MEAL_WINDOW_MINUTES;
  }
  if (due < wrap) {
    const minutesLate = wrap - due;
    periods.push({
      number: periods.length + 1,
      due,
      mealStart: null,
      mealEnd: null,
      minutesLate,
      halfHours: halfHoursLate(minutesLate),
    });
  }

  return {
    ok: true,
    value: {
      call,
      wrap,
      periods,
      shortBreaks,
      anyLate: periods.some((period) => period.minutesLate > 0),
      totalHalfHours: periods.reduce((sum, period) => sum + period.halfHours, 0),
    },
  };
}

/** A contract schedule applied to every late period, for every person on it. */
export function contractPenaltyTotal(result: MealResult, schedule: MealPenaltySchedule, people: number): number {
  return result.periods.reduce((sum, period) => sum + contractPenalty(period.halfHours, schedule), 0) * people;
}

/**
 * Wage Order 12, section 11(C): one additional hour at the regular rate for
 * each workday a meal period is not provided. One premium per day, however many
 * periods ran late.
 */
export function californiaMealPremium(result: MealResult, regularRate: number): number {
  return result.anyLate ? regularRate : 0;
}

// ─── Crew cost ─────────────────────────────────────────────

export interface CrewLineInput {
  position: string;
  people: number;
  dayRate: number;
  days: number;
}

export interface CrewLine extends CrewLineInput {
  subtotal: number;
  personDays: number;
}

export interface CrewCostResult {
  lines: CrewLine[];
  labor: number;
  fringe: number;
  total: number;
  personDays: number;
}

export function calculateCrewCost(lines: CrewLineInput[], fringePercent: number): CalculatorResult<CrewCostResult> {
  if (lines.length === 0) return fail("lines", "Add at least one position.");
  const priced: CrewLine[] = [];
  for (const [index, line] of lines.entries()) {
    if (!Number.isInteger(line.people) || line.people < 1) {
      return fail(`line-${index}-people`, "Enter how many people, as a whole number.");
    }
    if (!isPositive(line.dayRate)) {
      return fail(`line-${index}-dayRate`, "Enter the day rate in dollars.");
    }
    if (!isPositive(line.days)) {
      return fail(`line-${index}-days`, "Enter the number of days, such as 1 or 2.5.");
    }
    const personDays = line.people * line.days;
    priced.push({ ...line, personDays, subtotal: personDays * line.dayRate });
  }
  if (!Number.isFinite(fringePercent) || fringePercent < 0 || fringePercent > 100) {
    return fail("fringe", "Enter a fringe percentage from 0 to 100.");
  }
  const labor = priced.reduce((sum, line) => sum + line.subtotal, 0);
  const fringe = (labor * fringePercent) / 100;
  return {
    ok: true,
    value: {
      lines: priced,
      labor,
      fringe,
      total: labor + fringe,
      personDays: priced.reduce((sum, line) => sum + line.personDays, 0),
    },
  };
}

// ─── Display ───────────────────────────────────────────────

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function formatMoney(amount: number): string {
  return money.format(Math.round(amount * 100) / 100);
}

export function formatHours(hours: number): string {
  const rounded = Math.round(hours * 100) / 100;
  return `${rounded} ${rounded === 1 ? "hour" : "hours"}`;
}

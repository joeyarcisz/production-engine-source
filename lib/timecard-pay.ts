import { resolveDealTerms, type DealTermsColumns } from "@/lib/crew-deal-terms";

/**
 * Pricing a shoot day from a timecard: raw clock times plus the working
 * terms already resolved on the crew line (guarantee, overtime, double
 * time, per diem, mileage, kit). Every input is an integer (minutes, cents,
 * whole percents) so the math never drifts; only mileage is allowed a
 * fractional value, and that only touches the very last multiply.
 */

const CLOCK_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "HH:MM" in 24-hour time to minutes since midnight, or null if malformed. */
export function parseClockTime(value: string): number | null {
  const match = CLOCK_TIME.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours * 60 + minutes;
}

export type TimecardPayInput = {
  callMinutes: number;
  wrapMinutes: number;
  mealOutMinutes?: number | null;
  mealInMinutes?: number | null;
  dayRateCents: number;
  kitFeeCents?: number | null;
  terms: Partial<DealTermsColumns>;
  miles?: number | null;
};

export type TimecardPayResult = {
  workedTenths: number;
  straightTenths: number;
  overtimeTenths: number;
  doubleTimeTenths: number;
  laborCents: number;
  guaranteeApplied: boolean;
  kitCents: number;
  perDiemCents: number;
  mileageCents: number;
  /** Half hours worked past the meal limit, across the day's work spans. */
  mealPenaltyCount: number;
  mealPenaltyCents: number;
  totalCents: number;
};

export type TimecardPayError = { error: string };

/** Round half up on a nonnegative value. Callers only ever pass nonnegative inputs. */
function roundHalfUp(value: number): number {
  return Math.floor(value + 0.5);
}

/** Tenths of an hour, rounded up to the next 6-minute mark (0 stays 0). */
function tenthsFromMinutes(minutes: number): number {
  return Math.ceil(minutes / 6);
}

/** Straight/overtime/double-time tenths for one span of worked tenths. */
function splitTenths(
  tenths: number,
  overtimeAfterTenths: number,
  doubleTimeAfterTenths: number,
): { straight: number; overtime: number; doubleTime: number } {
  const straight = Math.min(tenths, overtimeAfterTenths);
  const overtime = Math.max(0, Math.min(tenths, doubleTimeAfterTenths) - overtimeAfterTenths);
  const doubleTime = Math.max(0, tenths - doubleTimeAfterTenths);
  return { straight, overtime, doubleTime };
}

export function priceTimecardDay(input: TimecardPayInput): TimecardPayResult | TimecardPayError {
  const { callMinutes, wrapMinutes, dayRateCents, terms, miles } = input;
  const mealOutMinutes = input.mealOutMinutes ?? null;
  const mealInMinutes = input.mealInMinutes ?? null;

  if ((mealOutMinutes == null) !== (mealInMinutes == null)) {
    return { error: "A meal break needs both a start and an end time." };
  }

  const call = callMinutes;
  // Wrap at or before call rolls to the next day.
  const wrap = wrapMinutes <= call ? wrapMinutes + 1440 : wrapMinutes;
  if (wrap - call > 1440) {
    return { error: "A shoot day cannot be longer than 24 hours." };
  }

  let mealMinutes = 0;
  // The day's work spans, split by the meal when there is one.
  let spans: number[] = [];
  if (mealOutMinutes != null && mealInMinutes != null) {
    // A meal time earlier than call is the next day, same as wrap.
    const mealOut = mealOutMinutes < call ? mealOutMinutes + 1440 : mealOutMinutes;
    const mealIn = mealInMinutes < call ? mealInMinutes + 1440 : mealInMinutes;
    if (mealOut < call || mealIn > wrap || mealIn <= mealOut) {
      return { error: "The meal break has to fall between call and wrap, with the end after the start." };
    }
    mealMinutes = mealIn - mealOut;
    spans = [mealOut - call, wrap - mealIn];
  } else {
    spans = [wrap - call];
  }

  const workedMinutes = wrap - call - mealMinutes;
  const workedTenths = tenthsFromMinutes(workedMinutes);

  const resolved = resolveDealTerms(terms);
  const overtimeAfterTenths = resolved.overtimeAfterHours * 10;
  const doubleTimeAfterTenths = resolved.doubleTimeAfterHours * 10;
  const guaranteedTenths = resolved.guaranteedHours * 10;

  const unitsFor = (tenths: number): number => {
    const split = splitTenths(tenths, overtimeAfterTenths, doubleTimeAfterTenths);
    return split.straight * 100 + split.overtime * resolved.overtimeRatePercent + split.doubleTime * resolved.doubleTimeRatePercent;
  };

  const worked = splitTenths(workedTenths, overtimeAfterTenths, doubleTimeAfterTenths);
  const workedUnits = unitsFor(workedTenths);
  const guaranteedUnits = unitsFor(guaranteedTenths);
  const guaranteeApplied = workedUnits < guaranteedUnits;
  const maxUnits = Math.max(workedUnits, guaranteedUnits);

  // BigInt keeps the day-rate multiply exact regardless of how large units gets.
  const two = BigInt(2);
  const laborNumerator = BigInt(dayRateCents) * BigInt(maxUnits) * two + BigInt(guaranteedUnits);
  const laborCents = Number(laborNumerator / (BigInt(guaranteedUnits) * two));

  // Each span that runs past the limit owes one penalty per half hour, or
  // part of one, beyond it. No amount on the line means no penalty at all.
  const limitMinutes = resolved.mealPenaltyAfterHours * 60;
  const mealPenaltyCount =
    resolved.mealPenaltyCents != null && resolved.mealPenaltyCents > 0
      ? spans.reduce((count, span) => count + Math.max(0, Math.ceil((span - limitMinutes) / 30)), 0)
      : 0;
  const mealPenaltyCents = mealPenaltyCount * (resolved.mealPenaltyCents ?? 0);

  const kitCents = input.kitFeeCents ?? 0;
  const perDiemCents = resolved.perDiemCents ?? 0;
  const mileageCents = miles != null && resolved.mileageRateCents != null ? roundHalfUp(miles * resolved.mileageRateCents) : 0;

  return {
    workedTenths,
    straightTenths: worked.straight,
    overtimeTenths: worked.overtime,
    doubleTimeTenths: worked.doubleTime,
    laborCents,
    guaranteeApplied,
    kitCents,
    perDiemCents,
    mileageCents,
    mealPenaltyCount,
    mealPenaltyCents,
    totalCents: laborCents + kitCents + perDiemCents + mileageCents + mealPenaltyCents,
  };
}

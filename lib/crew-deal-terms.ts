import { z } from "zod";
import { formatUSD } from "@/lib/money-format";

/**
 * The working terms on a crew line: the hours a day is guaranteed at, when
 * overtime and double time start and what they pay, and the per diem and
 * mileage owed on top of the day rate. Kit rental already lives on the line as
 * kitFeeCents.
 *
 * Every column is nullable, and null means "the default", not "none". A line
 * nobody has touched still has a rule a timecard can be priced against, and
 * the deal memo says which one. The default is a common non-union commercial
 * day, not labor law: a producer whose state or union sets a different rule
 * changes it on the line.
 *
 * Stored as whole numbers so nothing rounds: hours, a rate as a percent of
 * straight time (150 is time and a half), and money in cents.
 */
export const DEFAULT_DEAL_TERMS = {
  guaranteedHours: 10,
  overtimeAfterHours: 10,
  overtimeRatePercent: 150,
  doubleTimeAfterHours: 12,
  doubleTimeRatePercent: 200,
} as const;

/**
 * Meal penalties are opt-in: the rules differ by state and union, so none is
 * charged until a producer sets an amount on the line. Once set, the meal is
 * owed after this many hours unless the line says otherwise.
 */
export const DEFAULT_MEAL_PENALTY_AFTER_HOURS = 6;

export type DealTermsColumns = {
  guaranteedHours: number | null;
  overtimeAfterHours: number | null;
  overtimeRatePercent: number | null;
  doubleTimeAfterHours: number | null;
  doubleTimeRatePercent: number | null;
  perDiemCents: number | null;
  mileageRateCents: number | null;
  mealPenaltyCents: number | null;
  mealPenaltyAfterHours: number | null;
};

export const DEAL_TERMS_COLUMN_KEYS = [
  "guaranteedHours",
  "overtimeAfterHours",
  "overtimeRatePercent",
  "doubleTimeAfterHours",
  "doubleTimeRatePercent",
  "perDiemCents",
  "mileageRateCents",
  "mealPenaltyCents",
  "mealPenaltyAfterHours",
] as const satisfies readonly (keyof DealTermsColumns)[];

export type ResolvedDealTerms = {
  guaranteedHours: number;
  overtimeAfterHours: number;
  overtimeRatePercent: number;
  doubleTimeAfterHours: number;
  doubleTimeRatePercent: number;
  perDiemCents: number | null;
  mileageRateCents: number | null;
  /** Owed per half hour worked past the meal limit; null means no meal penalty. */
  mealPenaltyCents: number | null;
  /** Hours a crew member can work before a meal is owed. */
  mealPenaltyAfterHours: number;
  /** True when every hour and rate term is the default. */
  usesDefaultRule: boolean;
};

const hours = z.number().int("Hours must be whole hours.").min(1, "Hours must be at least 1.").max(24, "Hours cannot exceed 24.");
const ratePercent = z
  .number()
  .int()
  .min(100, "An overtime rate cannot pay less than straight time.")
  .max(400, "An overtime rate above 4x is not supported.");
const cents = z.number().int().min(0, "Amounts cannot be negative.").max(10_000_000, "That amount is too large to save.");

/**
 * The PATCH body's `dealTerms`, in column units. Each key is optional (leave
 * it alone) or null (back to the default). Cross-field rules run against the
 * merged result in {@link dealTermsError}, because a patch that moves only the
 * overtime start can still land past a double-time start saved earlier.
 */
export const DealTermsPatchSchema = z
  .object({
    guaranteedHours: hours.nullable().optional(),
    overtimeAfterHours: hours.nullable().optional(),
    overtimeRatePercent: ratePercent.nullable().optional(),
    doubleTimeAfterHours: hours.nullable().optional(),
    doubleTimeRatePercent: ratePercent.nullable().optional(),
    perDiemCents: cents.nullable().optional(),
    mileageRateCents: cents.nullable().optional(),
    mealPenaltyCents: cents.nullable().optional(),
    mealPenaltyAfterHours: hours.nullable().optional(),
  })
  .strict();

export type DealTermsPatch = z.infer<typeof DealTermsPatchSchema>;

export function mergeDealTerms(existing: DealTermsColumns, patch: DealTermsPatch): DealTermsColumns {
  const next = { ...existing };
  for (const key of DEAL_TERMS_COLUMN_KEYS) {
    const value = patch[key];
    if (value !== undefined) next[key] = value;
  }
  return next;
}

export function resolveDealTerms(columns: Partial<DealTermsColumns>): ResolvedDealTerms {
  const overtimeAfterHours = columns.overtimeAfterHours ?? DEFAULT_DEAL_TERMS.overtimeAfterHours;
  return {
    guaranteedHours: columns.guaranteedHours ?? DEFAULT_DEAL_TERMS.guaranteedHours,
    overtimeAfterHours,
    overtimeRatePercent: columns.overtimeRatePercent ?? DEFAULT_DEAL_TERMS.overtimeRatePercent,
    doubleTimeAfterHours: columns.doubleTimeAfterHours ?? DEFAULT_DEAL_TERMS.doubleTimeAfterHours,
    doubleTimeRatePercent: columns.doubleTimeRatePercent ?? DEFAULT_DEAL_TERMS.doubleTimeRatePercent,
    perDiemCents: columns.perDiemCents ?? null,
    mileageRateCents: columns.mileageRateCents ?? null,
    mealPenaltyCents: columns.mealPenaltyCents ?? null,
    mealPenaltyAfterHours: columns.mealPenaltyAfterHours ?? DEFAULT_MEAL_PENALTY_AFTER_HOURS,
    usesDefaultRule:
      columns.guaranteedHours == null &&
      columns.overtimeAfterHours == null &&
      columns.overtimeRatePercent == null &&
      columns.doubleTimeAfterHours == null &&
      columns.doubleTimeRatePercent == null,
  };
}

/**
 * The rules that only hold across fields, checked on the terms as they will
 * be saved. Returns a sentence for the producer, or null.
 */
export function dealTermsError(columns: DealTermsColumns): string | null {
  const terms = resolveDealTerms(columns);
  if (terms.doubleTimeAfterHours <= terms.overtimeAfterHours) {
    return `Double time has to start after overtime does (overtime starts after ${terms.overtimeAfterHours} hours).`;
  }
  if (terms.doubleTimeRatePercent < terms.overtimeRatePercent) {
    return "Double time cannot pay less than overtime.";
  }
  return null;
}

export function formatRatePercent(percent: number): string {
  const multiplier = percent / 100;
  return `${Number.isInteger(multiplier) ? multiplier : multiplier.toFixed(2).replace(/0$/, "")}x`;
}

/** "1.5x after 10 hours, 2x after 12 hours" for this line's rule. */
export function formatOvertimeRule(columns: Partial<DealTermsColumns>): string {
  const terms = resolveDealTerms(columns);
  return `${formatRatePercent(terms.overtimeRatePercent)} after ${terms.overtimeAfterHours} hours, ${formatRatePercent(terms.doubleTimeRatePercent)} after ${terms.doubleTimeAfterHours} hours`;
}

/**
 * One paragraph for the deal memo's Terms, so the document the crew member
 * signs states the same rule their timecards will be priced against.
 */
export function formatDealTerms(
  columns: Partial<DealTermsColumns>,
  kitFeeCents?: number | null,
): string {
  const terms = resolveDealTerms(columns);
  const parts = [
    `${terms.guaranteedHours}-hour day guaranteed.`,
    `${formatOvertimeRule(columns)}.`,
  ];
  if (kitFeeCents != null && kitFeeCents > 0) parts.push(`Kit rental ${formatUSD(kitFeeCents / 100)} per day.`);
  if (terms.perDiemCents != null && terms.perDiemCents > 0) parts.push(`Per diem ${formatUSD(terms.perDiemCents / 100)} per day.`);
  if (terms.mileageRateCents != null && terms.mileageRateCents > 0) parts.push(`Mileage ${formatUSD(terms.mileageRateCents / 100)} per mile.`);
  if (terms.mealPenaltyCents != null && terms.mealPenaltyCents > 0) {
    parts.push(
      `Meal penalty ${formatUSD(terms.mealPenaltyCents / 100)} per half hour worked past ${terms.mealPenaltyAfterHours} hours without a meal.`,
    );
  }
  return parts.join(" ");
}

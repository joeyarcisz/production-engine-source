/**
 * Founding 100 constants, free of server imports so client components can
 * read them. The queries live in lib/billing/founding.ts.
 */
import { UNLIMITED_SEATS } from "./catalog";

export const FOUNDING_CAP = 100;
/**
 * Whether new self-serve workspaces can still claim a founding spot. Closed by
 * owner decision on 2026-11-17: every new account is a paid account from its
 * first day. Workspaces that already hold a spot keep every founding term
 * (the trial, its extensions and their referral link; the $199 Studio rate
 * is moot now that the one plan costs less),
 * and an owner can still grant one by hand (Tenant.foundingGrantedAt).
 */
export const FOUNDING_OPEN = false;
/** Seat limit that means no limit (the sold plan's, and a founding trial's). Displays read it as "Unlimited". */
export const UNLIMITED_SEAT_LIMIT = UNLIMITED_SEATS;

export function formatSeatLimit(limit: number): string {
  return limit >= UNLIMITED_SEAT_LIMIT ? "Unlimited" : String(limit);
}
export const FOUNDING_TRIAL_DAYS = 90;
export const FOUNDING_START = new Date("2026-09-24T00:00:00Z");
/** Studio (the PRODUCTION tier) list price is $399; founders pay $199. */
export const FOUNDING_STUDIO_MONTHLY_CENTS = 19_900;
/** Ten months for a year, the same as every list plan. */
export const FOUNDING_STUDIO_YEARLY_CENTS = 199_000;

/**
 * "Don't pay us until your clients pay you." A founding trial that reaches its
 * end with no client invoice paid is extended EXTENSION_DAYS at a time, never
 * past MAX_FREE_DAYS from signup. Once a client pays, the trial runs out
 * normally and the founder chooses Studio at the founding rate.
 */
export const FOUNDING_EXTENSION_DAYS = 30;
export const FOUNDING_MAX_FREE_DAYS = 365;
/** Extend this close to the end, so the "trial ends soon" email never goes out first. */
export const FOUNDING_EXTEND_WITHIN_DAYS = 4;
/**
 * The same window for a founder who already chose a plan, whose Stripe
 * subscription is still in its trial. Stripe can email its own "trial ends in
 * 7 days" reminder, so the move happens before that could go out.
 */
export const FOUNDING_SUBSCRIPTION_EXTEND_WITHIN_DAYS = 8;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The new trial end for a founding trial, or null when it should not move.
 * Pure: the caller supplies the clock and whether a client has paid.
 */
export function decideFoundingExtension(args: {
  createdAt: Date;
  trialEndsAt: Date;
  clientHasPaid: boolean;
  now: Date;
  /** How close to the end the move happens. Defaults to FOUNDING_EXTEND_WITHIN_DAYS. */
  extendWithinDays?: number;
}): Date | null {
  if (args.clientHasPaid) return null;
  const withinDays = args.extendWithinDays ?? FOUNDING_EXTEND_WITHIN_DAYS;
  if (args.trialEndsAt.getTime() - args.now.getTime() > withinDays * DAY_MS) {
    return null;
  }
  const cap = args.createdAt.getTime() + FOUNDING_MAX_FREE_DAYS * DAY_MS;
  // An end already in the past extends from now, so a missed night never
  // leaves a founder suspended for a window they were owed.
  const base = Math.max(args.trialEndsAt.getTime(), args.now.getTime());
  const next = Math.min(base + FOUNDING_EXTENSION_DAYS * DAY_MS, cap);
  return next > args.trialEndsAt.getTime() ? new Date(next) : null;
}

/** Each company a founder refers into a founding spot adds this much free time. */
export const FOUNDING_REFERRAL_DAYS = 30;

/**
 * The referrer's new trial end when a referred company takes a founding spot,
 * or null when it should not move. Same one-year cap as the monthly extension.
 */
export function decideReferralReward(args: {
  createdAt: Date;
  trialEndsAt: Date;
  now: Date;
}): Date | null {
  const cap = args.createdAt.getTime() + FOUNDING_MAX_FREE_DAYS * DAY_MS;
  const base = Math.max(args.trialEndsAt.getTime(), args.now.getTime());
  const next = Math.min(base + FOUNDING_REFERRAL_DAYS * DAY_MS, cap);
  return next > args.trialEndsAt.getTime() ? new Date(next) : null;
}

/** A referral code is a workspace slug. Anything else is dropped, not rejected. */
export function normalizeReferrerSlug(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const slug = value.trim().toLowerCase();
  return /^[a-z0-9](?:[a-z0-9-]{0,62})$/.test(slug) ? slug : null;
}

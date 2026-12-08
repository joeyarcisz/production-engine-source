import type { PlanTierKey } from "@prisma/client";

export type BillingInterval = "monthly" | "yearly";

/** Every plan but Free, which has no subscription and nothing to check out. */
export type PaidPlanKey = Exclude<PlanTierKey, "FREE">;

export interface PublicPlan {
  key: PlanTierKey;
  name: string;
  monthlyCents: number;
  yearlyCents: number;
  includedSeats: number;
  activeProjectLimit: number | null;
  description: string;
}

/**
 * One plan's full entitlement record. What a plan includes is decided here and
 * read everywhere else: lib/ai/credits.ts takes its included credits, the seed
 * and the plan-row migration take its seats and live productions.
 */
export interface PlanDefinition extends PublicPlan {
  /** AI credits a paid month includes. One credit is $1 of AI at list price. */
  includedCredits: number;
  /**
   * File storage the plan includes, as /pricing states it. lib/billing/usage-caps.ts
   * enforces it for every workspace on the plan, Free and paid.
   */
  storageBytes: number;
  /** Emails the workspace may send a month. null = no cap enforced on this plan yet. */
  monthlyEmails: number | null;
  /**
   * Banks a workspace may connect to the bank feed. Plaid bills for every
   * connected bank each month, so the count is capped below what the plan
   * collects (lib/plaid.ts enforces it).
   */
  bankConnections: number;
}

const MB = 1024 * 1024;
const GB = 1024 * MB;

/** Seat limit that means no limit. Displays read it as "Unlimited" (formatSeatLimit). */
export const UNLIMITED_SEATS = 10_000;

/**
 * Every plan a workspace can be on, keyed by its stored tier. Production
 * Engine sells one plan, stored as SOLO. STUDIO (Producer), PRODUCTION
 * (Studio) and AGENCY (Company) are retired: nobody can buy them, and they
 * stay only for workspaces already on them. Buying the plan moves a workspace
 * to SOLO.
 */
export const PLAN_CATALOG: Readonly<Record<PlanTierKey, PlanDefinition>> = {
  FREE: {
    key: "FREE",
    name: "Free",
    monthlyCents: 0,
    yearlyCents: 0,
    includedSeats: 1,
    activeProjectLimit: 1,
    includedCredits: 0,
    storageBytes: 250 * MB,
    monthlyEmails: 100,
    bankConnections: 0,
    description: "One live job at a time, free for as long as you need it.",
  },
  SOLO: {
    key: "SOLO",
    name: "Production Engine",
    monthlyCents: 4_900,
    yearlyCents: 49_900,
    includedSeats: UNLIMITED_SEATS,
    activeProjectLimit: null,
    includedCredits: 15,
    storageBytes: 25 * GB,
    monthlyEmails: null,
    bankConnections: 3,
    description: "Every feature, for everyone on your team.",
  },
  STUDIO: {
    key: "STUDIO",
    name: "Producer",
    monthlyCents: 14_900,
    yearlyCents: 149_000,
    includedSeats: 1,
    activeProjectLimit: 5,
    includedCredits: 40,
    storageBytes: 25 * GB,
    monthlyEmails: null,
    bankConnections: 3,
    description: "For an independent producer running a few jobs at a time.",
  },
  PRODUCTION: {
    key: "PRODUCTION",
    name: "Studio",
    monthlyCents: 39_900,
    yearlyCents: 399_000,
    includedSeats: 5,
    activeProjectLimit: null,
    includedCredits: 150,
    storageBytes: 100 * GB,
    monthlyEmails: null,
    bankConnections: 3,
    description: "For a production company running several jobs at once.",
  },
  AGENCY: {
    key: "AGENCY",
    name: "Company",
    monthlyCents: 89_900,
    yearlyCents: 899_000,
    includedSeats: 15,
    activeProjectLimit: null,
    includedCredits: 400,
    storageBytes: 250 * GB,
    monthlyEmails: null,
    bankConnections: 3,
    description: "For a larger team that wants priority support.",
  },
};

/**
 * Every paid tier a workspace can be stored on, retired ones included, so a
 * Stripe price still resolves to its tier (lib/billing/subscription-sync.ts).
 * What can be bought is SOLD_PLAN_KEYS.
 */
export const PAID_PLAN_KEYS: readonly PaidPlanKey[] = ["SOLO", "STUDIO", "PRODUCTION", "AGENCY"];

/**
 * The plans a workspace can buy: Checkout, plan changes, the settings plan
 * picker and the billing portal all read this list. One plan. Free is never
 * sold, and a workspace lands on it only through lib/billing/free-plan.ts.
 */
export const SOLD_PLAN_KEYS = ["SOLO"] as const satisfies readonly PaidPlanKey[];
export type SoldPlanKey = (typeof SOLD_PLAN_KEYS)[number];

export function isSoldPlanKey(key: string): key is SoldPlanKey {
  return (SOLD_PLAN_KEYS as readonly string[]).includes(key);
}

/**
 * The plans the public site shows: /pricing, the homepage price, the
 * production-resources pages and the structured data all render from this
 * list. It is the sold list, and each needs its Stripe prices set in
 * production before it goes on it.
 */
export const PUBLIC_PLANS: readonly PlanDefinition[] = SOLD_PLAN_KEYS.map((key) => PLAN_CATALOG[key]);

/** The one plan Production Engine sells. */
export const THE_PLAN: PlanDefinition = PLAN_CATALOG.SOLO;

export const EXTRA_OPERATOR_MONTHLY_CENTS = 4_900;
export const EXTRA_OPERATOR_YEARLY_CENTS = 49_000;

/**
 * Free is one seat and the sold plan has unlimited seats, so neither sells
 * extra seats. Only the retired tiers ever did.
 */
export function allowsExtraSeats(key: PlanTierKey): boolean {
  return key !== "FREE" && key !== "SOLO";
}

const PRICE_ENV: Record<PaidPlanKey, Record<BillingInterval, string>> = {
  SOLO: {
    monthly: "STRIPE_PRICE_SOLO_MONTHLY",
    yearly: "STRIPE_PRICE_SOLO_YEARLY",
  },
  STUDIO: {
    monthly: "STRIPE_PRICE_PRODUCER_MONTHLY",
    yearly: "STRIPE_PRICE_PRODUCER_YEARLY",
  },
  PRODUCTION: {
    monthly: "STRIPE_PRICE_STUDIO_MONTHLY",
    yearly: "STRIPE_PRICE_STUDIO_YEARLY",
  },
  AGENCY: {
    monthly: "STRIPE_PRICE_COMPANY_MONTHLY",
    yearly: "STRIPE_PRICE_COMPANY_YEARLY",
  },
};

const EXTRA_SEAT_PRICE_ENV: Record<BillingInterval, string> = {
  monthly: "STRIPE_PRICE_EXTRA_OPERATOR_MONTHLY",
  yearly: "STRIPE_PRICE_EXTRA_OPERATOR_YEARLY",
};

export function publicPlan(key: PlanTierKey): PublicPlan {
  const plan = PUBLIC_PLANS.find((candidate) => candidate.key === key);
  if (!plan) throw new Error(`Unknown plan tier: ${key}`);
  return plan;
}

export function isPaidPlanKey(key: PlanTierKey): key is PaidPlanKey {
  return key !== "FREE";
}

export function configuredPlanPriceId(
  key: PlanTierKey,
  interval: BillingInterval,
): string | null {
  if (!isPaidPlanKey(key)) return null;
  return process.env[PRICE_ENV[key][interval]]?.trim() || null;
}

export function configuredExtraOperatorPriceId(
  interval: BillingInterval,
): string | null {
  return process.env[EXTRA_SEAT_PRICE_ENV[interval]]?.trim() || null;
}

export function isConfiguredExtraOperatorPriceId(priceId: string): boolean {
  return (Object.keys(EXTRA_SEAT_PRICE_ENV) as BillingInterval[]).some(
    (interval) => configuredExtraOperatorPriceId(interval) === priceId,
  );
}

export function formatPlanPrice(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

/** What a yearly price saves against twelve monthly ones, in cents. */
export function yearlySavingsCents(plan: Pick<PlanDefinition, "monthlyCents" | "yearlyCents">): number {
  return Math.max(0, plan.monthlyCents * 12 - plan.yearlyCents);
}

/** Storage as /pricing states it: "250 MB", "5 GB". */
export function formatStorage(bytes: number): string {
  return bytes >= GB ? `${bytes / GB} GB` : `${bytes / MB} MB`;
}

/**
 * Plan-limit mechanisms (plan S8) + Stripe price → tier resolution.
 *
 * The LIMITS are PlanTier seed data (prisma/seed.ts), including the open
 * §7.1 Studio active-project-cap decision. These functions are the pure
 * mechanisms that read them; changing a limit is a seed-row edit, never a
 * code change.
 */
import type { PlanTierKey } from "@prisma/client";

export class PlanLimitError extends Error {
  readonly httpStatus = 403;

  constructor(message: string) {
    super(message);
    this.name = "PlanLimitError";
  }
}

export interface LimitCheck {
  allowed: boolean;
  /** null = unlimited */
  limit: number | null;
  /** null = unlimited */
  remaining: number | null;
}

export function checkSeatLimit(
  tier: { key: PlanTierKey; seatLimit: number },
  currentSeats: number
): LimitCheck {
  return {
    allowed: currentSeats < tier.seatLimit,
    limit: tier.seatLimit,
    remaining: Math.max(0, tier.seatLimit - currentSeats),
  };
}

export function checkActiveProjectLimit(
  tier: { key: PlanTierKey; activeProjectLimit: number | null },
  currentActive: number
): LimitCheck {
  if (tier.activeProjectLimit == null) {
    return { allowed: true, limit: null, remaining: null };
  }
  return {
    allowed: currentActive < tier.activeProjectLimit,
    limit: tier.activeProjectLimit,
    remaining: Math.max(0, tier.activeProjectLimit - currentActive),
  };
}

/** Invite-path gate: throws when the plan's seats are exhausted. */
export function assertSeatAvailable(
  tier: { key: PlanTierKey; seatLimit: number },
  currentSeats: number
): void {
  const check = checkSeatLimit(tier, currentSeats);
  if (!check.allowed) {
    throw new PlanLimitError(
      `Seat limit reached (${check.limit}) on the ${tier.key} plan. Upgrade to add more teammates.`
    );
  }
}

/** Resolves a Stripe price id to a plan tier key (used by the webhook). */
export function planTierKeyForPriceId(
  tiers: ReadonlyArray<{
    key: PlanTierKey;
    stripePriceIdMonthly: string | null;
    stripePriceIdYearly: string | null;
  }>,
  priceId: string
): PlanTierKey | null {
  for (const tier of tiers) {
    if (tier.stripePriceIdMonthly === priceId || tier.stripePriceIdYearly === priceId) {
      return tier.key;
    }
  }
  return null;
}

import type { Prisma } from "@prisma/client";

import { MARKET_BASELINE_ACKNOWLEDGEMENT } from "./onboarding-contract";
import { prisma } from "./prisma";
import { splitRateCardEntries } from "./rate-cards";
import { requireTenant } from "./tenant-context";

export type EstimatorRateSourceChoice = {
  source: "rate_card" | "market_baseline";
  homeMarket: string | null;
  pricedRateCount: number;
};

export class RateSourceChoiceRequiredError extends Error {
  readonly code = "RATE_SOURCE_CHOICE_REQUIRED" as const;
  readonly homeMarket: string | null;

  constructor(homeMarket: string | null, message?: string) {
    super(
      message ??
        (homeMarket
          ? `Choose the workspace rate card or acknowledge the ${homeMarket} market baseline before generating.`
          : "Configure a workspace home market and choose a rate source before generating."),
    );
    this.name = "RateSourceChoiceRequiredError";
    this.homeMarket = homeMarket;
  }
}

export class RateSourceSnapshotTenantMismatchError extends Error {
  readonly code = "RATE_SOURCE_SNAPSHOT_TENANT_MISMATCH" as const;

  constructor() {
    super("Estimator rate-source snapshot belongs to another workspace.");
    this.name = "RateSourceSnapshotTenantMismatchError";
  }
}

/**
 * The exact rate inputs the estimator is about to render. Callers must pass
 * the same object to authorization and prompt composition; authorization must
 * never perform a second default-card or home-market read.
 */
export interface EstimatorRateSourceSnapshot {
  tenantId: string;
  homeMarket: string | null | undefined;
  defaultRateCard: {
    entries: ReadonlyArray<{
      category: string;
      rateCents: number;
      notes?: string | null;
    }>;
  } | null;
}

function stringArray(value: Prisma.JsonValue | null | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

/**
 * Paid-beta generation gate. The priced default card is already an explicit
 * source. Otherwise the active user must have acknowledged the workspace's
 * configured market baseline; neither the market nor the acknowledgement is
 * inferred from a default.
 */
export async function assertEstimatorRateSourceChoice(
  snapshot: EstimatorRateSourceSnapshot,
): Promise<EstimatorRateSourceChoice> {
  const context = requireTenant();
  if (snapshot.tenantId !== context.tenantId) {
    throw new RateSourceSnapshotTenantMismatchError();
  }
  const userId = context.userId;
  if (!userId) {
    throw new RateSourceChoiceRequiredError(
      null,
      "An authenticated user is required to choose an estimator rate source.",
    );
  }

  const homeMarket = snapshot.homeMarket?.trim() || null;
  const pricedRateCount = snapshot.defaultRateCard
    ? splitRateCardEntries(snapshot.defaultRateCard.entries).rates.length
    : 0;

  if (pricedRateCount > 0) {
    return {
      source: "rate_card",
      homeMarket,
      pricedRateCount,
    };
  }

  if (!homeMarket) throw new RateSourceChoiceRequiredError(null);

  const progress = await prisma.onboardingProgress.findFirst({
    where: { userId },
    select: { completedSteps: true },
  });

  if (
    stringArray(progress?.completedSteps).includes(
      MARKET_BASELINE_ACKNOWLEDGEMENT,
    )
  ) {
    return { source: "market_baseline", homeMarket, pricedRateCount: 0 };
  }

  throw new RateSourceChoiceRequiredError(homeMarket);
}

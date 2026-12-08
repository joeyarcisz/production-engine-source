import assert from "node:assert/strict";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

test("estimator rate-source choice is explicit and user-scoped", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const [{ prisma, prismaUnsafe }, { withTenant }, choice, onboarding, estimatorContext] =
      await Promise.all([
        import("../../lib/prisma"),
        import("../../lib/tenant-context"),
        import("../../lib/estimator-rate-source-choice"),
        import("../../lib/onboarding"),
        import("../../lib/estimator-context"),
      ]);
    const {
      RateSourceChoiceRequiredError,
      assertEstimatorRateSourceChoice,
    } = choice;

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "rate-source-choice", name: "Rate Source Choice" },
    });
    await prismaUnsafe.tenantConfig.create({
      data: {
        tenantId: tenant.id,
        companyName: "Rate Source Choice",
        homeMarket: "ATL",
        documentNumberPrefix: "RSC",
      },
    });

    const asUser = <T,>(userId: string, fn: () => T | Promise<T>) =>
      withTenant(
        { tenantId: tenant.id, userId, role: "OWNER", writable: true },
        fn,
      );
    const assertCurrentRateSourceChoice = (userId: string) =>
      asUser(userId, async () => {
        const snapshot =
          await estimatorContext.readTenantEstimatorPromptSnapshot();
        return assertEstimatorRateSourceChoice(snapshot);
      });

    await assert.rejects(
      assertCurrentRateSourceChoice("user-a"),
      (error: unknown) =>
        error instanceof RateSourceChoiceRequiredError &&
        error.code === "RATE_SOURCE_CHOICE_REQUIRED" &&
        error.homeMarket === "ATL",
    );
    await assert.rejects(
      asUser("user-a", () => estimatorContext.buildTenantEstimatorSystemPrompt()),
      RateSourceChoiceRequiredError,
      "the server-side prompt boundary must enforce the frozen choice contract",
    );

    const acknowledged = await asUser("user-a", () =>
      onboarding.mutateOnboardingProgress({
        action: "acknowledge_market_baseline",
      }),
    );
    assert.deepEqual(acknowledged.estimatorRateSource, {
      homeMarket: "ATL",
      source: "market_baseline",
      choiceRequired: false,
    });
    assert.deepEqual(
      await assertCurrentRateSourceChoice("user-a"),
      { source: "market_baseline", homeMarket: "ATL", pricedRateCount: 0 },
    );

    await assert.rejects(
      assertCurrentRateSourceChoice("user-b"),
      RateSourceChoiceRequiredError,
      "one user's acknowledgement must not authorize another user",
    );

    await asUser("user-b", () =>
      prisma.rateCard.create({
        data: {
          tenantId: tenant.id,
          name: "Estimator default",
          market: "ATL",
          isDefault: true,
          entries: {
            create: {
              tenantId: tenant.id,
              category: "CREW",
              role: "Producer",
              unit: "day",
              rateCents: 125_000,
            },
          },
        },
      }),
    );
    assert.deepEqual(
      await assertCurrentRateSourceChoice("user-b"),
      { source: "rate_card", homeMarket: "ATL", pricedRateCount: 1 },
      "a priced default card is already an explicit source",
    );
    assert.match(
      await asUser("user-b", () => estimatorContext.buildTenantEstimatorSystemPrompt()),
      /Producer[\s\S]*\$1,250\.00/,
      "a priced card proceeds through the real server prompt boundary",
    );

    await asUser("user-b", () => prisma.tenantConfig.deleteMany());
    assert.deepEqual(
      await assertCurrentRateSourceChoice("user-b"),
      { source: "rate_card", homeMarket: null, pricedRateCount: 1 },
      "a priced default card is explicit even before workspace market setup",
    );
    assert.match(
      await asUser("user-b", () => estimatorContext.buildTenantEstimatorSystemPrompt()),
      /Producer[\s\S]*\$1,250\.00/,
      "the real prompt boundary also accepts the priced card without a market",
    );

    const authorizedSnapshot = await asUser("user-b", () =>
      estimatorContext.readTenantEstimatorPromptSnapshot(),
    );
    await asUser("user-b", () => prisma.rateCard.deleteMany());
    const promptFromAuthorizedSnapshot = await asUser("user-b", () =>
      estimatorContext.buildTenantEstimatorSystemPromptFromSnapshot(
        authorizedSnapshot,
      ),
    );
    assert.match(
      promptFromAuthorizedSnapshot,
      /Producer[\s\S]*\$1,250\.00/,
      "removing the card after the snapshot cannot turn an authorized rate-card prompt into a silent baseline prompt",
    );
    assert.doesNotMatch(
      promptFromAuthorizedSnapshot,
      /NO COMPANY RATES (?:ON FILE|AVAILABLE TO THIS ESTIMATOR)/,
    );
    await assert.rejects(
      assertCurrentRateSourceChoice("user-b"),
      RateSourceChoiceRequiredError,
      "a fresh snapshot sees that the card is gone and requires a configured baseline choice",
    );

    const {
      MarketBaselineChoiceUnavailableError,
    } = onboarding;
    await assert.rejects(
      asUser("user-b", () =>
        onboarding.mutateOnboardingProgress({
          action: "acknowledge_market_baseline",
        }),
      ),
      (error: unknown) =>
        error instanceof MarketBaselineChoiceUnavailableError &&
        error.code === "HOME_MARKET_REQUIRED" &&
        error.httpStatus === 409,
    );
    const progress = await asUser("user-b", () =>
      prisma.onboardingProgress.findFirst({
        where: { userId: "user-b" },
        select: { completedSteps: true },
      }),
    );
    assert.equal(
      progress,
      null,
      "a missing-market conflict must not persist an acknowledgement",
    );
  } finally {
    try {
      const { prismaUnsafe } = await import("../../lib/prisma");
      await prismaUnsafe.$disconnect();
    } catch {
      // Client never initialized.
    }
    await db.stop();
  }
});

test("direct rate-source authorization rejects snapshots captured in another tenant", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const [{ prisma, prismaUnsafe }, { withTenant }, choice, onboarding, estimatorContext] =
      await Promise.all([
        import("../../lib/prisma"),
        import("../../lib/tenant-context"),
        import("../../lib/estimator-rate-source-choice"),
        import("../../lib/onboarding"),
        import("../../lib/estimator-context"),
      ]);
    const { assertEstimatorRateSourceChoice } = choice;
    const suffix = Date.now().toString(36);
    const sharedUserId = `cross-tenant-rate-user-${suffix}`;
    const tenantA = await prismaUnsafe.tenant.create({
      data: {
        slug: `rate-source-tenant-a-${suffix}`,
        name: "Rate Source Tenant A",
      },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: {
        slug: `rate-source-tenant-b-${suffix}`,
        name: "Rate Source Tenant B",
      },
    });
    await prismaUnsafe.tenantConfig.createMany({
      data: [
        {
          tenantId: tenantA.id,
          companyName: "Rate Source Tenant A",
          homeMarket: "ATL",
          documentNumberPrefix: "RSA",
        },
        {
          tenantId: tenantB.id,
          companyName: "Rate Source Tenant B",
          homeMarket: "NYC",
          documentNumberPrefix: "RSB",
        },
      ],
    });

    const asTenant = <T,>(tenantId: string, fn: () => T | Promise<T>) =>
      withTenant(
        {
          tenantId,
          userId: sharedUserId,
          role: "OWNER",
          writable: true,
        },
        fn,
      );
    await asTenant(tenantA.id, () =>
      prisma.rateCard.create({
        data: {
          tenantId: tenantA.id,
          name: "Tenant A estimator default",
          market: "ATL",
          isDefault: true,
          entries: {
            create: {
              tenantId: tenantA.id,
              category: "CREW",
              role: "Producer",
              unit: "day",
              rateCents: 125_000,
            },
          },
        },
      }),
    );

    const pricedTenantASnapshot = await asTenant(tenantA.id, () =>
      estimatorContext.readTenantEstimatorPromptSnapshot(),
    );
    await asTenant(tenantA.id, () => prisma.rateCard.deleteMany());
    await asTenant(tenantA.id, () =>
      onboarding.mutateOnboardingProgress({
        action: "acknowledge_market_baseline",
      }),
    );
    const baselineTenantASnapshot = await asTenant(tenantA.id, () =>
      estimatorContext.readTenantEstimatorPromptSnapshot(),
    );

    assert.deepEqual(
      await asTenant(tenantA.id, () =>
        assertEstimatorRateSourceChoice(pricedTenantASnapshot),
      ),
      { source: "rate_card", homeMarket: "ATL", pricedRateCount: 1 },
      "the captured priced snapshot remains authoritative in its own tenant after the card is removed",
    );
    assert.deepEqual(
      await asTenant(tenantA.id, () =>
        assertEstimatorRateSourceChoice(baselineTenantASnapshot),
      ),
      { source: "market_baseline", homeMarket: "ATL", pricedRateCount: 0 },
    );

    await asTenant(tenantB.id, () =>
      onboarding.mutateOnboardingProgress({
        action: "acknowledge_market_baseline",
      }),
    );
    const tenantBSnapshot = await asTenant(tenantB.id, () =>
      estimatorContext.readTenantEstimatorPromptSnapshot(),
    );
    assert.deepEqual(
      await asTenant(tenantB.id, () =>
        assertEstimatorRateSourceChoice(tenantBSnapshot),
      ),
      { source: "market_baseline", homeMarket: "NYC", pricedRateCount: 0 },
      "tenant B has its own valid acknowledgement for a different market",
    );

    for (const foreignSnapshot of [
      pricedTenantASnapshot,
      baselineTenantASnapshot,
    ]) {
      await assert.rejects(
        asTenant(tenantB.id, () =>
          assertEstimatorRateSourceChoice(foreignSnapshot),
        ),
        (error: unknown) =>
          error instanceof Error &&
          (error as Error & { code?: string }).code ===
            "RATE_SOURCE_SNAPSHOT_TENANT_MISMATCH" &&
          error.message ===
            "Estimator rate-source snapshot belongs to another workspace.",
      );
    }
  } finally {
    try {
      const { prismaUnsafe } = await import("../../lib/prisma");
      await prismaUnsafe.$disconnect();
    } catch {
      // Client never initialized.
    }
    await db.stop();
  }
});

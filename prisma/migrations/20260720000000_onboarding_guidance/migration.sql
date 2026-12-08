-- Additive per-user onboarding progress. Real
-- activation remains derived from tenant Estimate rows; this table stores no
-- client, brief, estimate, permission, or integration payload.
CREATE TABLE "OnboardingProgress" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "completedSteps" JSONB NOT NULL DEFAULT '[]',
    "dismissedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnboardingProgress_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OnboardingProgress_tenantId_userId_key"
ON "OnboardingProgress"("tenantId", "userId");

CREATE INDEX "OnboardingProgress_tenantId_idx"
ON "OnboardingProgress"("tenantId");

ALTER TABLE "OnboardingProgress"
ADD CONSTRAINT "OnboardingProgress_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

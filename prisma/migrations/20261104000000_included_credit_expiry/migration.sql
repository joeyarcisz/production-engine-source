-- Included AI credits expire at the end of the month after they arrive
-- (lib/ai/credits.ts). Additive only: a column with a default and a nullable
-- column, safe while the previous build is still serving. Every existing
-- grant keeps a null expiry, so nothing granted before this change expires.

ALTER TABLE "Tenant" ADD COLUMN "aiIncludedMicroCents" INTEGER NOT NULL DEFAULT 0;

-- Like the balance, the included part can never go below zero.
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_aiIncludedMicroCents_nonnegative" CHECK ("aiIncludedMicroCents" >= 0);

ALTER TABLE "AiCreditEntry" ADD COLUMN "expiresAt" TIMESTAMP(3);

-- Prepaid AI credits (lib/ai/credits.ts). Additive only.

ALTER TABLE "Tenant" ADD COLUMN "aiCreditMicroCents" INTEGER NOT NULL DEFAULT 0;

-- The balance can never go below zero, whatever the application does. A
-- reservation that would overdraw it fails here instead of spending money
-- nobody paid.
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_aiCreditMicroCents_nonnegative" CHECK ("aiCreditMicroCents" >= 0);

CREATE TABLE "AiCreditEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amountMicroCents" INTEGER NOT NULL,
    "sourceRef" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiCreditEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AiCreditEntry_tenantId_sourceRef_key" ON "AiCreditEntry"("tenantId", "sourceRef");
CREATE INDEX "AiCreditEntry_tenantId_createdAt_idx" ON "AiCreditEntry"("tenantId", "createdAt");

ALTER TABLE "AiCreditEntry" ADD CONSTRAINT "AiCreditEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

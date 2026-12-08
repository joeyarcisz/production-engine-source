-- Self-serve signup + AI spend control. Additive only: one new enum value,
-- one nullable column, three new tables. No existing row changes meaning.

-- AlterEnum
ALTER TYPE "TenantStatus" ADD VALUE 'TRIALING';

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN "trialEndsAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SignupRequest" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "fullName" TEXT,
    "passwordHash" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "homeMarket" TEXT NOT NULL,
    "ianaTimezone" TEXT NOT NULL DEFAULT 'UTC',
    "ipHash" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdTenantId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SignupRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiSpendEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costMicroCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiSpendEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiSpendLedger" (
    "id" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "costMicroCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiSpendLedger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SignupRequest_tokenHash_key" ON "SignupRequest"("tokenHash");

-- CreateIndex
CREATE INDEX "SignupRequest_email_createdAt_idx" ON "SignupRequest"("email", "createdAt");

-- CreateIndex
CREATE INDEX "SignupRequest_expiresAt_idx" ON "SignupRequest"("expiresAt");

-- CreateIndex
CREATE INDEX "AiSpendEntry_tenantId_createdAt_idx" ON "AiSpendEntry"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "AiSpendLedger_bucket_createdAt_idx" ON "AiSpendLedger"("bucket", "createdAt");

-- AddForeignKey
ALTER TABLE "AiSpendEntry" ADD CONSTRAINT "AiSpendEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

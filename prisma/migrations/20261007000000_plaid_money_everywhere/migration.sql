-- AlterTable
ALTER TABLE "PlaidItem" ADD COLUMN "errorCode" TEXT;

-- CreateTable
CREATE TABLE "PlaidTransactionReview" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "disposition" TEXT,
    "projectId" TEXT,
    "budgetLineItemId" TEXT,
    "actualizationEntryId" TEXT,
    "codedByUserId" TEXT,
    "codedAt" TIMESTAMP(3),
    "dismissedClientInvoiceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "dismissedCrewInvoiceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "recordedClientPaymentId" TEXT,
    "paidCrewInvoiceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlaidTransactionReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlaidMerchantRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "merchantKey" TEXT NOT NULL,
    "merchantLabel" TEXT NOT NULL,
    "category" TEXT,
    "markPersonal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlaidMerchantRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlaidFinanceSettings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "lowBalanceThresholdCents" INTEGER,
    "largeDepositThresholdCents" INTEGER,
    "lowBalanceAlertedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlaidFinanceSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlaidTransactionReview_tenantId_transactionId_key" ON "PlaidTransactionReview"("tenantId", "transactionId");

-- CreateIndex
CREATE INDEX "PlaidTransactionReview_tenantId_projectId_idx" ON "PlaidTransactionReview"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX "PlaidTransactionReview_tenantId_disposition_idx" ON "PlaidTransactionReview"("tenantId", "disposition");

-- CreateIndex
CREATE UNIQUE INDEX "PlaidMerchantRule_tenantId_merchantKey_key" ON "PlaidMerchantRule"("tenantId", "merchantKey");

-- CreateIndex
CREATE UNIQUE INDEX "PlaidFinanceSettings_tenantId_key" ON "PlaidFinanceSettings"("tenantId");

-- AddForeignKey
ALTER TABLE "PlaidTransactionReview" ADD CONSTRAINT "PlaidTransactionReview_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaidMerchantRule" ADD CONSTRAINT "PlaidMerchantRule_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaidFinanceSettings" ADD CONSTRAINT "PlaidFinanceSettings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

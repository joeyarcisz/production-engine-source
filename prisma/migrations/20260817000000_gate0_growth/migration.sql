-- AlterTable
ALTER TABLE "TenantConfig" ADD COLUMN "showPoweredByOnPublicPages" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "MarketingLead" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "company" TEXT,
    "workKind" TEXT,
    "message" TEXT,
    "source" TEXT NOT NULL,
    "briefSummary" TEXT,
    "estimatorShareId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketingLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimatorShare" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "grandTotalCents" INTEGER NOT NULL,
    "lineItemCount" INTEGER NOT NULL,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "EstimatorShare_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketingLead_email_idx" ON "MarketingLead"("email");

-- CreateIndex
CREATE INDEX "MarketingLead_source_createdAt_idx" ON "MarketingLead"("source", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EstimatorShare_token_key" ON "EstimatorShare"("token");

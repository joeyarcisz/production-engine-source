ALTER TYPE "OverageLadderStep" ADD VALUE IF NOT EXISTS 'overage_approval_request';
ALTER TYPE "OverageLadderStep" ADD VALUE IF NOT EXISTS 'change_order';
ALTER TYPE "OverageLadderStep" ADD VALUE IF NOT EXISTS 'overrun_notice';
ALTER TYPE "OverageLadderStep" ADD VALUE IF NOT EXISTS 'wrap_variance_summary';

CREATE TYPE "FundingMilestoneKind" AS ENUM ('deposit', 'mid_flight', 'delivery', 'net_30', 'retainer', 'other');

CREATE TABLE "FundingStatus" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "poNumber" TEXT,
  "poCoveragePercent" INTEGER NOT NULL DEFAULT 0,
  "depositReceived" BOOLEAN NOT NULL DEFAULT false,
  "depositAmountCents" INTEGER,
  "retentionPercent" INTEGER NOT NULL DEFAULT 0,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FundingStatus_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FundingMilestone" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "fundingStatusId" TEXT NOT NULL,
  "kind" "FundingMilestoneKind" NOT NULL,
  "label" TEXT NOT NULL,
  "amountCents" INTEGER,
  "dueDate" TIMESTAMP(3),
  "triggered" BOOLEAN NOT NULL DEFAULT false,
  "triggeredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FundingMilestone_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FundingStatus_tenantId_projectId_key" ON "FundingStatus"("tenantId", "projectId");
CREATE INDEX "FundingStatus_tenantId_idx" ON "FundingStatus"("tenantId");
CREATE INDEX "FundingMilestone_tenantId_fundingStatusId_idx" ON "FundingMilestone"("tenantId", "fundingStatusId");
CREATE INDEX "FundingMilestone_tenantId_triggered_idx" ON "FundingMilestone"("tenantId", "triggered");
ALTER TABLE "FundingStatus" ADD CONSTRAINT "FundingStatus_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FundingMilestone" ADD CONSTRAINT "FundingMilestone_fundingStatusId_fkey" FOREIGN KEY ("fundingStatusId") REFERENCES "FundingStatus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Booking" ADD COLUMN "crewMemberId" TEXT;
ALTER TABLE "Booking" ADD COLUMN "castMemberId" TEXT;
ALTER TABLE "Booking" ADD COLUMN "standingDayRateCentsAtLock" INTEGER;
ALTER TABLE "Booking" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "Booking" ADD COLUMN "cancellationReason" TEXT;
CREATE INDEX "Booking_tenantId_crewMemberId_idx" ON "Booking"("tenantId", "crewMemberId");
CREATE INDEX "Booking_tenantId_castMemberId_idx" ON "Booking"("tenantId", "castMemberId");

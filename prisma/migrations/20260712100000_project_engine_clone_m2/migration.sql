-- CreateEnum
CREATE TYPE "CatalogCategory" AS ENUM ('ABOVE_THE_LINE', 'PRE_PRO', 'CREW', 'LOCATION', 'TRAVEL', 'TALENT', 'MATERIALS', 'STUDIO', 'ART_DEPARTMENT', 'GEAR', 'VEHICLE', 'CATERING', 'SAFETY', 'EDITORIAL', 'VFX', 'AUDIO_POST', 'COLOR', 'GRAPHICS', 'MUSIC', 'RIGHTS', 'DATA_SERVICES', 'DELIVERABLES', 'PRODUCTION_FEE', 'INSURANCE', 'PAYROLL', 'POST');

-- CreateEnum
CREATE TYPE "RateType" AS ENUM ('DAY', 'HOUR', 'FLAT', 'PER_MILE', 'PERCENT_OF_TOTAL', 'PERCENT_OF_BTL', 'PERCENT_OF_PAYROLL', 'PERCENT_OF_LINE', 'PER_PERSON', 'PER_OCCURRENCE', 'WEEKLY');

-- CreateEnum
CREATE TYPE "ViewMode" AS ENUM ('DETAILED', 'SUMMARY');

-- CreateEnum
CREATE TYPE "BriefStatus" AS ENUM ('draft', 'analyzing', 'ready', 'promoted', 'archived');

-- CreateEnum
CREATE TYPE "IntakeStage" AS ENUM ('lead', 'bid_request', 'hold', 'internal', 'awarded');

-- CreateEnum
CREATE TYPE "BriefProjectType" AS ENUM ('commercial', 'brand_film', 'social_campaign', 'event', 'interview_doc', 'product_launch', 'corporate_internal', 'spec', 'rental_only', 'other');

-- CreateEnum
CREATE TYPE "ScheduleFlexibility" AS ENUM ('fixed', 'semi_flexible', 'flexible');

-- CreateEnum
CREATE TYPE "ScopeRiskSeverity" AS ENUM ('low', 'medium', 'high');

-- CreateEnum
CREATE TYPE "BidScenarioLabel" AS ENUM ('A', 'B', 'C');

-- CreateEnum
CREATE TYPE "DeliverablePlatform" AS ENUM ('broadcast', 'ctv', 'youtube', 'meta', 'tiktok', 'paid_display', 'paid_search', 'out_of_home', 'in_store', 'internal', 'other');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "EstimateStatus" ADD VALUE 'ACCEPTED';
ALTER TYPE "EstimateStatus" ADD VALUE 'DECLINED';
ALTER TYPE "EstimateStatus" ADD VALUE 'EXPIRED';
ALTER TYPE "EstimateStatus" ADD VALUE 'REVISION_REQUESTED';

-- AlterTable
-- Data-preserving rename (donor naming): Brief.body → Brief.rawText.
ALTER TABLE "Brief" RENAME COLUMN "body" TO "rawText";

-- AlterTable
ALTER TABLE "Brief" ADD COLUMN     "agency" TEXT,
ADD COLUMN     "budgetKnown" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "clientName" TEXT,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "deliveryDeadline" TIMESTAMP(3),
ADD COLUMN     "intakeCompletenessScore" INTEGER,
ADD COLUMN     "intakeStage" "IntakeStage",
ADD COLUMN     "market" TEXT,
ADD COLUMN     "opportunityId" TEXT,
ADD COLUMN     "parsedBrief" JSONB,
ADD COLUMN     "parsedBriefAt" TIMESTAMP(3),
ADD COLUMN     "primaryContactEmail" TEXT,
ADD COLUMN     "primaryContactName" TEXT,
ADD COLUMN     "primaryContactPhone" TEXT,
ADD COLUMN     "projectId" TEXT,
ADD COLUMN     "projectType" "BriefProjectType",
ADD COLUMN     "projectTypeHint" TEXT,
ADD COLUMN     "proposalDueDate" TIMESTAMP(3),
ADD COLUMN     "scheduleFlexibility" "ScheduleFlexibility",
ADD COLUMN     "scopeCorrectionAt" TIMESTAMP(3),
ADD COLUMN     "scopeCorrectionHistory" JSONB,
ADD COLUMN     "scopeCorrectionNotes" TEXT,
ADD COLUMN     "shareExpiresAt" TIMESTAMP(3),
ADD COLUMN     "shareToken" TEXT,
ADD COLUMN     "status" "BriefStatus" NOT NULL DEFAULT 'draft',
ADD COLUMN     "summary" TEXT,
ADD COLUMN     "targetEndDate" TIMESTAMP(3),
ADD COLUMN     "targetStartDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Estimate" ADD COLUMN     "clientMessage" TEXT,
ADD COLUMN     "clientNotes" TEXT,
ADD COLUMN     "clientRespondedAt" TIMESTAMP(3),
ADD COLUMN     "estimateNumber" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "opportunityId" TEXT,
ADD COLUMN     "projectId" TEXT,
ADD COLUMN     "responseAcknowledged" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shareExpiresAt" TIMESTAMP(3),
ADD COLUMN     "shareToken" TEXT,
ADD COLUMN     "shootDays" INTEGER,
ADD COLUMN     "totalCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "validUntil" TIMESTAMP(3),
ADD COLUMN     "viewMode" "ViewMode" NOT NULL DEFAULT 'DETAILED',
ADD COLUMN     "viewToken" TEXT,
ADD COLUMN     "viewTokenExpiresAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "IntakeExtractionRun" ADD COLUMN     "briefId" TEXT,
ALTER COLUMN "stagingId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "agency" TEXT,
ADD COLUMN     "deliverableNotes" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "endDate" TIMESTAMP(3),
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "phase" TEXT,
ADD COLUMN     "projectType" TEXT,
ADD COLUMN     "shootLocation" TEXT,
ADD COLUMN     "startDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ScopeSnapshot" ADD COLUMN     "confidence" TEXT,
ADD COLUMN     "market" TEXT,
ADD COLUMN     "model" TEXT,
ADD COLUMN     "projectType" TEXT,
ADD COLUMN     "scopeIntelligenceV2" JSONB,
ADD COLUMN     "shootDays" INTEGER,
ADD COLUMN     "summary" TEXT;

-- CreateTable
CREATE TABLE "BriefAttachment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "briefId" TEXT NOT NULL,
    "extractionRunId" TEXT,
    "stagedDocumentId" TEXT,
    "filename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "url" TEXT NOT NULL,
    "sourceHash" TEXT,
    "extractionMetadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BriefAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScopeAssumption" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "scopeSnapshotId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ScopeAssumption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScopeExclusion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "scopeSnapshotId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ScopeExclusion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScopeRisk" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "scopeSnapshotId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "severity" "ScopeRiskSeverity" NOT NULL DEFAULT 'medium',
    "mitigation" TEXT,

    CONSTRAINT "ScopeRisk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliverableMatrix" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "scopeSnapshotId" TEXT NOT NULL,
    "rows" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliverableMatrix_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BidScenario" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "briefId" TEXT NOT NULL,
    "label" "BidScenarioLabel" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "estimateId" TEXT,
    "totalCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BidScenario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BidComparison" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "briefId" TEXT NOT NULL,
    "rows" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BidComparison_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "category" "CatalogCategory" NOT NULL,
    "rateType" "RateType" NOT NULL DEFAULT 'DAY',
    "baseRateCents" INTEGER NOT NULL,
    "markupBps" INTEGER NOT NULL DEFAULT 0,
    "billRateCents" INTEGER NOT NULL,
    "lowRateCents" INTEGER,
    "highRateCents" INTEGER,
    "isOwnerLabor" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "description" TEXT,
    "unitLabel" TEXT,
    "referenceCategory" TEXT,
    "source" TEXT,
    "qbItemId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstimateLineItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "estimateId" TEXT NOT NULL,
    "catalogItemId" TEXT,
    "name" TEXT NOT NULL,
    "category" "CatalogCategory" NOT NULL,
    "department" TEXT,
    "rateType" "RateType" NOT NULL,
    "unitRateCents" INTEGER NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "days" INTEGER NOT NULL DEFAULT 1,
    "lineTotalCents" INTEGER NOT NULL,
    "baseRateCents" INTEGER,
    "markupBps" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "isOwnerLabor" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EstimateLineItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BriefAttachment_briefId_idx" ON "BriefAttachment"("briefId");

-- CreateIndex
CREATE INDEX "BriefAttachment_tenantId_idx" ON "BriefAttachment"("tenantId");

-- CreateIndex
CREATE INDEX "BriefAttachment_extractionRunId_idx" ON "BriefAttachment"("extractionRunId");

-- CreateIndex
CREATE INDEX "BriefAttachment_stagedDocumentId_idx" ON "BriefAttachment"("stagedDocumentId");

-- CreateIndex
CREATE INDEX "ScopeAssumption_scopeSnapshotId_idx" ON "ScopeAssumption"("scopeSnapshotId");

-- CreateIndex
CREATE INDEX "ScopeAssumption_tenantId_idx" ON "ScopeAssumption"("tenantId");

-- CreateIndex
CREATE INDEX "ScopeExclusion_scopeSnapshotId_idx" ON "ScopeExclusion"("scopeSnapshotId");

-- CreateIndex
CREATE INDEX "ScopeExclusion_tenantId_idx" ON "ScopeExclusion"("tenantId");

-- CreateIndex
CREATE INDEX "ScopeRisk_scopeSnapshotId_idx" ON "ScopeRisk"("scopeSnapshotId");

-- CreateIndex
CREATE INDEX "ScopeRisk_tenantId_idx" ON "ScopeRisk"("tenantId");

-- CreateIndex
CREATE INDEX "DeliverableMatrix_tenantId_idx" ON "DeliverableMatrix"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "DeliverableMatrix_tenantId_scopeSnapshotId_key" ON "DeliverableMatrix"("tenantId", "scopeSnapshotId");

-- CreateIndex
CREATE INDEX "BidScenario_briefId_idx" ON "BidScenario"("briefId");

-- CreateIndex
CREATE INDEX "BidScenario_estimateId_idx" ON "BidScenario"("estimateId");

-- CreateIndex
CREATE INDEX "BidScenario_tenantId_idx" ON "BidScenario"("tenantId");

-- CreateIndex
CREATE INDEX "BidComparison_briefId_idx" ON "BidComparison"("briefId");

-- CreateIndex
CREATE INDEX "BidComparison_tenantId_idx" ON "BidComparison"("tenantId");

-- CreateIndex
CREATE INDEX "CatalogItem_tenantId_category_idx" ON "CatalogItem"("tenantId", "category");

-- CreateIndex
CREATE INDEX "CatalogItem_tenantId_department_idx" ON "CatalogItem"("tenantId", "department");

-- CreateIndex
CREATE INDEX "CatalogItem_tenantId_idx" ON "CatalogItem"("tenantId");

-- CreateIndex
CREATE INDEX "EstimateLineItem_tenantId_idx" ON "EstimateLineItem"("tenantId");

-- CreateIndex
CREATE INDEX "EstimateLineItem_catalogItemId_idx" ON "EstimateLineItem"("catalogItemId");

-- CreateIndex
CREATE INDEX "EstimateLineItem_estimateId_idx" ON "EstimateLineItem"("estimateId");

-- CreateIndex
CREATE UNIQUE INDEX "Brief_shareToken_key" ON "Brief"("shareToken");

-- CreateIndex
CREATE INDEX "Brief_status_idx" ON "Brief"("status");

-- CreateIndex
CREATE INDEX "Brief_contactId_idx" ON "Brief"("contactId");

-- CreateIndex
CREATE INDEX "Brief_tenantId_intakeStage_idx" ON "Brief"("tenantId", "intakeStage");

-- CreateIndex
CREATE INDEX "Brief_opportunityId_idx" ON "Brief"("opportunityId");

-- CreateIndex
CREATE INDEX "Brief_projectId_idx" ON "Brief"("projectId");

-- CreateIndex
CREATE INDEX "Brief_scopeCorrectionAt_idx" ON "Brief"("scopeCorrectionAt");

-- CreateIndex
CREATE UNIQUE INDEX "Estimate_viewToken_key" ON "Estimate"("viewToken");

-- CreateIndex
CREATE UNIQUE INDEX "Estimate_shareToken_key" ON "Estimate"("shareToken");

-- CreateIndex
CREATE INDEX "Estimate_contactId_idx" ON "Estimate"("contactId");

-- CreateIndex
CREATE INDEX "Estimate_status_idx" ON "Estimate"("status");

-- CreateIndex
CREATE INDEX "Estimate_responseAcknowledged_clientRespondedAt_idx" ON "Estimate"("responseAcknowledged", "clientRespondedAt");

-- CreateIndex
CREATE INDEX "Estimate_opportunityId_idx" ON "Estimate"("opportunityId");

-- CreateIndex
CREATE INDEX "Estimate_projectId_idx" ON "Estimate"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "Estimate_tenantId_estimateNumber_key" ON "Estimate"("tenantId", "estimateNumber");

-- CreateIndex
CREATE INDEX "ScopeSnapshot_estimateId_idx" ON "ScopeSnapshot"("estimateId");

-- AddForeignKey
ALTER TABLE "Brief" ADD CONSTRAINT "Brief_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Brief" ADD CONSTRAINT "Brief_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Estimate" ADD CONSTRAINT "Estimate_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Estimate" ADD CONSTRAINT "Estimate_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntakeExtractionRun" ADD CONSTRAINT "IntakeExtractionRun_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "Brief"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeSnapshot" ADD CONSTRAINT "ScopeSnapshot_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "Estimate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BriefAttachment" ADD CONSTRAINT "BriefAttachment_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "Brief"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeAssumption" ADD CONSTRAINT "ScopeAssumption_scopeSnapshotId_fkey" FOREIGN KEY ("scopeSnapshotId") REFERENCES "ScopeSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeExclusion" ADD CONSTRAINT "ScopeExclusion_scopeSnapshotId_fkey" FOREIGN KEY ("scopeSnapshotId") REFERENCES "ScopeSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeRisk" ADD CONSTRAINT "ScopeRisk_scopeSnapshotId_fkey" FOREIGN KEY ("scopeSnapshotId") REFERENCES "ScopeSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliverableMatrix" ADD CONSTRAINT "DeliverableMatrix_scopeSnapshotId_fkey" FOREIGN KEY ("scopeSnapshotId") REFERENCES "ScopeSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BidScenario" ADD CONSTRAINT "BidScenario_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "Brief"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BidScenario" ADD CONSTRAINT "BidScenario_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "Estimate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BidComparison" ADD CONSTRAINT "BidComparison_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "Brief"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateLineItem" ADD CONSTRAINT "EstimateLineItem_estimateId_fkey" FOREIGN KEY ("estimateId") REFERENCES "Estimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstimateLineItem" ADD CONSTRAINT "EstimateLineItem_catalogItemId_fkey" FOREIGN KEY ("catalogItemId") REFERENCES "CatalogItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Phase 5: intake + scope engine. New SCOPED tables (IntakeStaging /
-- IntakeExtractionRun / ScopeSnapshot), all real tenantId, plus budget-anchor
-- cents columns on Brief. IntakeStaging carries the Magika-on-bytes manifest
-- (detector/label/mime/score/route) + one-time-consume state; extraction runs
-- are append-only; ScopeSnapshot versions supersede by forward FK.

-- CreateEnum
CREATE TYPE "IntakeRoute" AS ENUM ('EXTRACT', 'QUARANTINE');

-- CreateEnum
CREATE TYPE "IntakeExtractionStatus" AS ENUM ('SUCCEEDED', 'MANUAL_REVIEW', 'FAILED');

-- CreateEnum
CREATE TYPE "ScopeStatus" AS ENUM ('READY', 'MANUAL_REVIEW', 'SUPERSEDED');

-- AlterTable
ALTER TABLE "Brief" ADD COLUMN     "budgetHintCents" INTEGER,
ADD COLUMN     "budgetRangeMaxCents" INTEGER,
ADD COLUMN     "budgetRangeMinCents" INTEGER;

-- CreateTable
CREATE TABLE "IntakeStaging" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "filename" TEXT,
    "declaredMime" TEXT,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "blobKey" TEXT,
    "inlineText" TEXT,
    "detector" TEXT NOT NULL,
    "magikaLabel" TEXT NOT NULL,
    "magikaMime" TEXT NOT NULL,
    "magikaScore" DOUBLE PRECISION NOT NULL,
    "route" "IntakeRoute" NOT NULL,
    "consumedByBriefId" TEXT,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntakeStaging_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntakeExtractionRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "stagingId" TEXT NOT NULL,
    "converter" TEXT NOT NULL,
    "converterVersion" TEXT NOT NULL,
    "status" "IntakeExtractionStatus" NOT NULL,
    "extractedText" TEXT,
    "textBlobKey" TEXT,
    "sha256" TEXT,
    "manifest" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntakeExtractionRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScopeSnapshot" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "briefId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "ScopeStatus" NOT NULL,
    "payload" JSONB NOT NULL,
    "extractionRunId" TEXT,
    "estimateId" TEXT,
    "supersededById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScopeSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IntakeStaging_tenantId_sha256_idx" ON "IntakeStaging"("tenantId", "sha256");

-- CreateIndex
CREATE INDEX "IntakeStaging_tenantId_createdAt_idx" ON "IntakeStaging"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "IntakeStaging_tenantId_consumedByBriefId_idx" ON "IntakeStaging"("tenantId", "consumedByBriefId");

-- CreateIndex
CREATE INDEX "IntakeExtractionRun_tenantId_stagingId_idx" ON "IntakeExtractionRun"("tenantId", "stagingId");

-- CreateIndex
CREATE INDEX "IntakeExtractionRun_tenantId_createdAt_idx" ON "IntakeExtractionRun"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "ScopeSnapshot_tenantId_briefId_idx" ON "ScopeSnapshot"("tenantId", "briefId");

-- CreateIndex
CREATE INDEX "ScopeSnapshot_tenantId_createdAt_idx" ON "ScopeSnapshot"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ScopeSnapshot_tenantId_briefId_version_key" ON "ScopeSnapshot"("tenantId", "briefId", "version");

-- AddForeignKey
ALTER TABLE "IntakeStaging" ADD CONSTRAINT "IntakeStaging_consumedByBriefId_fkey" FOREIGN KEY ("consumedByBriefId") REFERENCES "Brief"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntakeExtractionRun" ADD CONSTRAINT "IntakeExtractionRun_stagingId_fkey" FOREIGN KEY ("stagingId") REFERENCES "IntakeStaging"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopeSnapshot" ADD CONSTRAINT "ScopeSnapshot_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "Brief"("id") ON DELETE CASCADE ON UPDATE CASCADE;


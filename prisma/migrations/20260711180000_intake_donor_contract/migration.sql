ALTER TYPE "IntakeExtractionStatus" ADD VALUE IF NOT EXISTS 'CONSUMED';

ALTER TABLE "IntakeStaging"
  ADD COLUMN "uploadSessionId" TEXT,
  ADD COLUMN "mimeType" TEXT,
  ADD COLUMN "sourceHash" TEXT,
  ADD COLUMN "blobUrl" TEXT,
  ADD COLUMN "status" TEXT NOT NULL DEFAULT 'uploaded',
  ADD COLUMN "extractionStatus" TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN "extractedText" TEXT,
  ADD COLUMN "extractedTables" JSONB,
  ADD COLUMN "extractedSections" JSONB,
  ADD COLUMN "qualityWarnings" JSONB,
  ADD COLUMN "extractionMetadata" JSONB,
  ADD COLUMN "expiresAt" TIMESTAMP(3),
  ADD COLUMN "createdById" TEXT;

ALTER TABLE "IntakeExtractionRun"
  ADD COLUMN "uploadSessionId" TEXT,
  ADD COLUMN "createdById" TEXT,
  ADD COLUMN "schemaVersion" TEXT,
  ADD COLUMN "model" TEXT,
  ADD COLUMN "inputDocuments" JSONB,
  ADD COLUMN "outputDraft" JSONB,
  ADD COLUMN "conflicts" JSONB,
  ADD COLUMN "observations" JSONB,
  ADD COLUMN "diagnostics" JSONB,
  ADD COLUMN "validationErrors" JSONB,
  ADD COLUMN "failedAttempts" JSONB,
  ADD COLUMN "tokensIn" INTEGER,
  ADD COLUMN "tokensOut" INTEGER,
  ADD COLUMN "latencyMs" INTEGER;

CREATE INDEX "IntakeStaging_tenantId_uploadSessionId_idx"
  ON "IntakeStaging"("tenantId", "uploadSessionId");
CREATE INDEX "IntakeStaging_tenantId_expiresAt_idx"
  ON "IntakeStaging"("tenantId", "expiresAt");
CREATE INDEX "IntakeExtractionRun_tenantId_uploadSessionId_idx"
  ON "IntakeExtractionRun"("tenantId", "uploadSessionId");

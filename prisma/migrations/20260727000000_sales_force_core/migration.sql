CREATE TABLE "SalesTargetAccount" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "name" TEXT NOT NULL,
  "website" TEXT, "localMarket" TEXT, "vertical" TEXT, "newMarketLane" TEXT,
  "laneThesis" TEXT, "normalizedIdentity" TEXT, "targetType" TEXT NOT NULL DEFAULT 'unknown',
  "status" TEXT NOT NULL DEFAULT 'research', "fitScore" INTEGER, "whyNowScore" INTEGER,
  "marginPotentialScore" INTEGER, "relationshipScore" INTEGER, "evidenceConfidence" INTEGER,
  "primaryContactId" TEXT, "linkedContactId" TEXT, "linkedPersonId" TEXT,
  "linkedOpportunityId" TEXT, "lastReviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SalesTargetAccount_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "SalesSignal" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "targetAccountId" TEXT NOT NULL,
  "sourceFamily" TEXT NOT NULL, "sourceUrl" TEXT, "sourceTitle" TEXT,
  "signalType" TEXT NOT NULL, "signalText" TEXT NOT NULL, "signalDate" TIMESTAMP(3),
  "confidence" INTEGER NOT NULL DEFAULT 0, "isInference" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SalesSignal_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "SalesPlaybookRun" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "targetAccountId" TEXT, "opportunityId" TEXT,
  "mode" TEXT NOT NULL, "inputPacket" JSONB NOT NULL DEFAULT '{}', "retrievalPacket" JSONB NOT NULL DEFAULT '{}',
  "output" JSONB NOT NULL DEFAULT '{}', "riskFlags" JSONB NOT NULL DEFAULT '[]', "recommendedAction" TEXT,
  "ownerDecision" TEXT NOT NULL DEFAULT 'pending', "ownerDecisionAt" TIMESTAMP(3), "model" TEXT,
  "tokensIn" INTEGER, "tokensOut" INTEGER, "latencyMs" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SalesPlaybookRun_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "SalesLearningMemory" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "scope" TEXT NOT NULL, "lesson" TEXT NOT NULL,
  "evidenceCount" INTEGER NOT NULL DEFAULT 0, "supportingOutcomeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "confidence" INTEGER NOT NULL DEFAULT 0, "status" TEXT NOT NULL DEFAULT 'candidate', "approvedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SalesLearningMemory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SalesTargetAccount_tenantId_status_idx" ON "SalesTargetAccount"("tenantId", "status");
CREATE INDEX "SalesTargetAccount_tenantId_targetType_idx" ON "SalesTargetAccount"("tenantId", "targetType");
CREATE INDEX "SalesTargetAccount_tenantId_targetType_newMarketLane_idx" ON "SalesTargetAccount"("tenantId", "targetType", "newMarketLane");
CREATE INDEX "SalesTargetAccount_tenantId_normalizedIdentity_idx" ON "SalesTargetAccount"("tenantId", "normalizedIdentity");
CREATE INDEX "SalesTargetAccount_tenantId_linkedOpportunityId_idx" ON "SalesTargetAccount"("tenantId", "linkedOpportunityId");
CREATE INDEX "SalesSignal_tenantId_targetAccountId_createdAt_idx" ON "SalesSignal"("tenantId", "targetAccountId", "createdAt");
CREATE INDEX "SalesSignal_tenantId_sourceFamily_idx" ON "SalesSignal"("tenantId", "sourceFamily");
CREATE INDEX "SalesPlaybookRun_tenantId_targetAccountId_createdAt_idx" ON "SalesPlaybookRun"("tenantId", "targetAccountId", "createdAt");
CREATE INDEX "SalesPlaybookRun_tenantId_opportunityId_createdAt_idx" ON "SalesPlaybookRun"("tenantId", "opportunityId", "createdAt");
CREATE INDEX "SalesPlaybookRun_tenantId_ownerDecision_idx" ON "SalesPlaybookRun"("tenantId", "ownerDecision");
CREATE INDEX "SalesLearningMemory_tenantId_scope_status_idx" ON "SalesLearningMemory"("tenantId", "scope", "status");
ALTER TABLE "SalesSignal" ADD CONSTRAINT "SalesSignal_targetAccountId_fkey" FOREIGN KEY ("targetAccountId") REFERENCES "SalesTargetAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SalesPlaybookRun" ADD CONSTRAINT "SalesPlaybookRun_targetAccountId_fkey" FOREIGN KEY ("targetAccountId") REFERENCES "SalesTargetAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

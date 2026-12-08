CREATE TYPE "ProposalRevisionAvailability" AS ENUM ('ACTIVE', 'SUPERSEDED', 'WITHDRAWN');
CREATE TYPE "ProposalRevisionResponseState" AS ENUM ('OPEN', 'CHANGES_REQUESTED', 'APPROVED');
CREATE TYPE "ProposalDecisionKind" AS ENUM ('APPROVE', 'REQUEST_CHANGES');
CREATE TYPE "ProposalDecisionActorKind" AS ENUM ('TOKEN_HOLDER');

CREATE UNIQUE INDEX "Brief_id_tenantId_key" ON "Brief"("id", "tenantId");
CREATE UNIQUE INDEX "Estimate_id_tenantId_key" ON "Estimate"("id", "tenantId");
CREATE UNIQUE INDEX "BidScenario_tenantId_id_briefId_label_key" ON "BidScenario"("tenantId", "id", "briefId", "label");
CREATE UNIQUE INDEX "ScopeSnapshot_tenantId_id_briefId_estimateId_key" ON "ScopeSnapshot"("tenantId", "id", "briefId", "estimateId");

CREATE TABLE "ProposalRevision" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "briefId" TEXT NOT NULL,
  "revisionNumber" INTEGER NOT NULL,
  "creationIdempotencyKey" TEXT NOT NULL,
  "creationRequestHash" TEXT NOT NULL,
  "projectionVersion" TEXT NOT NULL,
  "sharedSnapshotJson" JSONB NOT NULL,
  "contentHash" TEXT NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "availability" "ProposalRevisionAvailability" NOT NULL DEFAULT 'ACTIVE',
  "responseStatus" "ProposalRevisionResponseState" NOT NULL DEFAULT 'OPEN',
  "supersededById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProposalRevision_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProposalRevisionOption" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "briefId" TEXT NOT NULL,
  "revisionId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "label" "BidScenarioLabel" NOT NULL,
  "scenarioId" TEXT NOT NULL,
  "estimateId" TEXT NOT NULL,
  "scopeSnapshotId" TEXT NOT NULL,
  "optionSnapshotJson" JSONB NOT NULL,
  "optionHash" TEXT NOT NULL,
  "totalCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProposalRevisionOption_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProposalAccessToken" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "briefId" TEXT NOT NULL,
  "revisionId" TEXT NOT NULL,
  "digestKeyVersion" INTEGER NOT NULL,
  "tokenDigest" TEXT NOT NULL,
  "tokenFingerprint" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProposalAccessToken_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClientDecision" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "briefId" TEXT NOT NULL,
  "revisionId" TEXT NOT NULL,
  "optionId" TEXT,
  "accessTokenId" TEXT NOT NULL,
  "actorKind" "ProposalDecisionActorKind" NOT NULL,
  "action" "ProposalDecisionKind" NOT NULL,
  "message" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "contentHash" TEXT NOT NULL,
  "optionHash" TEXT,
  "tokenFingerprint" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClientDecision_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProposalRevision_id_tenantId_briefId_key" ON "ProposalRevision"("id", "tenantId", "briefId");
CREATE UNIQUE INDEX "ProposalRevision_tenantId_briefId_revisionNumber_key" ON "ProposalRevision"("tenantId", "briefId", "revisionNumber");
CREATE UNIQUE INDEX "ProposalRevision_tenantId_briefId_creationIdempotencyKey_key" ON "ProposalRevision"("tenantId", "briefId", "creationIdempotencyKey");
CREATE INDEX "ProposalRevision_tenantId_briefId_idx" ON "ProposalRevision"("tenantId", "briefId");
CREATE UNIQUE INDEX "ProposalRevisionOption_id_revisionId_tenantId_briefId_key" ON "ProposalRevisionOption"("id", "revisionId", "tenantId", "briefId");
CREATE UNIQUE INDEX "ProposalRevisionOption_tenantId_revisionId_position_key" ON "ProposalRevisionOption"("tenantId", "revisionId", "position");
CREATE UNIQUE INDEX "ProposalRevisionOption_tenantId_revisionId_label_key" ON "ProposalRevisionOption"("tenantId", "revisionId", "label");
CREATE INDEX "ProposalRevisionOption_tenantId_briefId_idx" ON "ProposalRevisionOption"("tenantId", "briefId");
CREATE INDEX "ProposalRevisionOption_scenarioId_briefId_label_idx" ON "ProposalRevisionOption"("scenarioId", "briefId", "label");
CREATE INDEX "ProposalRevisionOption_scopeSnapshotId_briefId_estimateId_idx" ON "ProposalRevisionOption"("scopeSnapshotId", "briefId", "estimateId");
CREATE UNIQUE INDEX "ProposalAccessToken_id_revisionId_tenantId_briefId_key" ON "ProposalAccessToken"("id", "revisionId", "tenantId", "briefId");
CREATE UNIQUE INDEX "ProposalAccessToken_tenantId_digestKeyVersion_tokenDigest_key" ON "ProposalAccessToken"("tenantId", "digestKeyVersion", "tokenDigest");
CREATE INDEX "ProposalAccessToken_tenantId_briefId_idx" ON "ProposalAccessToken"("tenantId", "briefId");
CREATE INDEX "ProposalAccessToken_revisionId_idx" ON "ProposalAccessToken"("revisionId");
CREATE UNIQUE INDEX "ClientDecision_tenantId_revisionId_idempotencyKey_key" ON "ClientDecision"("tenantId", "revisionId", "idempotencyKey");
CREATE INDEX "ClientDecision_tenantId_briefId_idx" ON "ClientDecision"("tenantId", "briefId");
CREATE INDEX "ClientDecision_revisionId_action_idx" ON "ClientDecision"("revisionId", "action");
CREATE INDEX "ClientDecision_accessTokenId_idx" ON "ClientDecision"("accessTokenId");

ALTER TABLE "ProposalRevision" ADD CONSTRAINT "ProposalRevision_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProposalRevision" ADD CONSTRAINT "ProposalRevision_briefId_tenantId_fkey" FOREIGN KEY ("briefId", "tenantId") REFERENCES "Brief"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProposalRevision" ADD CONSTRAINT "ProposalRevision_supersededById_tenantId_briefId_fkey" FOREIGN KEY ("supersededById", "tenantId", "briefId") REFERENCES "ProposalRevision"("id", "tenantId", "briefId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProposalRevisionOption" ADD CONSTRAINT "ProposalRevisionOption_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProposalRevisionOption" ADD CONSTRAINT "ProposalRevisionOption_briefId_tenantId_fkey" FOREIGN KEY ("briefId", "tenantId") REFERENCES "Brief"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProposalRevisionOption" ADD CONSTRAINT "ProposalRevisionOption_revisionId_tenantId_briefId_fkey" FOREIGN KEY ("revisionId", "tenantId", "briefId") REFERENCES "ProposalRevision"("id", "tenantId", "briefId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProposalRevisionOption" ADD CONSTRAINT "ProposalRevisionOption_tenantId_scenarioId_briefId_label_fkey" FOREIGN KEY ("tenantId", "scenarioId", "briefId", "label") REFERENCES "BidScenario"("tenantId", "id", "briefId", "label") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProposalRevisionOption" ADD CONSTRAINT "ProposalRevisionOption_estimateId_tenantId_fkey" FOREIGN KEY ("estimateId", "tenantId") REFERENCES "Estimate"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProposalRevisionOption" ADD CONSTRAINT "ProposalRevisionOption_tenantId_scopeSnapshotId_briefId_estimateId_fkey" FOREIGN KEY ("tenantId", "scopeSnapshotId", "briefId", "estimateId") REFERENCES "ScopeSnapshot"("tenantId", "id", "briefId", "estimateId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProposalAccessToken" ADD CONSTRAINT "ProposalAccessToken_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProposalAccessToken" ADD CONSTRAINT "ProposalAccessToken_briefId_tenantId_fkey" FOREIGN KEY ("briefId", "tenantId") REFERENCES "Brief"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProposalAccessToken" ADD CONSTRAINT "ProposalAccessToken_revisionId_tenantId_briefId_fkey" FOREIGN KEY ("revisionId", "tenantId", "briefId") REFERENCES "ProposalRevision"("id", "tenantId", "briefId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClientDecision" ADD CONSTRAINT "ClientDecision_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientDecision" ADD CONSTRAINT "ClientDecision_briefId_tenantId_fkey" FOREIGN KEY ("briefId", "tenantId") REFERENCES "Brief"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClientDecision" ADD CONSTRAINT "ClientDecision_revisionId_tenantId_briefId_fkey" FOREIGN KEY ("revisionId", "tenantId", "briefId") REFERENCES "ProposalRevision"("id", "tenantId", "briefId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClientDecision" ADD CONSTRAINT "ClientDecision_optionId_revisionId_tenantId_briefId_fkey" FOREIGN KEY ("optionId", "revisionId", "tenantId", "briefId") REFERENCES "ProposalRevisionOption"("id", "revisionId", "tenantId", "briefId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClientDecision" ADD CONSTRAINT "ClientDecision_accessTokenId_revisionId_tenantId_briefId_fkey" FOREIGN KEY ("accessTokenId", "revisionId", "tenantId", "briefId") REFERENCES "ProposalAccessToken"("id", "revisionId", "tenantId", "briefId") ON DELETE RESTRICT ON UPDATE CASCADE;

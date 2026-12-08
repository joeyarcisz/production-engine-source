ALTER TABLE "Vendor"
ADD COLUMN "address" TEXT,
ADD COLUMN "city" TEXT,
ADD COLUMN "website" TEXT,
ADD COLUMN "hours" TEXT,
ADD COLUMN "externalId" TEXT,
ADD COLUMN "branchName" TEXT,
ADD COLUMN "state" TEXT,
ADD COLUMN "serviceLanePrimary" TEXT,
ADD COLUMN "serviceLaneSecondary" TEXT,
ADD COLUMN "coverageType" TEXT,
ADD COLUMN "pricingVisibility" TEXT,
ADD COLUMN "pricingUrl" TEXT,
ADD COLUMN "contactUrl" TEXT,
ADD COLUMN "bookingChannelType" TEXT,
ADD COLUMN "preferredBidEntryPath" TEXT,
ADD COLUMN "proofOfCommercialFocus" TEXT,
ADD COLUMN "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "rankingScore" INTEGER,
ADD COLUMN "nationalScopeScore" INTEGER,
ADD COLUMN "serviceBreadthScore" INTEGER,
ADD COLUMN "commercialRelevanceScore" INTEGER,
ADD COLUMN "pricingVisibilityScore" INTEGER,
ADD COLUMN "contactDirectnessScore" INTEGER,
ADD COLUMN "laneRank" INTEGER,
ADD COLUMN "usBranchCount" INTEGER,
ADD COLUMN "sourceReference" TEXT,
ADD COLUMN "sourceUrl" TEXT,
ADD COLUMN "sourceAccessedOn" TIMESTAMP(3);

CREATE UNIQUE INDEX "Vendor_tenantId_externalId_key"
ON "Vendor"("tenantId", "externalId");

CREATE INDEX "Vendor_tenantId_rankingScore_idx"
ON "Vendor"("tenantId", "rankingScore" DESC);

CREATE INDEX "Vendor_tenantId_state_idx"
ON "Vendor"("tenantId", "state");

CREATE INDEX "Vendor_tenantId_serviceLanePrimary_idx"
ON "Vendor"("tenantId", "serviceLanePrimary");

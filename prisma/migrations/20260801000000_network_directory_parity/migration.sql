ALTER TABLE "NetworkResource"
ADD COLUMN "category" TEXT NOT NULL DEFAULT 'other',
ADD COLUMN "specialties" TEXT,
ADD COLUMN "description" TEXT,
ADD COLUMN "metroArea" TEXT,
ADD COLUMN "city" TEXT,
ADD COLUMN "state" TEXT,
ADD COLUMN "tier" TEXT,
ADD COLUMN "contactName" TEXT,
ADD COLUMN "contactEmail" TEXT,
ADD COLUMN "contactPhone" TEXT,
ADD COLUMN "website" TEXT,
ADD COLUMN "deletedAt" TIMESTAMP(3);

CREATE INDEX "NetworkResource_tenantId_category_idx"
ON "NetworkResource"("tenantId", "category");
CREATE INDEX "NetworkResource_tenantId_metroArea_idx"
ON "NetworkResource"("tenantId", "metroArea");
CREATE INDEX "NetworkResource_tenantId_deletedAt_idx"
ON "NetworkResource"("tenantId", "deletedAt");

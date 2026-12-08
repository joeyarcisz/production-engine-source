-- Phase 4: hybrid reference data (Vendor / Location / NetworkResource) + the
-- baseline-shadow columns on RateCardEntry + per-kind baseline toggles on
-- TenantConfig. All new business tables are SCOPED (real tenantId), and every
-- baselineKey unique is tenant-first so a key can never move a row cross-tenant.

-- CreateEnum
CREATE TYPE "ReferenceOrigin" AS ENUM ('BASELINE_SEED', 'TENANT');

-- AlterTable: RateCardEntry baseline lineage
ALTER TABLE "RateCardEntry" ADD COLUMN "origin" "ReferenceOrigin" NOT NULL DEFAULT 'TENANT';
ALTER TABLE "RateCardEntry" ADD COLUMN "baselineKey" TEXT;

-- AlterTable: TenantConfig per-kind baseline toggles
ALTER TABLE "TenantConfig" ADD COLUMN "baselineRatesEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "TenantConfig" ADD COLUMN "baselineVendorsEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "TenantConfig" ADD COLUMN "baselineLocationsEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "TenantConfig" ADD COLUMN "baselineNetworkEnabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "Vendor" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "contactName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "notes" TEXT,
    "origin" "ReferenceOrigin" NOT NULL DEFAULT 'TENANT',
    "baselineKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Location" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "city" TEXT,
    "region" TEXT,
    "notes" TEXT,
    "dayRateCents" INTEGER,
    "origin" "ReferenceOrigin" NOT NULL DEFAULT 'TENANT',
    "baselineKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NetworkResource" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "market" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "notes" TEXT,
    "dayRateCents" INTEGER,
    "origin" "ReferenceOrigin" NOT NULL DEFAULT 'TENANT',
    "baselineKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NetworkResource_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RateCardEntry_tenantId_baselineKey_key" ON "RateCardEntry"("tenantId", "baselineKey");

-- CreateIndex
CREATE UNIQUE INDEX "Vendor_tenantId_baselineKey_key" ON "Vendor"("tenantId", "baselineKey");
CREATE INDEX "Vendor_tenantId_category_idx" ON "Vendor"("tenantId", "category");
CREATE INDEX "Vendor_tenantId_updatedAt_idx" ON "Vendor"("tenantId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Location_tenantId_baselineKey_key" ON "Location"("tenantId", "baselineKey");
CREATE INDEX "Location_tenantId_region_idx" ON "Location"("tenantId", "region");
CREATE INDEX "Location_tenantId_updatedAt_idx" ON "Location"("tenantId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "NetworkResource_tenantId_baselineKey_key" ON "NetworkResource"("tenantId", "baselineKey");
CREATE INDEX "NetworkResource_tenantId_role_idx" ON "NetworkResource"("tenantId", "role");
CREATE INDEX "NetworkResource_tenantId_updatedAt_idx" ON "NetworkResource"("tenantId", "updatedAt");

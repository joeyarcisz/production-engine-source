-- CreateEnum
CREATE TYPE "LocationStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ProjectLocationStatus" AS ENUM ('CONSIDERING', 'SCOUTING', 'OPTIONED', 'CONFIRMED', 'RELEASED');

-- CreateEnum
CREATE TYPE "HoldStatus" AS ENUM ('PENDING', 'CONFIRMED', 'RELEASED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BookingResourceType" AS ENUM ('PERSON', 'VENDOR', 'LOCATION', 'EQUIPMENT', 'TRAVEL', 'OTHER');

-- CreateEnum
CREATE TYPE "PermitKind" AS ENUM ('FILM', 'PARKING', 'DRONE', 'STREET_CLOSURE', 'FIRE', 'OTHER');

-- CreateEnum
CREATE TYPE "COIStatus" AS ENUM ('DRAFT', 'REQUESTED', 'ISSUED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "VendorQuoteStatus" AS ENUM ('DRAFT', 'RECEIVED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CONVERTED');

-- CreateEnum
CREATE TYPE "CinematographyPlanStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- AlterTable
ALTER TABLE "RateCardEntry" ADD COLUMN     "accessedAt" TIMESTAMP(3),
ADD COLUMN     "isEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "source" TEXT,
ADD COLUMN     "sourceUrl" TEXT;

-- AlterTable
ALTER TABLE "Vendor" ADD COLUMN     "categoryId" TEXT;

-- AlterTable
ALTER TABLE "Location" ADD COLUMN     "accessedAt" TIMESTAMP(3),
ADD COLUMN     "isEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "source" TEXT,
ADD COLUMN     "sourceUrl" TEXT,
ADD COLUMN     "status" "LocationStatus" NOT NULL DEFAULT 'ACTIVE';

-- AlterTable
ALTER TABLE "NetworkResource" ADD COLUMN     "accessedAt" TIMESTAMP(3),
ADD COLUMN     "isEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "source" TEXT,
ADD COLUMN     "sourceUrl" TEXT;

-- CreateTable
CREATE TABLE "VendorCategory" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorQuote" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "projectId" TEXT,
    "quoteNumber" TEXT,
    "status" "VendorQuoteStatus" NOT NULL DEFAULT 'DRAFT',
    "subtotalCents" INTEGER NOT NULL DEFAULT 0,
    "taxCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "expiresAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorQuoteLineItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 1,
    "unitRateCents" INTEGER NOT NULL,
    "lineTotalCents" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorQuoteLineItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocationPhoto" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "caption" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LocationPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocationAgreement" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "documentId" TEXT,
    "effectiveAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LocationAgreement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectLocation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "status" "ProjectLocationStatus" NOT NULL DEFAULT 'CONSIDERING',
    "shootStartAt" TIMESTAMP(3),
    "shootEndAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocationListing" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "locationId" TEXT,
    "name" TEXT NOT NULL,
    "canonicalKey" TEXT NOT NULL,
    "source" TEXT,
    "sourceUrl" TEXT,
    "accessedAt" TIMESTAMP(3),
    "origin" "ReferenceOrigin" NOT NULL DEFAULT 'TENANT',
    "baselineKey" TEXT,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "address" TEXT,
    "region" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LocationListing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectEquipment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "rentalItemId" TEXT,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "dailyRateCents" INTEGER,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectEquipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShotEquipmentRef" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "shotId" TEXT NOT NULL,
    "projectEquipmentId" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShotEquipmentRef_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalCategory" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RentalCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "categoryId" TEXT,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "dailyRateCents" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RentalItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Hold" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT,
    "rentalItemId" TEXT,
    "resourceType" "BookingResourceType" NOT NULL,
    "resourceId" TEXT,
    "status" "HoldStatus" NOT NULL DEFAULT 'PENDING',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Hold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "rentalItemId" TEXT,
    "sourceHoldId" TEXT,
    "resourceType" "BookingResourceType" NOT NULL,
    "resourceId" TEXT,
    "status" "BookingStatus" NOT NULL DEFAULT 'BOOKED',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "rateCents" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Permit" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "projectLocationId" TEXT,
    "kind" "PermitKind" NOT NULL,
    "authority" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "feeCents" INTEGER,
    "submittedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "documentId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Permit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PermitRequirement" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "permitId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "dueAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PermitRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "COIRecord" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "vendorId" TEXT,
    "holderName" TEXT NOT NULL,
    "status" "COIStatus" NOT NULL DEFAULT 'DRAFT',
    "requestedAt" TIMESTAMP(3),
    "issuedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "documentId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "COIRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LodgingBooking" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "travelerType" TEXT,
    "travelerId" TEXT,
    "travelerName" TEXT,
    "hotelName" TEXT NOT NULL,
    "confirmationNumber" TEXT,
    "checkInAt" TIMESTAMP(3) NOT NULL,
    "checkOutAt" TIMESTAMP(3) NOT NULL,
    "nightlyRateCents" INTEGER,
    "totalCostCents" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LodgingBooking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TechScout" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TechScout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Recce" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Recce_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CinematographyPlan" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "CinematographyPlanStatus" NOT NULL DEFAULT 'DRAFT',
    "activeVersionId" TEXT,
    "shareToken" TEXT,
    "shareExpiresAt" TIMESTAMP(3),
    "shareRevokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CinematographyPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CinematographyPlanVersion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CinematographyPlanVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CinematographyPlanAction" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "actionType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CinematographyPlanAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CinematographyGearSuggestion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rationale" TEXT,
    "rentalItemId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'suggested',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CinematographyGearSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CinematographyPlanNote" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "authorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CinematographyPlanNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VendorCategory_tenantId_name_idx" ON "VendorCategory"("tenantId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "VendorCategory_tenantId_slug_key" ON "VendorCategory"("tenantId", "slug");

-- CreateIndex
CREATE INDEX "VendorQuote_tenantId_projectId_status_idx" ON "VendorQuote"("tenantId", "projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "VendorQuote_tenantId_vendorId_quoteNumber_key" ON "VendorQuote"("tenantId", "vendorId", "quoteNumber");

-- CreateIndex
CREATE INDEX "VendorQuoteLineItem_tenantId_quoteId_idx" ON "VendorQuoteLineItem"("tenantId", "quoteId");

-- CreateIndex
CREATE INDEX "LocationPhoto_tenantId_locationId_idx" ON "LocationPhoto"("tenantId", "locationId");

-- CreateIndex
CREATE INDEX "LocationAgreement_tenantId_locationId_idx" ON "LocationAgreement"("tenantId", "locationId");

-- CreateIndex
CREATE INDEX "ProjectLocation_tenantId_status_idx" ON "ProjectLocation"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectLocation_tenantId_projectId_locationId_key" ON "ProjectLocation"("tenantId", "projectId", "locationId");

-- CreateIndex
CREATE INDEX "LocationListing_tenantId_isEnabled_region_idx" ON "LocationListing"("tenantId", "isEnabled", "region");

-- CreateIndex
CREATE UNIQUE INDEX "LocationListing_tenantId_canonicalKey_key" ON "LocationListing"("tenantId", "canonicalKey");

-- CreateIndex
CREATE UNIQUE INDEX "LocationListing_tenantId_baselineKey_key" ON "LocationListing"("tenantId", "baselineKey");

-- CreateIndex
CREATE INDEX "ProjectEquipment_tenantId_projectId_idx" ON "ProjectEquipment"("tenantId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ShotEquipmentRef_tenantId_shotId_projectEquipmentId_key" ON "ShotEquipmentRef"("tenantId", "shotId", "projectEquipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "RentalCategory_tenantId_slug_key" ON "RentalCategory"("tenantId", "slug");

-- CreateIndex
CREATE INDEX "RentalItem_tenantId_active_idx" ON "RentalItem"("tenantId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "RentalItem_tenantId_sku_key" ON "RentalItem"("tenantId", "sku");

-- CreateIndex
CREATE INDEX "Hold_tenantId_startsAt_endsAt_idx" ON "Hold"("tenantId", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "Hold_tenantId_projectId_status_idx" ON "Hold"("tenantId", "projectId", "status");

-- CreateIndex
CREATE INDEX "Booking_tenantId_startsAt_endsAt_idx" ON "Booking"("tenantId", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "Booking_tenantId_projectId_status_idx" ON "Booking"("tenantId", "projectId", "status");

-- One tenant-scoped booking may be converted from a hold; retrying confirmation
-- resolves the same row instead of creating a second booking.
CREATE UNIQUE INDEX "Booking_tenantId_sourceHoldId_key" ON "Booking"("tenantId", "sourceHoldId");

-- CreateIndex
CREATE INDEX "Permit_tenantId_projectId_status_idx" ON "Permit"("tenantId", "projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PermitRequirement_tenantId_permitId_label_key" ON "PermitRequirement"("tenantId", "permitId", "label");

-- CreateIndex
CREATE INDEX "COIRecord_tenantId_projectId_status_idx" ON "COIRecord"("tenantId", "projectId", "status");

-- CreateIndex
CREATE INDEX "LodgingBooking_tenantId_projectId_checkInAt_idx" ON "LodgingBooking"("tenantId", "projectId", "checkInAt");

-- CreateIndex
CREATE INDEX "TechScout_tenantId_projectId_scheduledAt_idx" ON "TechScout"("tenantId", "projectId", "scheduledAt");

-- CreateIndex
CREATE INDEX "Recce_tenantId_projectId_scheduledAt_idx" ON "Recce"("tenantId", "projectId", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "CinematographyPlan_shareToken_key" ON "CinematographyPlan"("shareToken");

-- CreateIndex
CREATE INDEX "CinematographyPlan_tenantId_projectId_idx" ON "CinematographyPlan"("tenantId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "CinematographyPlanVersion_tenantId_planId_version_key" ON "CinematographyPlanVersion"("tenantId", "planId", "version");

-- CreateIndex
CREATE INDEX "CinematographyPlanAction_tenantId_planId_status_idx" ON "CinematographyPlanAction"("tenantId", "planId", "status");

-- CreateIndex
CREATE INDEX "CinematographyGearSuggestion_tenantId_planId_status_idx" ON "CinematographyGearSuggestion"("tenantId", "planId", "status");

-- CreateIndex
CREATE INDEX "CinematographyPlanNote_tenantId_planId_idx" ON "CinematographyPlanNote"("tenantId", "planId");

-- AddForeignKey
ALTER TABLE "Vendor" ADD CONSTRAINT "Vendor_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "VendorCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorCommitment" ADD CONSTRAINT "VendorCommitment_vendorQuoteId_fkey" FOREIGN KEY ("vendorQuoteId") REFERENCES "VendorQuote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorQuote" ADD CONSTRAINT "VendorQuote_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorQuote" ADD CONSTRAINT "VendorQuote_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorQuoteLineItem" ADD CONSTRAINT "VendorQuoteLineItem_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "VendorQuote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationPhoto" ADD CONSTRAINT "LocationPhoto_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationAgreement" ADD CONSTRAINT "LocationAgreement_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectLocation" ADD CONSTRAINT "ProjectLocation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectLocation" ADD CONSTRAINT "ProjectLocation_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationListing" ADD CONSTRAINT "LocationListing_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectEquipment" ADD CONSTRAINT "ProjectEquipment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectEquipment" ADD CONSTRAINT "ProjectEquipment_rentalItemId_fkey" FOREIGN KEY ("rentalItemId") REFERENCES "RentalItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShotEquipmentRef" ADD CONSTRAINT "ShotEquipmentRef_shotId_fkey" FOREIGN KEY ("shotId") REFERENCES "Shot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShotEquipmentRef" ADD CONSTRAINT "ShotEquipmentRef_projectEquipmentId_fkey" FOREIGN KEY ("projectEquipmentId") REFERENCES "ProjectEquipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalItem" ADD CONSTRAINT "RentalItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "RentalCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hold" ADD CONSTRAINT "Hold_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hold" ADD CONSTRAINT "Hold_rentalItemId_fkey" FOREIGN KEY ("rentalItemId") REFERENCES "RentalItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_rentalItemId_fkey" FOREIGN KEY ("rentalItemId") REFERENCES "RentalItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Booking" ADD CONSTRAINT "Booking_sourceHoldId_fkey" FOREIGN KEY ("sourceHoldId") REFERENCES "Hold"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Permit" ADD CONSTRAINT "Permit_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PermitRequirement" ADD CONSTRAINT "PermitRequirement_permitId_fkey" FOREIGN KEY ("permitId") REFERENCES "Permit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "COIRecord" ADD CONSTRAINT "COIRecord_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LodgingBooking" ADD CONSTRAINT "LodgingBooking_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TechScout" ADD CONSTRAINT "TechScout_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TechScout" ADD CONSTRAINT "TechScout_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recce" ADD CONSTRAINT "Recce_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recce" ADD CONSTRAINT "Recce_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CinematographyPlan" ADD CONSTRAINT "CinematographyPlan_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CinematographyPlanVersion" ADD CONSTRAINT "CinematographyPlanVersion_planId_fkey" FOREIGN KEY ("planId") REFERENCES "CinematographyPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CinematographyPlanAction" ADD CONSTRAINT "CinematographyPlanAction_planId_fkey" FOREIGN KEY ("planId") REFERENCES "CinematographyPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CinematographyGearSuggestion" ADD CONSTRAINT "CinematographyGearSuggestion_planId_fkey" FOREIGN KEY ("planId") REFERENCES "CinematographyPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CinematographyPlanNote" ADD CONSTRAINT "CinematographyPlanNote_planId_fkey" FOREIGN KEY ("planId") REFERENCES "CinematographyPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

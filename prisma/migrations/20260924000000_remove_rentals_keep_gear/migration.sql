-- Rentals (renting gear out: storefront, quotes, renters, shipping) is removed
-- from Production Engine. One slim owned-gear list survives as "GearItem" so
-- project equipment, holds and bookings can still pick from gear the company
-- owns. Every rental table held zero rows in production when this was written,
-- and no ProjectEquipment, Hold or Booking row pointed at a rental item. The
-- link columns are renamed rather than dropped so nothing is lost elsewhere.

-- AlterEnum
BEGIN;
CREATE TYPE "BriefProjectType_new" AS ENUM ('commercial', 'brand_film', 'social_campaign', 'event', 'interview_doc', 'product_launch', 'corporate_internal', 'spec', 'other');
ALTER TABLE "Brief" ALTER COLUMN "projectType" TYPE "BriefProjectType_new" USING ("projectType"::text::"BriefProjectType_new");
ALTER TYPE "BriefProjectType" RENAME TO "BriefProjectType_old";
ALTER TYPE "BriefProjectType_new" RENAME TO "BriefProjectType";
DROP TYPE "public"."BriefProjectType_old";
COMMIT;

-- AlterEnum
BEGIN;
CREATE TYPE "LedgerSourceType_new" AS ENUM ('vendor_commitment', 'purchase_order', 'vendor_invoice', 'booking', 'crew_call', 'change_order', 'hot_cost', 'crew_invoice', 'project_crew', 'manual');
ALTER TABLE "CommitmentLedgerEntry" ALTER COLUMN "sourceType" TYPE "LedgerSourceType_new" USING ("sourceType"::text::"LedgerSourceType_new");
ALTER TYPE "LedgerSourceType" RENAME TO "LedgerSourceType_old";
ALTER TYPE "LedgerSourceType_new" RENAME TO "LedgerSourceType";
DROP TYPE "public"."LedgerSourceType_old";
COMMIT;

-- DropForeignKey
ALTER TABLE "Booking" DROP CONSTRAINT "Booking_rentalItemId_fkey";

-- DropForeignKey
ALTER TABLE "CommitmentLedgerEntry" DROP CONSTRAINT "CommitmentLedgerEntry_rentalQuoteId_fkey";

-- DropForeignKey
ALTER TABLE "Hold" DROP CONSTRAINT "Hold_rentalItemId_fkey";

-- DropForeignKey
ALTER TABLE "ProjectEquipment" DROP CONSTRAINT "ProjectEquipment_rentalItemId_fkey";

-- DropForeignKey
ALTER TABLE "RentalCategory" DROP CONSTRAINT "RentalCategory_defaultShippingProfileId_fkey";

-- DropForeignKey
ALTER TABLE "RentalCategory" DROP CONSTRAINT "RentalCategory_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "RentalDocument" DROP CONSTRAINT "RentalDocument_quoteId_fkey";

-- DropForeignKey
ALTER TABLE "RentalDocument" DROP CONSTRAINT "RentalDocument_renterId_fkey";

-- DropForeignKey
ALTER TABLE "RentalDocument" DROP CONSTRAINT "RentalDocument_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "RentalItem" DROP CONSTRAINT "RentalItem_categoryId_fkey";

-- DropForeignKey
ALTER TABLE "RentalItem" DROP CONSTRAINT "RentalItem_shippingProfileId_fkey";

-- DropForeignKey
ALTER TABLE "RentalItem" DROP CONSTRAINT "RentalItem_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "RentalItemComponent" DROP CONSTRAINT "RentalItemComponent_kitItemId_fkey";

-- DropForeignKey
ALTER TABLE "RentalItemComponent" DROP CONSTRAINT "RentalItemComponent_memberItemId_fkey";

-- DropForeignKey
ALTER TABLE "RentalItemComponent" DROP CONSTRAINT "RentalItemComponent_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "RentalItemImage" DROP CONSTRAINT "RentalItemImage_rentalItemId_fkey";

-- DropForeignKey
ALTER TABLE "RentalQuote" DROP CONSTRAINT "RentalQuote_renterId_fkey";

-- DropForeignKey
ALTER TABLE "RentalQuote" DROP CONSTRAINT "RentalQuote_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "RentalQuoteItem" DROP CONSTRAINT "RentalQuoteItem_quoteId_fkey";

-- DropForeignKey
ALTER TABLE "RentalQuoteItem" DROP CONSTRAINT "RentalQuoteItem_rentalItemId_fkey";

-- DropForeignKey
ALTER TABLE "RentalShipment" DROP CONSTRAINT "RentalShipment_quoteId_fkey";

-- DropForeignKey
ALTER TABLE "RentalShipmentEvent" DROP CONSTRAINT "RentalShipmentEvent_shipmentId_fkey";

-- DropForeignKey
ALTER TABLE "RentalShipmentPackage" DROP CONSTRAINT "RentalShipmentPackage_shipmentId_fkey";

-- DropForeignKey
ALTER TABLE "RentalShipmentWebhookReceipt" DROP CONSTRAINT "RentalShipmentWebhookReceipt_shipmentId_fkey";

-- DropForeignKey
ALTER TABLE "RentalShipmentWebhookReceipt" DROP CONSTRAINT "RentalShipmentWebhookReceipt_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "RentalShippingProfile" DROP CONSTRAINT "RentalShippingProfile_tenantId_fkey";

-- DropForeignKey
ALTER TABLE "Renter" DROP CONSTRAINT "Renter_tenantId_fkey";

-- AlterTable
ALTER TABLE "Booking" RENAME COLUMN "rentalItemId" TO "gearItemId";

-- AlterTable
ALTER TABLE "COIRecord" ALTER COLUMN "status" SET DEFAULT 'requested';

-- AlterTable
ALTER TABLE "CinematographyGearSuggestion" RENAME COLUMN "rentalItemId" TO "gearItemId";

-- AlterTable
ALTER TABLE "CommitmentLedgerEntry" DROP COLUMN "rentalQuoteId";

-- AlterTable
ALTER TABLE "Hold" RENAME COLUMN "rentalItemId" TO "gearItemId";

-- AlterTable
ALTER TABLE "ProjectEquipment" RENAME COLUMN "rentalItemId" TO "gearItemId";

-- DropTable
DROP TABLE "RentalCategory";

-- DropTable
DROP TABLE "RentalDocument";

-- DropTable
DROP TABLE "RentalItem";

-- DropTable
DROP TABLE "RentalItemComponent";

-- DropTable
DROP TABLE "RentalItemImage";

-- DropTable
DROP TABLE "RentalQuote";

-- DropTable
DROP TABLE "RentalQuoteItem";

-- DropTable
DROP TABLE "RentalShipment";

-- DropTable
DROP TABLE "RentalShipmentEvent";

-- DropTable
DROP TABLE "RentalShipmentPackage";

-- DropTable
DROP TABLE "RentalShipmentWebhookReceipt";

-- DropTable
DROP TABLE "RentalShippingProfile";

-- DropTable
DROP TABLE "Renter";

-- DropEnum
DROP TYPE "RentalAvailabilityStatus";

-- DropEnum
DROP TYPE "RentalDocumentType";

-- DropEnum
DROP TYPE "RentalFulfillmentMethod";

-- DropEnum
DROP TYPE "RentalPaymentPreference";

-- DropEnum
DROP TYPE "RentalProtectionTier";

-- DropEnum
DROP TYPE "RentalQuoteStatus";

-- DropEnum
DROP TYPE "RentalShipmentDirection";

-- DropEnum
DROP TYPE "RentalShipmentStatus";

-- DropEnum
DROP TYPE "RentalShippingMode";

-- DropEnum
DROP TYPE "RentalVerificationStatus";

-- CreateTable
CREATE TABLE "GearItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "sku" TEXT,
    "dailyRateCents" INTEGER,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "description" TEXT,
    "ownerNotes" TEXT,
    "replacementValueCents" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GearItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GearItem_tenantId_active_idx" ON "GearItem"("tenantId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "GearItem_tenantId_sku_key" ON "GearItem"("tenantId", "sku");

-- RenameForeignKey
ALTER TABLE "HotCostEntry" RENAME CONSTRAINT "HotCostEntry_ledgerEntryId_fkey" TO "HotCostEntry_tenantId_ledgerEntryId_fkey";

-- RenameForeignKey
ALTER TABLE "ProposalRevisionOption" RENAME CONSTRAINT "ProposalRevisionOption_tenantId_scopeSnapshotId_briefId_estimat" TO "ProposalRevisionOption_tenantId_scopeSnapshotId_briefId_es_fkey";

-- AddForeignKey
ALTER TABLE "ProjectEquipment" ADD CONSTRAINT "ProjectEquipment_gearItemId_fkey" FOREIGN KEY ("gearItemId") REFERENCES "GearItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GearItem" ADD CONSTRAINT "GearItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hold" ADD CONSTRAINT "Hold_gearItemId_fkey" FOREIGN KEY ("gearItemId") REFERENCES "GearItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_gearItemId_fkey" FOREIGN KEY ("gearItemId") REFERENCES "GearItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "ChangeOrder_tenantId_projectId_status_invoicedClientInvoiceId_i" RENAME TO "ChangeOrder_tenantId_projectId_status_invoicedClientInvoice_idx";

-- RenameIndex
ALTER INDEX "SalesSendReservation_tenantId_recipientDomain_status_reservatio" RENAME TO "SalesSendReservation_tenantId_recipientDomain_status_reserv_idx";


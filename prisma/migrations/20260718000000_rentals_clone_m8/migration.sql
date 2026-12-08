-- CreateEnum
CREATE TYPE "RentalAvailabilityStatus" AS ENUM ('available', 'reserved', 'maintenance');

-- CreateEnum
CREATE TYPE "RentalPaymentPreference" AS ENUM ('none', 'credit_card', 'ach', 'wire', 'check');

-- CreateEnum
CREATE TYPE "RentalQuoteStatus" AS ENUM ('new_quote', 'reviewed', 'approved', 'completed', 'declined');

-- CreateEnum
CREATE TYPE "RentalProtectionTier" AS ENUM ('none', 'standard', 'plus');

-- CreateEnum
CREATE TYPE "RentalFulfillmentMethod" AS ENUM ('pickup', 'local_delivery', 'national_shipping');

-- CreateEnum
CREATE TYPE "RentalShippingMode" AS ENUM ('parcel', 'local_only', 'freight', 'manual_review');

-- CreateEnum
CREATE TYPE "RentalShipmentDirection" AS ENUM ('outbound', 'return');

-- CreateEnum
CREATE TYPE "RentalShipmentStatus" AS ENUM ('draft', 'quoted', 'awaiting_review', 'awaiting_payment', 'label_purchased', 'shipped', 'in_transit', 'delivered', 'exception', 'return_label_created', 'return_in_transit', 'returned', 'received', 'inspected', 'closed', 'canceled');

-- CreateEnum
CREATE TYPE "RentalVerificationStatus" AS ENUM ('not_required', 'pending', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "RentalDocumentType" AS ENUM ('government_id', 'certificate_of_insurance', 'proof_of_business', 'other');

-- AlterTable
ALTER TABLE "RentalCategory" ADD COLUMN     "defaultShippingProfileId" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "filterTags" JSONB,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "RentalItem" ADD COLUMN     "availabilityStatus" "RentalAvailabilityStatus" NOT NULL DEFAULT 'available',
ADD COLUMN     "description" TEXT,
ADD COLUMN     "imageUrl" TEXT,
ADD COLUMN     "includes" JSONB,
ADD COLUMN     "ownerNotes" TEXT,
ADD COLUMN     "productUrl" TEXT,
ADD COLUMN     "qbItemId" TEXT,
ADD COLUMN     "quantity" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "replacementValueCents" INTEGER,
ADD COLUMN     "shippingMode" "RentalShippingMode" NOT NULL DEFAULT 'parcel',
ADD COLUMN     "shippingProfileId" TEXT,
ADD COLUMN     "showInApp" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "slug" TEXT,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "specs" JSONB,
ADD COLUMN     "tags" JSONB,
ADD COLUMN     "tierPricingCents" JSONB,
ADD COLUMN     "weekendRateCents" INTEGER,
ADD COLUMN     "weeklyRateCents" INTEGER;

-- CreateTable
CREATE TABLE "RentalShippingProfile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "packageTemplateKey" TEXT,
    "lengthIn" DECIMAL(10,2) NOT NULL,
    "widthIn" DECIMAL(10,2) NOT NULL,
    "heightIn" DECIMAL(10,2) NOT NULL,
    "weightOz" INTEGER NOT NULL,
    "declaredValueCents" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RentalShippingProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalItemImage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rentalItemId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "alt" TEXT NOT NULL,
    "caption" TEXT,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RentalItemImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Renter" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "company" TEXT,
    "billingAddress" TEXT,
    "billingCity" TEXT,
    "billingState" TEXT,
    "billingZip" TEXT,
    "insuranceCOI" BOOLEAN NOT NULL DEFAULT false,
    "insuranceNotes" TEXT,
    "preferredPayment" "RentalPaymentPreference" NOT NULL DEFAULT 'none',
    "termsAcceptedAt" TIMESTAMP(3),
    "notes" TEXT,
    "qbCustomerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Renter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalQuote" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "quoteNumber" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerEmail" TEXT NOT NULL,
    "customerPhone" TEXT,
    "renterId" TEXT,
    "pickupDate" TIMESTAMP(3) NOT NULL,
    "returnDate" TIMESTAMP(3) NOT NULL,
    "rentalDays" INTEGER NOT NULL,
    "dailyTotalCents" INTEGER NOT NULL,
    "grandTotalCents" INTEGER NOT NULL,
    "protectionTier" "RentalProtectionTier" NOT NULL DEFAULT 'none',
    "protectionFeeCents" INTEGER NOT NULL DEFAULT 0,
    "taxRateBps" INTEGER NOT NULL DEFAULT 0,
    "taxAmountCents" INTEGER NOT NULL DEFAULT 0,
    "taxExempt" BOOLEAN NOT NULL DEFAULT false,
    "fulfillmentMethod" "RentalFulfillmentMethod" NOT NULL DEFAULT 'pickup',
    "deliveryZoneId" TEXT,
    "deliveryRush" BOOLEAN NOT NULL DEFAULT false,
    "deliveryAfterHours" BOOLEAN NOT NULL DEFAULT false,
    "shippingName" TEXT,
    "shippingCompany" TEXT,
    "shippingPhone" TEXT,
    "shippingAddress1" TEXT,
    "shippingAddress2" TEXT,
    "shippingCity" TEXT,
    "shippingState" TEXT,
    "shippingZip" TEXT,
    "shippingCountry" TEXT,
    "shippingInstructions" TEXT,
    "shippingSubtotalCents" INTEGER,
    "requiresAdultSignature" BOOLEAN NOT NULL DEFAULT false,
    "requiresIdVerification" BOOLEAN NOT NULL DEFAULT false,
    "idVerificationStatus" "RentalVerificationStatus" NOT NULL DEFAULT 'not_required',
    "idVerificationRef" TEXT,
    "requiresCOI" BOOLEAN NOT NULL DEFAULT false,
    "coiStatus" "RentalVerificationStatus" NOT NULL DEFAULT 'not_required',
    "notes" TEXT,
    "promoCode" TEXT,
    "status" "RentalQuoteStatus" NOT NULL DEFAULT 'new_quote',
    "qbInvoiceId" TEXT,
    "qbPaymentStatus" TEXT,
    "qbLastSyncedAt" TIMESTAMP(3),
    "qbInvoiceSyncStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RentalQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalQuoteItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "rentalItemId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "dailyRateCents" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "lineTotalCents" INTEGER NOT NULL,

    CONSTRAINT "RentalQuoteItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalShipment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "direction" "RentalShipmentDirection" NOT NULL,
    "status" "RentalShipmentStatus" NOT NULL DEFAULT 'draft',
    "carrier" TEXT,
    "service" TEXT,
    "rateId" TEXT,
    "labelUrl" TEXT,
    "trackingNumber" TEXT,
    "trackingUrl" TEXT,
    "shippedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3),
    "insuredValueCents" INTEGER,
    "postageCostCents" INTEGER,
    "signatureRequired" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RentalShipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalShipmentPackage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "packageTemplateKey" TEXT,
    "lengthIn" DECIMAL(10,2),
    "widthIn" DECIMAL(10,2),
    "heightIn" DECIMAL(10,2),
    "weightOz" INTEGER,
    "declaredValueCents" INTEGER,
    "itemSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RentalShipmentPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalShipmentEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "statusCode" TEXT,
    "statusLabel" TEXT NOT NULL,
    "message" TEXT,
    "eventAt" TIMESTAMP(3),
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RentalShipmentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalShipmentWebhookReceipt" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerEventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "shipmentId" TEXT,
    "payload" JSONB,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "RentalShipmentWebhookReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentalDocument" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "renterId" TEXT,
    "quoteId" TEXT,
    "type" "RentalDocumentType" NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "fileName" TEXT,
    "expiresAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "verificationNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RentalDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RentalShippingProfile_tenantId_sortOrder_idx" ON "RentalShippingProfile"("tenantId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "RentalShippingProfile_tenantId_name_key" ON "RentalShippingProfile"("tenantId", "name");

-- CreateIndex
CREATE INDEX "RentalItemImage_tenantId_rentalItemId_sortOrder_idx" ON "RentalItemImage"("tenantId", "rentalItemId", "sortOrder");

-- CreateIndex
CREATE INDEX "Renter_tenantId_name_idx" ON "Renter"("tenantId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Renter_tenantId_email_key" ON "Renter"("tenantId", "email");

-- CreateIndex
CREATE INDEX "RentalQuote_tenantId_status_pickupDate_idx" ON "RentalQuote"("tenantId", "status", "pickupDate");

-- CreateIndex
CREATE INDEX "RentalQuote_tenantId_customerEmail_idx" ON "RentalQuote"("tenantId", "customerEmail");

-- CreateIndex
CREATE INDEX "RentalQuote_tenantId_renterId_idx" ON "RentalQuote"("tenantId", "renterId");

-- CreateIndex
CREATE INDEX "RentalQuote_tenantId_fulfillmentMethod_idx" ON "RentalQuote"("tenantId", "fulfillmentMethod");

-- CreateIndex
CREATE UNIQUE INDEX "RentalQuote_tenantId_quoteNumber_key" ON "RentalQuote"("tenantId", "quoteNumber");

-- CreateIndex
CREATE INDEX "RentalQuoteItem_tenantId_quoteId_idx" ON "RentalQuoteItem"("tenantId", "quoteId");

-- CreateIndex
CREATE INDEX "RentalQuoteItem_tenantId_rentalItemId_idx" ON "RentalQuoteItem"("tenantId", "rentalItemId");

-- CreateIndex
CREATE INDEX "RentalShipment_tenantId_quoteId_idx" ON "RentalShipment"("tenantId", "quoteId");

-- CreateIndex
CREATE INDEX "RentalShipment_tenantId_status_idx" ON "RentalShipment"("tenantId", "status");

-- CreateIndex
CREATE INDEX "RentalShipment_tenantId_trackingNumber_idx" ON "RentalShipment"("tenantId", "trackingNumber");

-- CreateIndex
CREATE INDEX "RentalShipmentPackage_tenantId_shipmentId_idx" ON "RentalShipmentPackage"("tenantId", "shipmentId");

-- CreateIndex
CREATE INDEX "RentalShipmentEvent_tenantId_shipmentId_createdAt_idx" ON "RentalShipmentEvent"("tenantId", "shipmentId", "createdAt");

-- CreateIndex
CREATE INDEX "RentalShipmentWebhookReceipt_tenantId_shipmentId_idx" ON "RentalShipmentWebhookReceipt"("tenantId", "shipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "RentalShipmentWebhookReceipt_tenantId_provider_providerEven_key" ON "RentalShipmentWebhookReceipt"("tenantId", "provider", "providerEventId");

-- CreateIndex
CREATE INDEX "RentalDocument_tenantId_renterId_idx" ON "RentalDocument"("tenantId", "renterId");

-- CreateIndex
CREATE INDEX "RentalDocument_tenantId_quoteId_idx" ON "RentalDocument"("tenantId", "quoteId");

-- CreateIndex
CREATE INDEX "RentalDocument_tenantId_type_idx" ON "RentalDocument"("tenantId", "type");

-- CreateIndex
CREATE INDEX "RentalCategory_tenantId_sortOrder_idx" ON "RentalCategory"("tenantId", "sortOrder");

-- CreateIndex
CREATE INDEX "RentalCategory_tenantId_defaultShippingProfileId_idx" ON "RentalCategory"("tenantId", "defaultShippingProfileId");

-- CreateIndex
CREATE INDEX "RentalItem_tenantId_showInApp_sortOrder_idx" ON "RentalItem"("tenantId", "showInApp", "sortOrder");

-- CreateIndex
CREATE INDEX "RentalItem_tenantId_availabilityStatus_idx" ON "RentalItem"("tenantId", "availabilityStatus");

-- CreateIndex
CREATE INDEX "RentalItem_tenantId_shippingProfileId_idx" ON "RentalItem"("tenantId", "shippingProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "RentalItem_tenantId_slug_key" ON "RentalItem"("tenantId", "slug");

-- AddForeignKey
ALTER TABLE "CommitmentLedgerEntry" ADD CONSTRAINT "CommitmentLedgerEntry_rentalQuoteId_fkey" FOREIGN KEY ("rentalQuoteId") REFERENCES "RentalQuote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalCategory" ADD CONSTRAINT "RentalCategory_defaultShippingProfileId_fkey" FOREIGN KEY ("defaultShippingProfileId") REFERENCES "RentalShippingProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalItem" ADD CONSTRAINT "RentalItem_shippingProfileId_fkey" FOREIGN KEY ("shippingProfileId") REFERENCES "RentalShippingProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalItemImage" ADD CONSTRAINT "RentalItemImage_rentalItemId_fkey" FOREIGN KEY ("rentalItemId") REFERENCES "RentalItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalQuote" ADD CONSTRAINT "RentalQuote_renterId_fkey" FOREIGN KEY ("renterId") REFERENCES "Renter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalQuoteItem" ADD CONSTRAINT "RentalQuoteItem_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "RentalQuote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalQuoteItem" ADD CONSTRAINT "RentalQuoteItem_rentalItemId_fkey" FOREIGN KEY ("rentalItemId") REFERENCES "RentalItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalShipment" ADD CONSTRAINT "RentalShipment_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "RentalQuote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalShipmentPackage" ADD CONSTRAINT "RentalShipmentPackage_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "RentalShipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalShipmentEvent" ADD CONSTRAINT "RentalShipmentEvent_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "RentalShipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalShipmentWebhookReceipt" ADD CONSTRAINT "RentalShipmentWebhookReceipt_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "RentalShipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalDocument" ADD CONSTRAINT "RentalDocument_renterId_fkey" FOREIGN KEY ("renterId") REFERENCES "Renter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentalDocument" ADD CONSTRAINT "RentalDocument_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "RentalQuote"("id") ON DELETE SET NULL ON UPDATE CASCADE;



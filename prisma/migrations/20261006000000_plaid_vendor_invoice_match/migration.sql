-- AlterTable
ALTER TABLE "PlaidTransaction" ADD COLUMN     "matchedVendorInvoiceId" TEXT;

-- CreateIndex
CREATE INDEX "PlaidTransaction_tenantId_matchedVendorInvoiceId_idx" ON "PlaidTransaction"("tenantId", "matchedVendorInvoiceId");

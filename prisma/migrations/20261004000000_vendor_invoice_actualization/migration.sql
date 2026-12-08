-- AlterTable
ALTER TABLE "VendorInvoice" ADD COLUMN     "budgetLineItemId" TEXT;

-- AlterTable
ALTER TABLE "ActualizationEntry" ADD COLUMN     "vendorInvoiceId" TEXT;

-- CreateIndex
CREATE INDEX "VendorInvoice_tenantId_budgetLineItemId_idx" ON "VendorInvoice"("tenantId", "budgetLineItemId");

-- CreateIndex
CREATE UNIQUE INDEX "ActualizationEntry_tenantId_vendorInvoiceId_key" ON "ActualizationEntry"("tenantId", "vendorInvoiceId");

-- AddForeignKey
ALTER TABLE "VendorInvoice" ADD CONSTRAINT "VendorInvoice_budgetLineItemId_fkey" FOREIGN KEY ("budgetLineItemId") REFERENCES "BudgetLineItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActualizationEntry" ADD CONSTRAINT "ActualizationEntry_vendorInvoiceId_fkey" FOREIGN KEY ("vendorInvoiceId") REFERENCES "VendorInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- AlterTable
ALTER TABLE "Vendor" ADD COLUMN     "qbVendorId" TEXT;

-- AlterTable
ALTER TABLE "VendorInvoice" ADD COLUMN     "qbBillId" TEXT,
ADD COLUMN     "qbBillSyncStatus" TEXT,
ADD COLUMN     "qbLastSyncedAt" TIMESTAMP(3),
ADD COLUMN     "qbSyncError" TEXT;

-- CreateIndex
CREATE INDEX "Vendor_qbVendorId_idx" ON "Vendor"("qbVendorId");

-- CreateIndex
CREATE INDEX "VendorInvoice_tenantId_qbBillId_idx" ON "VendorInvoice"("tenantId", "qbBillId");


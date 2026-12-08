ALTER TABLE "VendorCategory"
ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "VendorCategory_tenantId_sortOrder_idx"
ON "VendorCategory"("tenantId", "sortOrder");

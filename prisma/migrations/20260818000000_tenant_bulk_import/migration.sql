-- Bulk-import identity for tenant onboarding.
-- Nullable, so every existing row keeps NULL and Postgres treats NULLs as
-- distinct: the unique index constrains imported rows only and never collides
-- with hand-entered vendors or locations.
ALTER TABLE "Vendor" ADD COLUMN "importKey" TEXT;
ALTER TABLE "Location" ADD COLUMN "importKey" TEXT;

-- Tenant-qualified, so two tenants may import the same vendor name.
CREATE UNIQUE INDEX "Vendor_tenantId_importKey_key" ON "Vendor"("tenantId", "importKey");
CREATE UNIQUE INDEX "Location_tenantId_importKey_key" ON "Location"("tenantId", "importKey");

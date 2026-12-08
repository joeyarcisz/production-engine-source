-- File storage moves to a KiB counter and gains a per-upload ledger, so the
-- paid plans can be capped and a deleted upload gives its space back
-- (lib/billing/usage-caps.ts, lib/billing/storage-release.ts).
--
-- Additive: a column with a default, one backfill and a new table, safe
-- while the previous build is still serving. storageBytesUsed stays, unused,
-- because an Int of bytes stops near 2 GB and the paid plans hold up to
-- 250 GB; a later change drops it in two steps.

ALTER TABLE "Tenant" ADD COLUMN "storageKibUsed" INTEGER NOT NULL DEFAULT 0;

-- Usage can never be negative, whatever the application does.
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_storageKibUsed_nonnegative" CHECK ("storageKibUsed" >= 0);

-- Carry over what the byte counter already holds, rounded up to a whole KiB.
UPDATE "Tenant" SET "storageKibUsed" = CEIL("storageBytesUsed" / 1024.0)::INTEGER WHERE "storageBytesUsed" > 0;

CREATE TABLE "StorageReservation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "pathname" TEXT NOT NULL,
    "kib" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StorageReservation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StorageReservation_tenantId_pathname_key" ON "StorageReservation"("tenantId", "pathname");

ALTER TABLE "StorageReservation" ADD CONSTRAINT "StorageReservation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

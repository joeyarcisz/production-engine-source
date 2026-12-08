ALTER TABLE "ClientInvoice" ADD COLUMN "qbInvoiceSyncStatus" TEXT;
ALTER TABLE "ClientInvoice" ADD COLUMN "qbLastSyncedAt" TIMESTAMP(3);

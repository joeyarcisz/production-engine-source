-- A hot cost whose purchase is on the books as a receipt or a coded bank charge.
ALTER TABLE "HotCostEntry" ADD COLUMN "settledByReceiptId" TEXT;
ALTER TABLE "HotCostEntry" ADD COLUMN "settledByTransactionId" TEXT;
ALTER TABLE "HotCostEntry" ADD COLUMN "keepOwnActual" BOOLEAN NOT NULL DEFAULT false;

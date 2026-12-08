-- A card charge on a project's books can carry a note saying why it has no receipt.
ALTER TABLE "PlaidTransactionReview" ADD COLUMN "noReceiptNote" TEXT;
ALTER TABLE "PlaidTransactionReview" ADD COLUMN "noReceiptByUserId" TEXT;
ALTER TABLE "PlaidTransactionReview" ADD COLUMN "noReceiptAt" TIMESTAMP(3);

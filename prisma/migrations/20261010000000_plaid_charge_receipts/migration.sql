-- A card charge linked to the receipt that is its actual of record.
ALTER TABLE "PlaidTransactionReview" ADD COLUMN "reimbursableExpenseId" TEXT;
CREATE INDEX "PlaidTransactionReview_tenantId_reimbursableExpenseId_idx" ON "PlaidTransactionReview"("tenantId", "reimbursableExpenseId");

-- Receipts unlinked from a charge, so a sync never links the pair again.
ALTER TABLE "PlaidTransactionReview" ADD COLUMN "dismissedReceiptIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

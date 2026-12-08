-- AlterTable
ALTER TABLE "ActualizationEntry" ADD COLUMN     "reimbursableExpenseId" TEXT;

-- AlterTable
ALTER TABLE "ReimbursableExpense" ADD COLUMN     "aiExtracted" JSONB,
ADD COLUMN     "budgetLineItemId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "ActualizationEntry_tenantId_reimbursableExpenseId_key" ON "ActualizationEntry"("tenantId", "reimbursableExpenseId");

-- CreateIndex
CREATE INDEX "ReimbursableExpense_tenantId_budgetLineItemId_idx" ON "ReimbursableExpense"("tenantId", "budgetLineItemId");

-- AddForeignKey
ALTER TABLE "ActualizationEntry" ADD CONSTRAINT "ActualizationEntry_reimbursableExpenseId_fkey" FOREIGN KEY ("reimbursableExpenseId") REFERENCES "ReimbursableExpense"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReimbursableExpense" ADD CONSTRAINT "ReimbursableExpense_budgetLineItemId_fkey" FOREIGN KEY ("budgetLineItemId") REFERENCES "BudgetLineItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

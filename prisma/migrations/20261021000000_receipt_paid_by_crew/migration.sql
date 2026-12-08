-- A receipt a crew member paid out of pocket, and when the job paid it back.
ALTER TABLE "ReimbursableExpense" ADD COLUMN "paidByName" TEXT;
ALTER TABLE "ReimbursableExpense" ADD COLUMN "paidByProjectCrewId" TEXT;
ALTER TABLE "ReimbursableExpense" ADD COLUMN "repaidAt" TIMESTAMP(3);
ALTER TABLE "ReimbursableExpense" ADD COLUMN "repaidByUserId" TEXT;
ALTER TABLE "ReimbursableExpense" ADD COLUMN "repaidNote" TEXT;
CREATE INDEX "ReimbursableExpense_projectId_repaidAt_idx" ON "ReimbursableExpense"("projectId", "repaidAt");
CREATE INDEX "ReimbursableExpense_paidByProjectCrewId_idx" ON "ReimbursableExpense"("paidByProjectCrewId");
ALTER TABLE "ReimbursableExpense" ADD CONSTRAINT "ReimbursableExpense_paidByProjectCrewId_fkey" FOREIGN KEY ("paidByProjectCrewId") REFERENCES "ProjectCrew"("id") ON DELETE SET NULL ON UPDATE CASCADE;

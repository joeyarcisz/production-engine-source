-- AlterTable
-- Public share link for a project budget. A producer sends the cost stack to a
-- client-side collaborator without minting a throwaway estimate first; the
-- profit position never crosses the boundary (see lib/budget-share-view.ts).
ALTER TABLE "ProjectBudget" ADD COLUMN     "shareToken" TEXT,
ADD COLUMN     "shareExpiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectBudget_shareToken_key" ON "ProjectBudget"("shareToken");

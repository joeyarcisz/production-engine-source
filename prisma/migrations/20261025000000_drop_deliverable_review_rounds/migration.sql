-- Client review rounds were retired for the review room (PRs #933, #937):
-- nothing reads or writes DeliverableReview or Deliverable.currentReviewRound.
-- On 2026-09-28 production held 36 rows: 35 example-job rows and one on a
-- deleted throwaway job from a live check. No customer data.

-- DropForeignKey
ALTER TABLE "DeliverableReview" DROP CONSTRAINT "DeliverableReview_deliverableId_fkey";

-- AlterTable
ALTER TABLE "Deliverable" DROP COLUMN "currentReviewRound";

-- DropTable
DROP TABLE "DeliverableReview";

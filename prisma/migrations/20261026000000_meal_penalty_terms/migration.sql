-- AlterTable
ALTER TABLE "ProjectCrew" ADD COLUMN     "mealPenaltyAfterHours" INTEGER,
ADD COLUMN     "mealPenaltyCents" INTEGER;

-- AlterTable
ALTER TABLE "Timecard" ADD COLUMN     "mealPenaltyCents" INTEGER NOT NULL DEFAULT 0;


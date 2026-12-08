-- AlterTable
ALTER TABLE "TimecardSignoffLink" ADD COLUMN     "lastEmailedAt" TIMESTAMP(3),
ADD COLUMN     "lastEmailedTo" TEXT;


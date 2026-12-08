-- AlterEnum
-- Marking a crew member paid on the Wrap panel wrote ProjectCrew.bookingStatus
-- and nothing else, so the cost never reached the ledger every finance surface
-- reads. This is the source type for that payment.
ALTER TYPE "LedgerSourceType" ADD VALUE IF NOT EXISTS 'project_crew';

-- AlterTable
ALTER TABLE "CommitmentLedgerEntry" ADD COLUMN     "projectCrewId" TEXT;

-- CreateIndex
CREATE INDEX "CommitmentLedgerEntry_tenantId_projectCrewId_idx" ON "CommitmentLedgerEntry"("tenantId", "projectCrewId");

-- AddForeignKey
ALTER TABLE "CommitmentLedgerEntry" ADD CONSTRAINT "CommitmentLedgerEntry_projectCrewId_fkey" FOREIGN KEY ("projectCrewId") REFERENCES "ProjectCrew"("id") ON DELETE CASCADE ON UPDATE CASCADE;

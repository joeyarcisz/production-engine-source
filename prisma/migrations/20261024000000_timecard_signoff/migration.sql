-- AlterTable
ALTER TABLE "Timecard" ADD COLUMN     "crewFlagNote" TEXT,
ADD COLUMN     "crewFlaggedAt" TIMESTAMP(3),
ADD COLUMN     "crewSignedAt" TIMESTAMP(3),
ADD COLUMN     "crewSignedName" TEXT;

-- CreateTable
CREATE TABLE "TimecardSignoffLink" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "projectCrewId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimecardSignoffLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TimecardSignoffLink_token_key" ON "TimecardSignoffLink"("token");

-- CreateIndex
CREATE INDEX "TimecardSignoffLink_tenantId_projectId_idx" ON "TimecardSignoffLink"("tenantId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "TimecardSignoffLink_tenantId_projectCrewId_key" ON "TimecardSignoffLink"("tenantId", "projectCrewId");

-- AddForeignKey
ALTER TABLE "TimecardSignoffLink" ADD CONSTRAINT "TimecardSignoffLink_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimecardSignoffLink" ADD CONSTRAINT "TimecardSignoffLink_projectCrewId_fkey" FOREIGN KEY ("projectCrewId") REFERENCES "ProjectCrew"("id") ON DELETE CASCADE ON UPDATE CASCADE;


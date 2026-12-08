-- AlterTable
ALTER TABLE "ProjectCrew" ADD COLUMN     "contactPhone" TEXT,
ADD COLUMN     "mailingStreet" TEXT,
ADD COLUMN     "mailingCity" TEXT,
ADD COLUMN     "mailingState" TEXT,
ADD COLUMN     "mailingZip" TEXT,
ADD COLUMN     "emergencyContactName" TEXT,
ADD COLUMN     "emergencyContactPhone" TEXT,
ADD COLUMN     "contactSubmittedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CrewStartPacketLink" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "projectCrewId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrewStartPacketLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CrewStartPacketLink_token_key" ON "CrewStartPacketLink"("token");

-- CreateIndex
CREATE INDEX "CrewStartPacketLink_tenantId_projectId_idx" ON "CrewStartPacketLink"("tenantId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "CrewStartPacketLink_tenantId_projectCrewId_key" ON "CrewStartPacketLink"("tenantId", "projectCrewId");

-- AddForeignKey
ALTER TABLE "CrewStartPacketLink" ADD CONSTRAINT "CrewStartPacketLink_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrewStartPacketLink" ADD CONSTRAINT "CrewStartPacketLink_projectCrewId_fkey" FOREIGN KEY ("projectCrewId") REFERENCES "ProjectCrew"("id") ON DELETE CASCADE ON UPDATE CASCADE;

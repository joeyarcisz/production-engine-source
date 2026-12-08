-- TechScout and Recce were byte-identical tables, both unreachable: no UI ever
-- read or wrote either one, and neither collection route had a GET. They are
-- dropped rather than backfilled because both were verified empty on every
-- tenant before this migration was written, so there is nothing to carry over.

-- CreateEnum
CREATE TYPE "LocationVisitType" AS ENUM ('TECH_SCOUT', 'RECCE');

-- CreateTable
CREATE TABLE "LocationVisit" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "type" "LocationVisitType" NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LocationVisit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LocationVisit_tenantId_projectId_scheduledAt_idx" ON "LocationVisit"("tenantId", "projectId", "scheduledAt");

-- AddForeignKey
ALTER TABLE "LocationVisit" ADD CONSTRAINT "LocationVisit_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationVisit" ADD CONSTRAINT "LocationVisit_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- DropTable
DROP TABLE "TechScout";

-- DropTable
DROP TABLE "Recce";

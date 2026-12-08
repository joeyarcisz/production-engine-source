CREATE TABLE "Avail" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "crewMemberId" TEXT,
  "castMemberId" TEXT,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "Avail_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Avail_tenantId_idx" ON "Avail"("tenantId");
CREATE INDEX "Avail_tenantId_crewMemberId_idx" ON "Avail"("tenantId", "crewMemberId");
CREATE INDEX "Avail_tenantId_castMemberId_idx" ON "Avail"("tenantId", "castMemberId");
CREATE INDEX "Avail_tenantId_startDate_endDate_idx" ON "Avail"("tenantId", "startDate", "endDate");

ALTER TABLE "Avail"
  ADD CONSTRAINT "Avail_crewMemberId_fkey"
  FOREIGN KEY ("crewMemberId") REFERENCES "CrewMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Avail"
  ADD CONSTRAINT "Avail_castMemberId_fkey"
  FOREIGN KEY ("castMemberId") REFERENCES "CastMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

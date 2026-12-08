ALTER TABLE "Document" ADD COLUMN "projectCrewId" TEXT;
CREATE INDEX "Document_tenantId_projectCrewId_idx" ON "Document"("tenantId", "projectCrewId");
ALTER TABLE "Document" ADD CONSTRAINT "Document_projectCrewId_fkey" FOREIGN KEY ("projectCrewId") REFERENCES "ProjectCrew"("id") ON DELETE SET NULL ON UPDATE CASCADE;

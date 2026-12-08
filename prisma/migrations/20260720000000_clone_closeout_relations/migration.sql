-- Restore cross-module relationships after Resources and Documents landed.
ALTER TABLE "CallSheet" ADD COLUMN "locationId" TEXT;
ALTER TABLE "TalentCallSheet" ADD COLUMN "locationId" TEXT;
ALTER TABLE "ShotList" ADD COLUMN "locationId" TEXT;
ALTER TABLE "Shot" ADD COLUMN "locationId" TEXT;
ALTER TABLE "ScheduleDay" ADD COLUMN "locationId" TEXT;
ALTER TABLE "ScheduleBlock" ADD COLUMN "locationId" TEXT;
ALTER TABLE "CompanyMove" ADD COLUMN "fromLocationId" TEXT, ADD COLUMN "toLocationId" TEXT;

CREATE INDEX "CallSheet_tenantId_locationId_idx" ON "CallSheet"("tenantId", "locationId");
CREATE INDEX "ShotList_tenantId_locationId_idx" ON "ShotList"("tenantId", "locationId");
CREATE INDEX "Shot_tenantId_locationId_idx" ON "Shot"("tenantId", "locationId");
CREATE INDEX "ScheduleDay_tenantId_locationId_idx" ON "ScheduleDay"("tenantId", "locationId");
CREATE INDEX "ScheduleBlock_tenantId_locationId_idx" ON "ScheduleBlock"("tenantId", "locationId");
CREATE INDEX "CompanyMove_tenantId_fromLocationId_idx" ON "CompanyMove"("tenantId", "fromLocationId");
CREATE INDEX "CompanyMove_tenantId_toLocationId_idx" ON "CompanyMove"("tenantId", "toLocationId");
CREATE INDEX "LocationAgreement_tenantId_documentId_idx" ON "LocationAgreement"("tenantId", "documentId");
CREATE INDEX "Permit_tenantId_documentId_idx" ON "Permit"("tenantId", "documentId");

ALTER TABLE "CallSheet" ADD CONSTRAINT "CallSheet_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TalentCallSheet" ADD CONSTRAINT "TalentCallSheet_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ShotList" ADD CONSTRAINT "ShotList_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Shot" ADD CONSTRAINT "Shot_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ScheduleDay" ADD CONSTRAINT "ScheduleDay_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ScheduleBlock" ADD CONSTRAINT "ScheduleBlock_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CompanyMove" ADD CONSTRAINT "CompanyMove_fromLocationId_fkey" FOREIGN KEY ("fromLocationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CompanyMove" ADD CONSTRAINT "CompanyMove_toLocationId_fkey" FOREIGN KEY ("toLocationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LocationAgreement" ADD CONSTRAINT "LocationAgreement_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Permit" ADD CONSTRAINT "Permit_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

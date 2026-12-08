ALTER TYPE "PermitKind" ADD VALUE IF NOT EXISTS 'location_permit';
ALTER TYPE "PermitKind" ADD VALUE IF NOT EXISTS 'film_permit';
ALTER TYPE "PermitKind" ADD VALUE IF NOT EXISTS 'road_use';
ALTER TYPE "PermitKind" ADD VALUE IF NOT EXISTS 'airspace';
ALTER TYPE "PermitKind" ADD VALUE IF NOT EXISTS 'water_use';
ALTER TYPE "PermitKind" ADD VALUE IF NOT EXISTS 'sound_variance';
ALTER TYPE "PermitKind" ADD VALUE IF NOT EXISTS 'fire_marshal';
ALTER TYPE "PermitKind" ADD VALUE IF NOT EXISTS 'other';

ALTER TABLE "Permit"
ADD COLUMN "locationId" TEXT,
ADD COLUMN "permitNumber" TEXT,
ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD';

UPDATE "Permit" AS permit
SET "locationId" = project_location."locationId"
FROM "ProjectLocation" AS project_location
WHERE permit."projectLocationId" = project_location."id"
  AND permit."tenantId" = project_location."tenantId";

ALTER TABLE "Permit"
ADD CONSTRAINT "Permit_locationId_fkey"
FOREIGN KEY ("locationId") REFERENCES "Location"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Permit_locationId_idx" ON "Permit"("locationId");

ALTER TABLE "PermitRequirement"
ADD COLUMN "completedAt" TIMESTAMP(3),
ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "PermitRequirement_permitId_idx" ON "PermitRequirement"("permitId");

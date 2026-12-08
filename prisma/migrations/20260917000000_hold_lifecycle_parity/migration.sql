-- Restore the GLM Admin Hold contract. Production Engine keeps the physical
-- startsAt/endsAt/notes columns, while Prisma exposes GLM's startDate,
-- endDate, and reason names with @map.

ALTER TYPE "HoldStatus" RENAME TO "HoldStatus_old";

CREATE TYPE "HoldStatus" AS ENUM ('pending', 'confirmed', 'released');

ALTER TABLE "Hold" ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "Hold"
  ALTER COLUMN "status" TYPE "HoldStatus"
  USING (
    CASE "status"::text
      WHEN 'PENDING' THEN 'pending'
      WHEN 'CONFIRMED' THEN 'confirmed'
      WHEN 'RELEASED' THEN 'released'
      WHEN 'EXPIRED' THEN 'released'
      WHEN 'CANCELLED' THEN 'released'
      ELSE "status"::text
    END
  )::"HoldStatus";

ALTER TABLE "Hold" ALTER COLUMN "status" SET DEFAULT 'pending';
DROP TYPE "HoldStatus_old";

ALTER TABLE "Hold"
  ALTER COLUMN "startsAt" DROP NOT NULL,
  ALTER COLUMN "endsAt" DROP NOT NULL,
  ALTER COLUMN "resourceId" SET NOT NULL,
  ADD COLUMN "ownerUserId" TEXT,
  ADD COLUMN "convertedBookingId" TEXT;

ALTER TABLE "Booking"
  ALTER COLUMN "startsAt" DROP NOT NULL,
  ALTER COLUMN "endsAt" DROP NOT NULL;

-- Preserve existing conversions while moving the canonical relation to Hold.
UPDATE "Hold" AS h
SET "convertedBookingId" = b."id"
FROM "Booking" AS b
WHERE b."sourceHoldId" = h."id";

CREATE UNIQUE INDEX "Booking_tenantId_id_key" ON "Booking"("tenantId", "id");
CREATE UNIQUE INDEX "Hold_tenantId_convertedBookingId_key" ON "Hold"("tenantId", "convertedBookingId");
CREATE INDEX "Hold_tenantId_ownerUserId_idx" ON "Hold"("tenantId", "ownerUserId");

ALTER TABLE "Hold"
  ADD CONSTRAINT "Hold_ownerUserId_fkey"
  FOREIGN KEY ("ownerUserId") REFERENCES "AuthUser"("id")
  ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Hold_tenantId_convertedBookingId_fkey"
  FOREIGN KEY ("tenantId", "convertedBookingId") REFERENCES "Booking"("tenantId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

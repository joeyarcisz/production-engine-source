ALTER TABLE "Booking"
ADD COLUMN "rateVarianceRationale" TEXT;

ALTER TABLE "LodgingBooking"
ADD COLUMN "crewMemberId" TEXT,
ADD COLUMN "castMemberId" TEXT,
ADD COLUMN "contactId" TEXT,
ADD COLUMN "address" TEXT,
ALTER COLUMN "checkInAt" DROP NOT NULL,
ALTER COLUMN "checkOutAt" DROP NOT NULL;

CREATE INDEX "LodgingBooking_tenantId_crewMemberId_idx"
ON "LodgingBooking"("tenantId", "crewMemberId");
CREATE INDEX "LodgingBooking_tenantId_castMemberId_idx"
ON "LodgingBooking"("tenantId", "castMemberId");
CREATE INDEX "LodgingBooking_tenantId_contactId_idx"
ON "LodgingBooking"("tenantId", "contactId");

ALTER TABLE "LodgingBooking"
ADD CONSTRAINT "LodgingBooking_crewMemberId_fkey"
FOREIGN KEY ("crewMemberId") REFERENCES "CrewMember"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LodgingBooking"
ADD CONSTRAINT "LodgingBooking_castMemberId_fkey"
FOREIGN KEY ("castMemberId") REFERENCES "CastMember"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LodgingBooking"
ADD CONSTRAINT "LodgingBooking_contactId_fkey"
FOREIGN KEY ("contactId") REFERENCES "Contact"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

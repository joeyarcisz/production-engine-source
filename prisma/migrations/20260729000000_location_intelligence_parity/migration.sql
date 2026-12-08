ALTER TABLE "LocationListing"
  ADD COLUMN "sourceListingId" TEXT,
  ADD COLUMN "title" TEXT,
  ADD COLUMN "description" TEXT,
  ADD COLUMN "shortDescription" TEXT,
  ADD COLUMN "locationType" TEXT,
  ADD COLUMN "commercialFilmAllowed" BOOLEAN,
  ADD COLUMN "commercialPhotoAllowed" BOOLEAN,
  ADD COLUMN "amenities" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "street" TEXT,
  ADD COLUMN "city" TEXT,
  ADD COLUMN "state" TEXT,
  ADD COLUMN "zip" TEXT,
  ADD COLUMN "county" TEXT,
  ADD COLUMN "country" TEXT,
  ADD COLUMN "addressIsExact" BOOLEAN,
  ADD COLUMN "addressApproxNote" TEXT,
  ADD COLUMN "lat" DOUBLE PRECISION,
  ADD COLUMN "lng" DOUBLE PRECISION,
  ADD COLUMN "coordinatePrecision" TEXT,
  ADD COLUMN "hourlyCents" INTEGER,
  ADD COLUMN "dailyCents" INTEGER,
  ADD COLUMN "halfDayCents" INTEGER,
  ADD COLUMN "minimumHours" DOUBLE PRECISION,
  ADD COLUMN "cleaningFeeCents" INTEGER,
  ADD COLUMN "pricingModel" TEXT,
  ADD COLUMN "pricingNotes" TEXT,
  ADD COLUMN "squareFeet" INTEGER,
  ADD COLUMN "maxAttendees" INTEGER,
  ADD COLUMN "ceilingHeightFt" DOUBLE PRECISION,
  ADD COLUMN "hostName" TEXT,
  ADD COLUMN "hostCompany" TEXT,
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "email" TEXT,
  ADD COLUMN "website" TEXT,
  ADD COLUMN "shareableListingUrl" TEXT,
  ADD COLUMN "images" JSONB,
  ADD COLUMN "tier" INTEGER,
  ADD COLUMN "scrapedAt" TIMESTAMP(3),
  ADD COLUMN "raw" JSONB,
  ADD COLUMN "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "LocationListing"
SET
  "title" = COALESCE("title", "name"),
  "street" = COALESCE("street", "address"),
  "state" = COALESCE("state", "region");

CREATE INDEX "LocationListing_tenantId_state_city_idx"
  ON "LocationListing"("tenantId", "state", "city");
CREATE INDEX "LocationListing_tenantId_tier_idx"
  ON "LocationListing"("tenantId", "tier");
CREATE INDEX "LocationListing_tenantId_locationType_idx"
  ON "LocationListing"("tenantId", "locationType");

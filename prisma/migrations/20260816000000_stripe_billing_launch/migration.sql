ALTER TABLE "Tenant"
ADD COLUMN "extraSeatCount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Tenant"
ALTER COLUMN "status" SET DEFAULT 'CANCELED';

UPDATE "PlanTier"
SET
  "name" = 'Producer',
  "priceMonthlyCents" = 14900,
  "priceYearlyCents" = 149000,
  "seatLimit" = 1,
  "activeProjectLimit" = 5
WHERE "key" = 'STUDIO';

UPDATE "PlanTier"
SET
  "name" = 'Studio',
  "priceMonthlyCents" = 39900,
  "priceYearlyCents" = 399000,
  "seatLimit" = 5,
  "activeProjectLimit" = NULL
WHERE "key" = 'PRODUCTION';

UPDATE "PlanTier"
SET
  "name" = 'Company',
  "priceMonthlyCents" = 89900,
  "priceYearlyCents" = 899000,
  "seatLimit" = 15,
  "activeProjectLimit" = NULL
WHERE "key" = 'AGENCY';

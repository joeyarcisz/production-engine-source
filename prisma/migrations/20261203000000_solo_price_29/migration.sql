-- Solo drops from $49 to $29 a month ($290 a year), matching PLAN_CATALOG in
-- lib/billing/catalog.ts. The app reads prices from the catalog and Stripe,
-- not from this row; the update keeps the stored row from saying otherwise.
UPDATE "PlanTier"
SET "priceMonthlyCents" = 2900,
    "priceYearlyCents" = 29000,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'SOLO';

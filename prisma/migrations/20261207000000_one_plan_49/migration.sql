-- Production Engine sells one plan: $49 a month or $499 a year, unlimited
-- seats and live jobs. It is stored under the SOLO key, matching PLAN_CATALOG
-- in lib/billing/catalog.ts.
--
-- The seat and job limits read this row before the catalog
-- (lib/billing/capacity.ts, lib/billing/portal-fit.ts), so the row must carry
-- the new limits or every workspace on the plan would stay capped at one seat
-- and three jobs. 10000 is the "unlimited" seat sentinel (UNLIMITED_SEATS);
-- a null job limit is unlimited.
--
-- The retired tiers (STUDIO, PRODUCTION, AGENCY) keep their rows for the
-- workspaces still on them. Nothing sells them any more.
UPDATE "PlanTier"
SET "name" = 'Production Engine',
    "priceMonthlyCents" = 4900,
    "priceYearlyCents" = 49900,
    "seatLimit" = 10000,
    "activeProjectLimit" = NULL,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "key" = 'SOLO';

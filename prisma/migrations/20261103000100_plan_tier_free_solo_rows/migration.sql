-- The Free and Solo plan rows. Plan rows otherwise reach a database only
-- through the hand-run seed (prisma/seed.ts), so Free's limits arrive with the
-- deploy instead of waiting for someone to seed. A plan with no row also falls
-- back to the catalog's limits (lib/billing/capacity.ts), never to unlimited.
--
-- The numbers match PLAN_CATALOG in lib/billing/catalog.ts. ON CONFLICT DO
-- NOTHING leaves a row the seed already wrote untouched; the seed stays the
-- way to change a limit later.
INSERT INTO "PlanTier" ("key", "name", "priceMonthlyCents", "priceYearlyCents", "seatLimit", "activeProjectLimit", "features", "createdAt", "updatedAt")
VALUES
    ('FREE', 'Free', 0, 0, 1, 1, '{}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('SOLO', 'Solo', 4900, 49000, 1, 3, '{}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

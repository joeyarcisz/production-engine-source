-- Free and Solo plan keys (lib/billing/catalog.ts). Additive only.
--
-- A new enum value cannot be used in the transaction that adds it, so the
-- plan rows that use these values are inserted by the next migration.
ALTER TYPE "PlanTierKey" ADD VALUE IF NOT EXISTS 'FREE';
ALTER TYPE "PlanTierKey" ADD VALUE IF NOT EXISTS 'SOLO';

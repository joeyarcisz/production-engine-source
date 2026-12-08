-- The Free plan's status (lib/billing/free-plan.ts). Additive only: a value
-- appended to the enum, no row changes. Nothing writes it until the code that
-- ships with this migration runs.
ALTER TYPE "TenantStatus" ADD VALUE IF NOT EXISTS 'FREE';

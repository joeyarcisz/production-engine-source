-- PostgreSQL cannot use a newly added enum value until this migration commits.
-- Storage and deterministic legacy backfill follow in the next ordered,
-- additive migration.
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'OTHER';

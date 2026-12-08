-- Additive enum value for cash collected outside Production Engine's own
-- invoicing. No existing row changes: nothing writes this value until
-- lib/external-payment.ts does. Postgres 12+ allows ADD VALUE inside the
-- transaction Prisma wraps a migration in, provided the migration does not
-- also USE the new value, which this one does not.
ALTER TYPE "RevenueSourceType" ADD VALUE IF NOT EXISTS 'external_payment';

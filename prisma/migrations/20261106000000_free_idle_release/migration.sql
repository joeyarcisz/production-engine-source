-- A Free workspace that no one signs in to for 60 days becomes read-only and
-- gives its Free spot back, a week after an emailed warning
-- (lib/billing/free-idle.ts). Three nullable columns, safe while the previous
-- build is still serving. No backfill: the sweep stamps freeSince on any Free
-- workspace that has none the first night it runs.

ALTER TABLE "Tenant" ADD COLUMN "freeSince" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN "freeIdleWarnedAt" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN "freeReleasedAt" TIMESTAMP(3);

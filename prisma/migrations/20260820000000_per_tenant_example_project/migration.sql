-- Per-tenant guided example project.
--
-- The guided example is now seeded once per workspace, with ids namespaced on
-- the tenant, because `Project.id` is a GLOBAL primary key and the fixture used
-- to be created with one literal id. Exactly one tenant in the database could
-- hold it, so every self-serve workspace got an onboarding hub with no worked
-- example.
--
-- Both statements are additive. No row is deleted, renamed, or moved between
-- tenants: the tenant that already owns the original `pe-example-*` rows keeps
-- them, and lib/example-project-seed.ts detects that case with a tenant-scoped
-- read before choosing its id namespace.

-- lib/onboarding.ts now finds the example with
-- findFirst({ isExample: true, deletedAt: null }) on every render of
-- /app/getting-started. One row per tenant, so the composite index is what
-- keeps that an index hit instead of a per-tenant project scan.
CREATE INDEX "Project_tenantId_isExample_idx" ON "Project"("tenantId", "isExample");

-- Backfill the marker on any example row that predates it.
--
-- Migration 20260819000000 set `isExample` for the one literal id
-- 'pe-example-project-walkthrough'. This widens that to the `pe-example-`
-- PREFIX, which is what lib/example-project.ts classifies on now. Real projects
-- get a cuid from @default(cuid()) and can never carry this prefix, so the
-- predicate cannot reach a producer's live job and pull its money out of their
-- own reporting -- the exact failure the name heuristic used to cause.
--
-- On the production database this is expected to touch zero rows: the one
-- project that matches was already flagged by 20260819000000. It exists so that
-- any workspace seeded from an older checkout, or restored from a backup taken
-- before that migration, is correct without a manual reseed.
UPDATE "Project"
SET "isExample" = true
WHERE "id" LIKE 'pe-example-%'
  AND "isExample" = false;

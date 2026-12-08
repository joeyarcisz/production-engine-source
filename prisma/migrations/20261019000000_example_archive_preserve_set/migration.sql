-- The Northstar example's archive record in workspaces that already exist
-- gets the preserve set the seed now writes for new ones.
--
-- lib/wrap-packet.ts counts an archive record's `preserveSet` only in its nine
-- categories (WRAP_PRESERVE_SET_CATEGORIES), and the Archive page drops
-- anything else. The seed first wrote free-text labels ("camera masters",
-- "final masters" and so on), so the example's archive read as holding
-- nothing and its wrap packet listed every category as missing.
--
-- Data only. No schema change, no new column, nothing dropped.
--
-- Two guards, as in 20261018000000_example_logos_and_safety_backfill:
--
--   1. `id LIKE 'pe-example-%archive-primary'`. A row a producer created
--      cannot carry the prefix.
--   2. The value has to still be exactly what the seed first wrote. If anybody
--      changed it, the guard fails and their value stands. That also makes
--      this safe to re-run.

UPDATE "ArchiveRecord"
SET "preserveSet" = '["budget", "cos", "schedule", "dprs", "masters", "archive_note"]'::jsonb
WHERE "id" LIKE 'pe-example-%archive-primary'
  AND "preserveSet" = '["camera masters", "audio masters", "project files", "final masters", "release evidence"]'::jsonb;

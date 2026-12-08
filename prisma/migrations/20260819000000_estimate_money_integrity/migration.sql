-- Estimate money integrity.
--
-- Both columns are additive. `Estimate` gets two nullable timestamps; `Project`
-- gets a boolean with a default, which Postgres 11+ applies without rewriting
-- the table, so existing rows are valid the moment the column exists.

-- The shoot window an estimate was scoped against. Nullable: every existing row
-- predates the column and none of them knows its own dates.
ALTER TABLE "Estimate" ADD COLUMN "shootStartDate" TIMESTAMP(3);
ALTER TABLE "Estimate" ADD COLUMN "shootEndDate" TIMESTAMP(3);

-- Explicit example/fixture marker, replacing a name heuristic that could
-- misclassify a real project.
ALTER TABLE "Project" ADD COLUMN "isExample" BOOLEAN NOT NULL DEFAULT false;

-- Backfill by exactly the rule the heuristic applied, so that no row's
-- classification changes on deploy: the seeded walkthrough project by its
-- stable id, and bracketed audit fixtures by their name. The name test runs
-- ONCE, here, against rows that already exist. From this point the column is
-- the only input, and a project named "[HOLD] Acme Spot" created after this
-- migration is real money.
--
-- This deliberately preserves the misclassification for any EXISTING real job
-- that happens to be bracket-named. Reclassifying those here would silently
-- move a producer's reported totals on deploy day, which is the same kind of
-- unannounced change the original defect was. The difference is that the state
-- is now a column: it can be read, and it can be corrected.
UPDATE "Project"
SET "isExample" = true
WHERE "id" = 'pe-example-project-walkthrough'
   OR "name" ~ '^\[[A-Z0-9-]+\]';

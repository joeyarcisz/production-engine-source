-- Market benchmark ranges on a catalog item.
--
-- The workspace's own low/high already live on this table. These four record
-- what the wider market charges for the same line, so an estimate can show a
-- rate against its market instead of against nothing. Regional means the
-- workspace's own market; national is the whole country.
--
-- Units follow every other rate column here: integer cents, or basis points on
-- a PERCENT_OF_* item.
--
-- Every column is nullable with no default, so this is additive: no existing
-- row changes and no read that does not name these columns is affected.
ALTER TABLE "CatalogItem"
  ADD COLUMN "regionalLowRateCents"  INTEGER,
  ADD COLUMN "regionalHighRateCents" INTEGER,
  ADD COLUMN "nationalLowRateCents"  INTEGER,
  ADD COLUMN "nationalHighRateCents" INTEGER,
  ADD COLUMN "benchmarkSource"       TEXT,
  ADD COLUMN "benchmarkAsOf"         TEXT;

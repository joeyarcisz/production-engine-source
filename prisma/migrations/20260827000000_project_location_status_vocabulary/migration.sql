-- ProjectLocationStatus had been given LocationStatus's vocabulary. The
-- Locations tab offers SCOUTING, HOLD, CONFIRMED, NEEDS_PERMIT, BLOCKED and
-- RELEASED, and the production book colors those six; the type held
-- CONSIDERING, SCOUTING, OPTIONED, CONFIRMED, RELEASED, HOLD, CONTRACTED,
-- REJECTED and WRAPPED. Picking "Needs Permit" or "Needs attention" therefore
-- fell through the API's normalizer and saved as SCOUTING.
--
-- Postgres cannot drop a value from an enum, so the type is rebuilt. The USING
-- clause maps the five values the UI cannot show onto the nearest one it can,
-- so a row written between this being authored and deployed still lands
-- somewhere the producer can see and edit.

ALTER TYPE "ProjectLocationStatus" RENAME TO "ProjectLocationStatus_old";

CREATE TYPE "ProjectLocationStatus" AS ENUM (
  'SCOUTING',
  'HOLD',
  'CONFIRMED',
  'NEEDS_PERMIT',
  'BLOCKED',
  'RELEASED'
);

ALTER TABLE "ProjectLocation" ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "ProjectLocation"
  ALTER COLUMN "status" TYPE "ProjectLocationStatus"
  USING (
    CASE "status"::text
      WHEN 'CONSIDERING' THEN 'SCOUTING'
      WHEN 'OPTIONED'    THEN 'HOLD'
      WHEN 'CONTRACTED'  THEN 'CONFIRMED'
      WHEN 'REJECTED'    THEN 'RELEASED'
      WHEN 'WRAPPED'     THEN 'RELEASED'
      ELSE "status"::text
    END
  )::"ProjectLocationStatus";

ALTER TABLE "ProjectLocation" ALTER COLUMN "status" SET DEFAULT 'SCOUTING';

DROP TYPE "ProjectLocationStatus_old";

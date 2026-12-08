-- Projects start in pre-production, not the spine value ACTIVE.
--
-- ACTIVE was the column default and what accepting an estimate, turning a
-- brief into a project and approving a client-options link wrote. The
-- Projects list offers only the lifecycle statuses, so an ACTIVE row showed
-- "Pre-Production" in its status menu without being it, could not be set to
-- it, and was left out of the Pre-Production count. Every reader that counts
-- open work already lists pre_production beside ACTIVE (lib/on-set.ts,
-- lib/onboarding.ts), and the inactive lists name neither, so moving the rows
-- drops nothing from any view.

-- AlterTable
ALTER TABLE "Project" ALTER COLUMN "status" SET DEFAULT 'pre_production';

-- Existing rows. updatedAt is left alone so the list keeps its order.
UPDATE "Project" SET "status" = 'pre_production' WHERE "status" = 'ACTIVE';

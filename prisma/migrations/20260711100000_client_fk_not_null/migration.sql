-- Client-FK Migration B: flip Brief/Estimate/Project.clientId NOT NULL and
-- SetNull → Restrict. Includes an idempotent in-migration backfill so rows
-- created between the manual backfill (scripts/backfill-client-fk.ts) and
-- this deploy cannot fail the SET NOT NULL: every tenant with orphan rows
-- gets its reserved "Unassigned" default client, and orphans adopt it.

-- Backfill step 1: ensure a default client for every tenant that has orphans.
INSERT INTO "Client" ("id", "tenantId", "name", "isDefault", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, t."id", 'Unassigned', true, now(), now()
FROM "Tenant" t
WHERE NOT EXISTS (SELECT 1 FROM "Client" c WHERE c."tenantId" = t."id" AND c."isDefault" = true)
  AND (
    EXISTS (SELECT 1 FROM "Brief" b WHERE b."tenantId" = t."id" AND b."clientId" IS NULL)
    OR EXISTS (SELECT 1 FROM "Estimate" e WHERE e."tenantId" = t."id" AND e."clientId" IS NULL)
    OR EXISTS (SELECT 1 FROM "Project" p WHERE p."tenantId" = t."id" AND p."clientId" IS NULL)
  )
ON CONFLICT ("tenantId", "name") DO UPDATE SET "isDefault" = true;

-- Backfill step 2: orphans adopt their tenant's default client.
UPDATE "Brief" b SET "clientId" = c."id"
FROM "Client" c WHERE b."clientId" IS NULL AND c."tenantId" = b."tenantId" AND c."isDefault" = true;
UPDATE "Estimate" e SET "clientId" = c."id"
FROM "Client" c WHERE e."clientId" IS NULL AND c."tenantId" = e."tenantId" AND c."isDefault" = true;
UPDATE "Project" p SET "clientId" = c."id"
FROM "Client" c WHERE p."clientId" IS NULL AND c."tenantId" = p."tenantId" AND c."isDefault" = true;

-- DropForeignKey
ALTER TABLE "Brief" DROP CONSTRAINT "Brief_clientId_fkey";

-- DropForeignKey
ALTER TABLE "Estimate" DROP CONSTRAINT "Estimate_clientId_fkey";

-- DropForeignKey
ALTER TABLE "Project" DROP CONSTRAINT "Project_clientId_fkey";

-- AlterTable
ALTER TABLE "Brief" ALTER COLUMN "clientId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Estimate" ALTER COLUMN "clientId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Project" ALTER COLUMN "clientId" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "Brief" ADD CONSTRAINT "Brief_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Estimate" ADD CONSTRAINT "Estimate_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


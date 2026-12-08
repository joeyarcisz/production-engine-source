ALTER TABLE "Permit"
ADD COLUMN "jurisdiction" TEXT,
ADD COLUMN "name" TEXT;

UPDATE "Permit"
SET "jurisdiction" = "authority"
WHERE "jurisdiction" IS NULL;

UPDATE "Permit"
SET "name" = INITCAP(REPLACE("kind"::text, '_', ' '))
WHERE "name" IS NULL;

CREATE INDEX "Permit_tenantId_jurisdiction_idx"
ON "Permit"("tenantId", "jurisdiction");

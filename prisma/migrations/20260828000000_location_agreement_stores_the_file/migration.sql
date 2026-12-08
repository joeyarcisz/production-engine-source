-- The Locations tab has always recorded a location agreement by uploading a
-- PDF and posting { fileName, fileUrl, fileType }. This table had none of those
-- columns, so every upload answered 400 "Title is required" and nothing was
-- ever written. The table held 0 rows in every tenant when this migration was
-- authored, so the dropped columns are dropping nothing: title, documentId,
-- effectiveAt, expiresAt and notes had no writer and no reader.

DROP INDEX IF EXISTS "LocationAgreement_tenantId_documentId_idx";

ALTER TABLE "LocationAgreement"
  DROP CONSTRAINT IF EXISTS "LocationAgreement_documentId_fkey";

ALTER TABLE "LocationAgreement"
  DROP COLUMN IF EXISTS "title",
  DROP COLUMN IF EXISTS "documentId",
  DROP COLUMN IF EXISTS "effectiveAt",
  DROP COLUMN IF EXISTS "expiresAt",
  DROP COLUMN IF EXISTS "notes",
  ADD COLUMN "fileName" TEXT NOT NULL,
  ADD COLUMN "fileUrl" TEXT NOT NULL,
  ADD COLUMN "fileType" TEXT NOT NULL;

-- The status vocabulary is uppercase everywhere a human can see it. The old
-- default wrote 'draft', which readiness only tolerated because it uppercased
-- before comparing.
ALTER TABLE "LocationAgreement" ALTER COLUMN "status" SET DEFAULT 'DRAFT';

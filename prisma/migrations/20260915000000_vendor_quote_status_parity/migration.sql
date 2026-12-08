ALTER TABLE "VendorQuote"
ALTER COLUMN "status" DROP DEFAULT;

ALTER TYPE "VendorQuoteStatus"
RENAME TO "VendorQuoteStatus_old";

CREATE TYPE "VendorQuoteStatus" AS ENUM (
  'draft',
  'open',
  'accepted',
  'rejected',
  'expired',
  'converted'
);

ALTER TABLE "VendorQuote"
ALTER COLUMN "status" TYPE "VendorQuoteStatus"
USING (
  CASE "status"::text
    WHEN 'DRAFT' THEN 'draft'
    WHEN 'RECEIVED' THEN 'open'
    WHEN 'ACCEPTED' THEN 'accepted'
    WHEN 'REJECTED' THEN 'rejected'
    WHEN 'EXPIRED' THEN 'expired'
    WHEN 'CONVERTED' THEN 'converted'
    ELSE "status"::text
  END
)::"VendorQuoteStatus";

ALTER TABLE "VendorQuote"
ALTER COLUMN "status" SET DEFAULT 'draft';

DROP TYPE "VendorQuoteStatus_old";

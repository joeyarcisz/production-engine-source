ALTER TABLE "VendorCommitment"
ALTER COLUMN "status" DROP DEFAULT;

ALTER TYPE "VendorCommitmentStatus"
RENAME TO "VendorCommitmentStatus_old";

CREATE TYPE "VendorCommitmentStatus" AS ENUM (
  'proposed',
  'booked',
  'active',
  'fulfilled',
  'cancelled'
);

ALTER TABLE "VendorCommitment"
ALTER COLUMN "status" TYPE "VendorCommitmentStatus"
USING (
  CASE "status"::text
    WHEN 'completed' THEN 'fulfilled'
    ELSE "status"::text
  END
)::"VendorCommitmentStatus";

ALTER TABLE "VendorCommitment"
ALTER COLUMN "status" SET DEFAULT 'booked';

DROP TYPE "VendorCommitmentStatus_old";

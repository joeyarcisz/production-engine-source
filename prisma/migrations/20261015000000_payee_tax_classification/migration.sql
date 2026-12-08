-- CreateEnum
CREATE TYPE "TaxClassification" AS ENUM ('INDIVIDUAL', 'C_CORPORATION', 'S_CORPORATION', 'PARTNERSHIP', 'TRUST_ESTATE', 'LLC_C_CORPORATION', 'LLC_S_CORPORATION', 'LLC_PARTNERSHIP', 'OTHER');

-- AlterTable
ALTER TABLE "Vendor" ADD COLUMN     "taxClassification" "TaxClassification",
ADD COLUMN     "w9OnFile" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "CrewMember" ADD COLUMN     "taxClassification" "TaxClassification";


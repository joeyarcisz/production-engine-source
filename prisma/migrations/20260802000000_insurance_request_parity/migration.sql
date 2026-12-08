ALTER TYPE "COIStatus" ADD VALUE IF NOT EXISTS 'requested';
ALTER TYPE "COIStatus" ADD VALUE IF NOT EXISTS 'certificate_received';
ALTER TYPE "COIStatus" ADD VALUE IF NOT EXISTS 'endorsement_pending';
ALTER TYPE "COIStatus" ADD VALUE IF NOT EXISTS 'endorsement_issued';
ALTER TYPE "COIStatus" ADD VALUE IF NOT EXISTS 'declined';

CREATE TABLE "InsuranceRequest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "triggerKind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "requestedByUserId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InsuranceRequest_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "COIRecord"
ADD COLUMN "insuranceRequestId" TEXT,
ADD COLUMN "namedInsureds" JSONB,
ADD COLUMN "certificateReceivedAt" TIMESTAMP(3),
ADD COLUMN "endorsementReceivedAt" TIMESTAMP(3);

INSERT INTO "InsuranceRequest" (
    "id", "tenantId", "projectId", "triggerKind", "description",
    "requestedAt", "createdAt", "updatedAt"
)
SELECT
    'insurance_' || "id",
    "tenantId",
    "projectId",
    'other',
    COALESCE(NULLIF("holderName", ''), 'Insurance certificate'),
    COALESCE("requestedAt", "createdAt"),
    "createdAt",
    "updatedAt"
FROM "COIRecord";

UPDATE "COIRecord"
SET "insuranceRequestId" = 'insurance_' || "id"
WHERE "insuranceRequestId" IS NULL;

CREATE INDEX "InsuranceRequest_tenantId_projectId_idx"
ON "InsuranceRequest"("tenantId", "projectId");
CREATE INDEX "InsuranceRequest_tenantId_triggerKind_idx"
ON "InsuranceRequest"("tenantId", "triggerKind");
CREATE INDEX "COIRecord_tenantId_insuranceRequestId_idx"
ON "COIRecord"("tenantId", "insuranceRequestId");

ALTER TABLE "InsuranceRequest"
ADD CONSTRAINT "InsuranceRequest_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "COIRecord"
ADD CONSTRAINT "COIRecord_insuranceRequestId_fkey"
FOREIGN KEY ("insuranceRequestId") REFERENCES "InsuranceRequest"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

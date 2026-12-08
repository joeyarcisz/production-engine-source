-- Restore the donor Traffic cockpit's asset-identifier registry with the
-- Production Engine tenant boundary.
CREATE TABLE "AssetIdentifier" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deliverableId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetIdentifier_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AssetIdentifier_tenantId_deliverableId_idx"
ON "AssetIdentifier"("tenantId", "deliverableId");

CREATE INDEX "AssetIdentifier_tenantId_kind_value_idx"
ON "AssetIdentifier"("tenantId", "kind", "value");

CREATE INDEX "AssetIdentifier_tenantId_idx"
ON "AssetIdentifier"("tenantId");

ALTER TABLE "AssetIdentifier"
ADD CONSTRAINT "AssetIdentifier_deliverableId_fkey"
FOREIGN KEY ("deliverableId") REFERENCES "Deliverable"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

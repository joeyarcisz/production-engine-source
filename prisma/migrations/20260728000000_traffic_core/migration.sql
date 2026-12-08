CREATE TYPE "VersionStatus" AS ENUM ('wip', 'review', 'finishsafe', 'releasesafe', 'delivered');
CREATE TYPE "QCResult" AS ENUM ('pending', 'passed', 'failed', 'waived');
CREATE TYPE "DeliveryLane" AS ENUM ('broadcast', 'paid_social', 'organic_social', 'web', 'ctv', 'ecommerce', 'in_store', 'internal', 'creator_handoff', 'other');
CREATE TYPE "RoundKind" AS ENUM ('assembly', 'client_creative', 'finish', 'release');
CREATE TYPE "RightsState" AS ENUM ('internal', 'finish_safe', 'release_safe', 'expired');

CREATE TABLE "VersionVariant" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "deliverableId" TEXT NOT NULL, "projectId" TEXT NOT NULL,
  "label" TEXT NOT NULL, "runtimeSeconds" INTEGER NOT NULL, "aspectRatio" TEXT NOT NULL, "language" TEXT NOT NULL,
  "legalState" TEXT NOT NULL, "rightsState" "RightsState" NOT NULL DEFAULT 'internal',
  "deliveryLane" "DeliveryLane" NOT NULL, "status" "VersionStatus" NOT NULL DEFAULT 'wip',
  "parentVersionId" TEXT, "ownerUserId" TEXT, "dueDate" TIMESTAMP(3), "fileName" TEXT,
  "versionTag" TEXT NOT NULL DEFAULT 'v01', "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VersionVariant_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "LocalizationVariant" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "versionVariantId" TEXT NOT NULL, "language" TEXT NOT NULL,
  "kind" TEXT NOT NULL, "fileUrl" TEXT, "notes" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "LocalizationVariant_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "LegalCopyVariant" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "versionVariantId" TEXT NOT NULL, "label" TEXT NOT NULL,
  "bodyText" TEXT NOT NULL, "substantiationUrl" TEXT, "approvedByUserId" TEXT, "approvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LegalCopyVariant_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "TrafficPackage" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "versionVariantId" TEXT NOT NULL, "destination" TEXT NOT NULL,
  "specUrl" TEXT, "fileName" TEXT, "fileUrl" TEXT, "packagedAt" TIMESTAMP(3), "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TrafficPackage_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "QCPass" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "versionVariantId" TEXT NOT NULL, "round" "RoundKind" NOT NULL,
  "result" "QCResult" NOT NULL DEFAULT 'pending', "checklist" JSONB, "reviewerName" TEXT, "reviewerUserId" TEXT,
  "notes" TEXT, "waivedReason" TEXT, "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "QCPass_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "DeliveryReceipt" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "trafficPackageId" TEXT NOT NULL,
  "deliveredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "destination" TEXT NOT NULL,
  "confirmationToken" TEXT NOT NULL, "confirmationSource" TEXT NOT NULL, "deliveredByUserId" TEXT,
  "notes" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DeliveryReceipt_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "RightsWindow" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "deliverableId" TEXT NOT NULL, "projectId" TEXT NOT NULL,
  "mediaScope" TEXT NOT NULL, "territory" TEXT NOT NULL, "startsAt" TIMESTAMP(3) NOT NULL, "endsAt" TIMESTAMP(3) NOT NULL,
  "renewalTerms" TEXT, "notes" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "RightsWindow_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ExpirationEvent" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "rightsWindowId" TEXT NOT NULL, "daysBefore" INTEGER NOT NULL,
  "firedAt" TIMESTAMP(3), "acknowledgedAt" TIMESTAMP(3), "acknowledgedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExpirationEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "VersionVariant_tenantId_deliverableId_idx" ON "VersionVariant"("tenantId", "deliverableId");
CREATE INDEX "VersionVariant_tenantId_projectId_status_idx" ON "VersionVariant"("tenantId", "projectId", "status");
CREATE INDEX "VersionVariant_tenantId_parentVersionId_idx" ON "VersionVariant"("tenantId", "parentVersionId");
CREATE INDEX "VersionVariant_tenantId_deliveryLane_idx" ON "VersionVariant"("tenantId", "deliveryLane");
CREATE INDEX "LocalizationVariant_tenantId_versionVariantId_idx" ON "LocalizationVariant"("tenantId", "versionVariantId");
CREATE INDEX "LegalCopyVariant_tenantId_versionVariantId_idx" ON "LegalCopyVariant"("tenantId", "versionVariantId");
CREATE INDEX "TrafficPackage_tenantId_versionVariantId_idx" ON "TrafficPackage"("tenantId", "versionVariantId");
CREATE INDEX "TrafficPackage_tenantId_destination_idx" ON "TrafficPackage"("tenantId", "destination");
CREATE INDEX "QCPass_tenantId_versionVariantId_idx" ON "QCPass"("tenantId", "versionVariantId");
CREATE INDEX "QCPass_tenantId_round_result_idx" ON "QCPass"("tenantId", "round", "result");
CREATE INDEX "DeliveryReceipt_tenantId_trafficPackageId_idx" ON "DeliveryReceipt"("tenantId", "trafficPackageId");
CREATE INDEX "DeliveryReceipt_tenantId_deliveredAt_idx" ON "DeliveryReceipt"("tenantId", "deliveredAt");
CREATE INDEX "RightsWindow_tenantId_deliverableId_idx" ON "RightsWindow"("tenantId", "deliverableId");
CREATE INDEX "RightsWindow_tenantId_projectId_endsAt_idx" ON "RightsWindow"("tenantId", "projectId", "endsAt");
CREATE INDEX "ExpirationEvent_tenantId_rightsWindowId_daysBefore_idx" ON "ExpirationEvent"("tenantId", "rightsWindowId", "daysBefore");
CREATE INDEX "ExpirationEvent_tenantId_firedAt_acknowledgedAt_idx" ON "ExpirationEvent"("tenantId", "firedAt", "acknowledgedAt");

ALTER TABLE "VersionVariant" ADD CONSTRAINT "VersionVariant_deliverableId_fkey" FOREIGN KEY ("deliverableId") REFERENCES "Deliverable"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VersionVariant" ADD CONSTRAINT "VersionVariant_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VersionVariant" ADD CONSTRAINT "VersionVariant_parentVersionId_fkey" FOREIGN KEY ("parentVersionId") REFERENCES "VersionVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LocalizationVariant" ADD CONSTRAINT "LocalizationVariant_versionVariantId_fkey" FOREIGN KEY ("versionVariantId") REFERENCES "VersionVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LegalCopyVariant" ADD CONSTRAINT "LegalCopyVariant_versionVariantId_fkey" FOREIGN KEY ("versionVariantId") REFERENCES "VersionVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TrafficPackage" ADD CONSTRAINT "TrafficPackage_versionVariantId_fkey" FOREIGN KEY ("versionVariantId") REFERENCES "VersionVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "QCPass" ADD CONSTRAINT "QCPass_versionVariantId_fkey" FOREIGN KEY ("versionVariantId") REFERENCES "VersionVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeliveryReceipt" ADD CONSTRAINT "DeliveryReceipt_trafficPackageId_fkey" FOREIGN KEY ("trafficPackageId") REFERENCES "TrafficPackage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RightsWindow" ADD CONSTRAINT "RightsWindow_deliverableId_fkey" FOREIGN KEY ("deliverableId") REFERENCES "Deliverable"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RightsWindow" ADD CONSTRAINT "RightsWindow_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExpirationEvent" ADD CONSTRAINT "ExpirationEvent_rightsWindowId_fkey" FOREIGN KEY ("rightsWindowId") REFERENCES "RightsWindow"("id") ON DELETE CASCADE ON UPDATE CASCADE;

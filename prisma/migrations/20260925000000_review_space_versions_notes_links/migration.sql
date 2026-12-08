-- CreateEnum
CREATE TYPE "ReviewNoteAuthor" AS ENUM ('TEAM', 'CLIENT');

-- CreateTable
CREATE TABLE "DeliverableVersion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deliverableId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "fileName" TEXT NOT NULL,
    "blobUrl" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER,
    "durationMs" INTEGER,
    "frameRate" DOUBLE PRECISION NOT NULL DEFAULT 24,
    "width" INTEGER,
    "height" INTEGER,
    "uploadedByUserId" TEXT,
    "uploadedByName" TEXT NOT NULL,
    "decision" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliverableVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewNote" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deliverableVersionId" TEXT NOT NULL,
    "parentId" TEXT,
    "timeMs" INTEGER,
    "endTimeMs" INTEGER,
    "body" TEXT NOT NULL,
    "annotation" JSONB,
    "authorKind" "ReviewNoteAuthor" NOT NULL,
    "authorName" TEXT NOT NULL,
    "authorUserId" TEXT,
    "reviewLinkId" TEXT,
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByName" TEXT,
    "carriedFromNoteId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReviewNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewLink" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deliverableId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "label" TEXT,
    "passphraseHash" TEXT,
    "allowComments" BOOLEAN NOT NULL DEFAULT true,
    "allowDownload" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "lastViewedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DeliverableVersion_tenantId_deliverableId_idx" ON "DeliverableVersion"("tenantId", "deliverableId");

-- CreateIndex
CREATE UNIQUE INDEX "DeliverableVersion_tenantId_deliverableId_versionNumber_key" ON "DeliverableVersion"("tenantId", "deliverableId", "versionNumber");

-- CreateIndex
CREATE INDEX "ReviewNote_tenantId_deliverableVersionId_timeMs_idx" ON "ReviewNote"("tenantId", "deliverableVersionId", "timeMs");

-- CreateIndex
CREATE INDEX "ReviewNote_tenantId_parentId_idx" ON "ReviewNote"("tenantId", "parentId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewLink_token_key" ON "ReviewLink"("token");

-- CreateIndex
CREATE INDEX "ReviewLink_tenantId_deliverableId_idx" ON "ReviewLink"("tenantId", "deliverableId");

-- AddForeignKey
ALTER TABLE "DeliverableVersion" ADD CONSTRAINT "DeliverableVersion_deliverableId_fkey" FOREIGN KEY ("deliverableId") REFERENCES "Deliverable"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewNote" ADD CONSTRAINT "ReviewNote_deliverableVersionId_fkey" FOREIGN KEY ("deliverableVersionId") REFERENCES "DeliverableVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewNote" ADD CONSTRAINT "ReviewNote_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ReviewNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewLink" ADD CONSTRAINT "ReviewLink_deliverableId_fkey" FOREIGN KEY ("deliverableId") REFERENCES "Deliverable"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Module 7 Library: additive tenant-owned reusable collateral and shares.
CREATE TABLE "CompanyDocument" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'General',
  "description" TEXT,
  "html" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "CompanyDocument_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CompanyDocumentShare" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "companyDocumentId" TEXT NOT NULL,
  "token" TEXT NOT NULL,
  "label" TEXT,
  "recipientName" TEXT,
  "recipientEmail" TEXT,
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "lastEmailSentAt" TIMESTAMP(3),
  "lastEmailProviderId" TEXT,
  "lastEmailError" TEXT,
  "viewCount" INTEGER NOT NULL DEFAULT 0,
  "lastViewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CompanyDocumentShare_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CompanyDocument_tenantId_slug_key" ON "CompanyDocument"("tenantId", "slug");
CREATE INDEX "CompanyDocument_tenantId_sortOrder_idx" ON "CompanyDocument"("tenantId", "sortOrder");
CREATE INDEX "CompanyDocument_tenantId_deletedAt_idx" ON "CompanyDocument"("tenantId", "deletedAt");
CREATE UNIQUE INDEX "CompanyDocumentShare_token_key" ON "CompanyDocumentShare"("token");
CREATE INDEX "CompanyDocumentShare_tenantId_companyDocumentId_idx" ON "CompanyDocumentShare"("tenantId", "companyDocumentId");
CREATE INDEX "CompanyDocumentShare_tenantId_createdAt_idx" ON "CompanyDocumentShare"("tenantId", "createdAt");
ALTER TABLE "CompanyDocumentShare" ADD CONSTRAINT "CompanyDocumentShare_companyDocumentId_fkey" FOREIGN KEY ("companyDocumentId") REFERENCES "CompanyDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

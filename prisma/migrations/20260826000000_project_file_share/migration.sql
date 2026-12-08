-- CreateTable
-- A no-login link to one project file. The donor serves project files from a
-- public route where the file's cuid is the whole capability: it appears in
-- admin URLs, it cannot expire, and it cannot be revoked. This mirrors
-- CompanyDocumentShare instead, which PE already had: an unguessable token, an
-- optional expiry, a revoke, and a view count.
CREATE TABLE "ProjectFileShare" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectFileId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "label" TEXT,
    "recipientName" TEXT,
    "createdByUserId" TEXT,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "lastViewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectFileShare_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
-- Global unique, not tenant-scoped: the token IS the tenant resolution, the
-- same exemption ApprovalToken and CompanyDocumentShare.token carry.
CREATE UNIQUE INDEX "ProjectFileShare_token_key" ON "ProjectFileShare"("token");

-- CreateIndex
CREATE INDEX "ProjectFileShare_tenantId_projectFileId_idx" ON "ProjectFileShare"("tenantId", "projectFileId");

-- CreateIndex
CREATE INDEX "ProjectFileShare_tenantId_createdAt_idx" ON "ProjectFileShare"("tenantId", "createdAt");

-- AddForeignKey
-- Cascade: a deleted file takes its links with it, so a revoked-by-deletion
-- link cannot outlive the thing it pointed at.
ALTER TABLE "ProjectFileShare" ADD CONSTRAINT "ProjectFileShare_projectFileId_fkey" FOREIGN KEY ("projectFileId") REFERENCES "ProjectFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

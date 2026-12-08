CREATE TABLE "ClientUser" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "company" TEXT,
  "passwordHash" TEXT,
  "role" TEXT NOT NULL DEFAULT 'primary',
  "setupToken" TEXT,
  "setupTokenExpiresAt" TIMESTAMP(3),
  "lastLoginAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ClientUser_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClientAccessCode" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "label" TEXT,
  "expiresAt" TIMESTAMP(3),
  "maxUses" INTEGER,
  "useCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClientAccessCode_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClientSession" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "token" TEXT NOT NULL,
  "clientUserId" TEXT,
  "accessCodeId" TEXT,
  "projectId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastActive" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClientSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClientProjectAccess" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "clientUserId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'viewer',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClientProjectAccess_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClientPortalConfig" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "stage" TEXT NOT NULL DEFAULT 'discovery',
  "description" TEXT,
  "milestones" JSONB NOT NULL DEFAULT '[]',
  "heroImage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ClientPortalConfig_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PortalAsset" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "stage" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "fileSize" INTEGER NOT NULL,
  "fileType" TEXT NOT NULL,
  "blobUrl" TEXT NOT NULL,
  "uploadedBy" TEXT NOT NULL,
  "uploadedByName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortalAsset_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DownloadableFile" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "deliverableId" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "fileSize" INTEGER NOT NULL,
  "fileType" TEXT NOT NULL,
  "blobUrl" TEXT NOT NULL,
  "formatLabel" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "downloadToken" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DownloadableFile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ClientUser_setupToken_key" ON "ClientUser"("setupToken");
CREATE UNIQUE INDEX "ClientUser_tenantId_email_key" ON "ClientUser"("tenantId", "email");
CREATE INDEX "ClientUser_tenantId_idx" ON "ClientUser"("tenantId");
CREATE UNIQUE INDEX "ClientAccessCode_code_key" ON "ClientAccessCode"("code");
CREATE INDEX "ClientAccessCode_tenantId_projectId_idx" ON "ClientAccessCode"("tenantId", "projectId");
CREATE UNIQUE INDEX "ClientSession_token_key" ON "ClientSession"("token");
CREATE INDEX "ClientSession_tenantId_expiresAt_idx" ON "ClientSession"("tenantId", "expiresAt");
CREATE INDEX "ClientSession_clientUserId_idx" ON "ClientSession"("clientUserId");
CREATE INDEX "ClientSession_accessCodeId_idx" ON "ClientSession"("accessCodeId");
CREATE UNIQUE INDEX "ClientProjectAccess_tenantId_clientUserId_projectId_key" ON "ClientProjectAccess"("tenantId", "clientUserId", "projectId");
CREATE INDEX "ClientProjectAccess_tenantId_projectId_idx" ON "ClientProjectAccess"("tenantId", "projectId");
CREATE UNIQUE INDEX "ClientPortalConfig_tenantId_projectId_key" ON "ClientPortalConfig"("tenantId", "projectId");
CREATE UNIQUE INDEX "ClientPortalConfig_projectId_key" ON "ClientPortalConfig"("projectId");
CREATE INDEX "ClientPortalConfig_tenantId_idx" ON "ClientPortalConfig"("tenantId");
CREATE INDEX "PortalAsset_tenantId_projectId_stage_idx" ON "PortalAsset"("tenantId", "projectId", "stage");
CREATE UNIQUE INDEX "DownloadableFile_downloadToken_key" ON "DownloadableFile"("downloadToken");
CREATE INDEX "DownloadableFile_tenantId_deliverableId_idx" ON "DownloadableFile"("tenantId", "deliverableId");

ALTER TABLE "ClientUser" ADD CONSTRAINT "ClientUser_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientAccessCode" ADD CONSTRAINT "ClientAccessCode_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientAccessCode" ADD CONSTRAINT "ClientAccessCode_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientSession" ADD CONSTRAINT "ClientSession_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientSession" ADD CONSTRAINT "ClientSession_clientUserId_fkey" FOREIGN KEY ("clientUserId") REFERENCES "ClientUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientSession" ADD CONSTRAINT "ClientSession_accessCodeId_fkey" FOREIGN KEY ("accessCodeId") REFERENCES "ClientAccessCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClientProjectAccess" ADD CONSTRAINT "ClientProjectAccess_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientProjectAccess" ADD CONSTRAINT "ClientProjectAccess_clientUserId_fkey" FOREIGN KEY ("clientUserId") REFERENCES "ClientUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientProjectAccess" ADD CONSTRAINT "ClientProjectAccess_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientPortalConfig" ADD CONSTRAINT "ClientPortalConfig_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientPortalConfig" ADD CONSTRAINT "ClientPortalConfig_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PortalAsset" ADD CONSTRAINT "PortalAsset_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PortalAsset" ADD CONSTRAINT "PortalAsset_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DownloadableFile" ADD CONSTRAINT "DownloadableFile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DownloadableFile" ADD CONSTRAINT "DownloadableFile_deliverableId_fkey" FOREIGN KEY ("deliverableId") REFERENCES "Deliverable"("id") ON DELETE CASCADE ON UPDATE CASCADE;

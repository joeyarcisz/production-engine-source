-- Module 10 System / Integrations. Additive except for correcting the default
-- timezone used only for newly provisioned tenant configs; existing rows stay unchanged.
ALTER TABLE "TenantConfig" ALTER COLUMN "ianaTimezone" SET DEFAULT 'UTC';

CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

ALTER TABLE "Membership"
ADD COLUMN "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN "billable" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "MembershipInvite" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "MembershipRole" NOT NULL DEFAULT 'MEMBER',
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "invitedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MembershipInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MembershipInvite_tokenHash_key" ON "MembershipInvite"("tokenHash");
CREATE INDEX "MembershipInvite_tenantId_email_idx" ON "MembershipInvite"("tenantId", "email");
CREATE INDEX "MembershipInvite_tenantId_expiresAt_idx" ON "MembershipInvite"("tenantId", "expiresAt");
CREATE UNIQUE INDEX "MembershipInvite_tenantId_email_live_key"
ON "MembershipInvite"("tenantId", "email")
WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL;
ALTER TABLE "MembershipInvite" ADD CONSTRAINT "MembershipInvite_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "TenantIntegration" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "transport" TEXT NOT NULL DEFAULT 'http',
    "serverUrl" TEXT,
    "authType" TEXT NOT NULL DEFAULT 'none',
    "encryptedCredentials" BYTEA,
    "status" TEXT NOT NULL DEFAULT 'configured',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "lastTestedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TenantIntegration_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TenantIntegration_tenantId_slug_key"
ON "TenantIntegration"("tenantId", "slug");

CREATE INDEX "TenantIntegration_tenantId_provider_idx"
ON "TenantIntegration"("tenantId", "provider");

CREATE INDEX "TenantIntegration_tenantId_enabled_idx"
ON "TenantIntegration"("tenantId", "enabled");

ALTER TABLE "TenantIntegration"
ADD CONSTRAINT "TenantIntegration_tenantId_fkey"
FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

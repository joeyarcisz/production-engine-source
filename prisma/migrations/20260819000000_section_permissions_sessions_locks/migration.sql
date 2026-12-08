-- Authority isolation inside a tenant: section grants, a session registry,
-- and a cron lock. Additive only: no column is dropped, no column is made
-- NOT NULL on an existing table, and nothing here rewrites an existing row's
-- meaning.

-- ---------------------------------------------------------------------------
-- 1. Session registry.
-- ---------------------------------------------------------------------------
-- The pe_session cookie is a stateless signed token, so until now a workspace
-- owner could not see who was signed in and could not cut one device off. Each
-- issued token now carries this row's id, and the auth seam refuses a token
-- whose row is missing, revoked, or expired.
CREATE TABLE "UserSession" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenVersion" INTEGER NOT NULL DEFAULT 0,
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedBy" TEXT,

    CONSTRAINT "UserSession_pkey" PRIMARY KEY ("id")
);

-- Tenant-qualified indexes: every read of this table is already inside a
-- tenant scope, so the tenant key leads.
CREATE INDEX "UserSession_tenantId_userId_idx" ON "UserSession"("tenantId", "userId");
CREATE INDEX "UserSession_tenantId_revokedAt_idx" ON "UserSession"("tenantId", "revokedAt");
CREATE INDEX "UserSession_expiresAt_idx" ON "UserSession"("expiresAt");

ALTER TABLE "UserSession"
    ADD CONSTRAINT "UserSession_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 2. Cron concurrency lock.
-- ---------------------------------------------------------------------------
-- Global on purpose: the scheduled routes sweep every tenant in one
-- invocation, so the thing being serialised is the sweep. Holds a key and a
-- timestamp, never tenant data.
CREATE TABLE "WorkflowLock" (
    "key" TEXT NOT NULL,
    "lockedUntil" TIMESTAMP(3),
    "runId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkflowLock_pkey" PRIMARY KEY ("key")
);

-- ---------------------------------------------------------------------------
-- 3. Section-grant backfill: the upgrade path.
-- ---------------------------------------------------------------------------
-- Membership.permissions already existed as an unused Json column defaulting
-- to '{}'. The new code reads it as `{"sections": [...]}` and denies anything
-- not listed, so shipping the code alone would silently strip every existing
-- non-admin member of access they have today.
--
-- This statement writes down the authority those members already hold. It is
-- an explicit grant, not a default-open branch: the CODE still denies a
-- section that is absent, and any membership created after this migration
-- starts with no sections at all.
--
-- OWNER and ADMIN are deliberately untouched. They hold every section through
-- the role bypass in lib/section-permissions.ts, so their access never
-- depends on a grant row existing, which is what stops this migration from
-- being able to lock a workspace out of its own product.
--
-- The `? 'sections'` guard makes the statement idempotent and makes a re-run
-- (or a partially applied deploy) a no-op instead of an overwrite.
UPDATE "Membership"
SET "permissions" = COALESCE("permissions", '{}'::jsonb) || jsonb_build_object(
        'sections',
        jsonb_build_array(
            'crm',
            'pipeline',
            'estimates',
            'production',
            'pre_pro',
            'shoot',
            'wrap',
            'financials',
            'crew_invoices',
            'crew',
            'documents',
            'library',
            'rentals',
            'resources',
            'portal',
            'system'
        )
    )
WHERE "role" IN ('MEMBER', 'FIELD_PRODUCER')
  AND NOT (COALESCE("permissions", '{}'::jsonb) ? 'sections');

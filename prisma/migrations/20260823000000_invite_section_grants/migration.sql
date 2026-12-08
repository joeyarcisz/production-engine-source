-- AlterTable
-- Section grants carried by an invitation, mirroring Membership.permissions.
-- Existing rows default to {} (no grants), which is what they effectively
-- conferred before this column existed; the create route refuses to mint new
-- empty ones for a role that does not hold every section implicitly.
ALTER TABLE "MembershipInvite" ADD COLUMN "permissions" JSONB NOT NULL DEFAULT '{}';

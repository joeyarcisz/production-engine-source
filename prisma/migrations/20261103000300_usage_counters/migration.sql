-- Usage counters for the Free plan's storage and email caps
-- (lib/billing/usage-caps.ts). Additive only: columns with defaults, no
-- row rewritten by hand, safe while the previous build is still serving.
ALTER TABLE "Tenant" ADD COLUMN "storageBytesUsed" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Tenant" ADD COLUMN "emailCapMonth" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN "emailCapCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EmailSend" ADD COLUMN "recipientCount" INTEGER NOT NULL DEFAULT 1;

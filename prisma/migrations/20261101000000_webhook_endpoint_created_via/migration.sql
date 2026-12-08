-- Webhook endpoints made through the REST API (spec FR-014). Existing rows
-- default to "app" and no creating credential, so every endpoint made in
-- Settings stays exactly as it was.

-- AlterTable
ALTER TABLE "WebhookEndpoint" ADD COLUMN     "createdByCredentialId" TEXT,
ADD COLUMN     "createdVia" TEXT NOT NULL DEFAULT 'app';

-- CreateIndex
CREATE INDEX "WebhookEndpoint_tenantId_createdByCredentialId_idx" ON "WebhookEndpoint"("tenantId", "createdByCredentialId");

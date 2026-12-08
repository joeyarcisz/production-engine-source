CREATE TABLE "SalesTouch" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "targetAccountId" TEXT,
  "contactId" TEXT,
  "personId" TEXT,
  "opportunityId" TEXT,
  "opportunityMessageId" TEXT,
  "activityId" TEXT,
  "touchType" TEXT NOT NULL,
  "direction" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "subject" TEXT,
  "summary" TEXT,
  "recipientEmail" TEXT,
  "recipientDomain" TEXT,
  "playbookRunId" TEXT,
  "ownerApprovedBy" TEXT,
  "sentAt" TIMESTAMPTZ(6),
  "receivedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SalesTouch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SalesOutreachSequence" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "targetAccountId" TEXT,
  "playbookRunId" TEXT NOT NULL,
  "opportunityId" TEXT,
  "contactId" TEXT,
  "mode" TEXT NOT NULL DEFAULT 'approved_sequence',
  "status" TEXT NOT NULL DEFAULT 'active',
  "approvalScope" TEXT NOT NULL DEFAULT 'single_account',
  "ownerApprovedBy" TEXT,
  "ownerApprovedAt" TIMESTAMPTZ(6),
  "launchedBy" TEXT,
  "launchedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "nextDueAt" TIMESTAMPTZ(6),
  "pauseReason" TEXT,
  "completedReason" TEXT,
  "maxSteps" INTEGER NOT NULL DEFAULT 3,
  "maxSends" INTEGER NOT NULL DEFAULT 3,
  "lastRunAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "SalesOutreachSequence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SalesOutreachSequenceStep" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "sequenceId" TEXT NOT NULL,
  "stepNumber" INTEGER NOT NULL,
  "touchType" TEXT NOT NULL DEFAULT 'email',
  "status" TEXT NOT NULL DEFAULT 'planned',
  "subject" TEXT,
  "bodyText" TEXT,
  "dueAt" TIMESTAMPTZ(6) NOT NULL,
  "opportunityMessageId" TEXT,
  "salesTouchId" TEXT,
  "inboundReplyToken" TEXT,
  "sentAt" TIMESTAMPTZ(6),
  "stoppedAt" TIMESTAMPTZ(6),
  "stopReason" TEXT,
  "providerMessageId" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "SalesOutreachSequenceStep_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SalesSendReservation" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "sendKey" TEXT NOT NULL,
  "sequenceId" TEXT,
  "sequenceStepId" TEXT,
  "contactId" TEXT,
  "recipientEmail" TEXT,
  "recipientDomain" TEXT,
  "reservationDay" TIMESTAMPTZ(6) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'reserved',
  "providerMessageId" TEXT,
  "opportunityMessageId" TEXT,
  "expiresAt" TIMESTAMPTZ(6) NOT NULL,
  "finalizedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "SalesSendReservation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SalesWebhookReceipt" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "deliveryId" TEXT NOT NULL,
  "route" TEXT NOT NULL,
  "eventType" TEXT,
  "sourceId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'processing',
  "receivedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMPTZ(6),
  "result" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "SalesWebhookReceipt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SalesInboundProof" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "proofRunId" TEXT NOT NULL,
  "route" TEXT NOT NULL,
  "inboundDomain" TEXT NOT NULL,
  "webhookEndpoint" TEXT NOT NULL,
  "secretSource" TEXT NOT NULL,
  "providerMessageId" TEXT,
  "webhookDeliveryId" TEXT,
  "opportunityMessageId" TEXT NOT NULL,
  "opportunityId" TEXT NOT NULL,
  "activityId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ready',
  "provenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ(6),
  "metadata" JSONB NOT NULL DEFAULT '{}',
  CONSTRAINT "SalesInboundProof_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SalesOutcome" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "targetAccountId" TEXT,
  "opportunityId" TEXT,
  "touchId" TEXT,
  "outcomeType" TEXT NOT NULL,
  "revenueLowCents" INTEGER,
  "revenueHighCents" INTEGER,
  "actualRevenueCents" INTEGER,
  "estimatedMargin" DECIMAL(7,4),
  "actualMargin" DECIMAL(7,4),
  "reasonCode" TEXT,
  "evidence" JSONB NOT NULL DEFAULT '{}',
  "recordedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SalesOutcome_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SalesTouch_tenantId_targetAccountId_createdAt_idx" ON "SalesTouch"("tenantId", "targetAccountId", "createdAt");
CREATE INDEX "SalesTouch_tenantId_contactId_createdAt_idx" ON "SalesTouch"("tenantId", "contactId", "createdAt");
CREATE INDEX "SalesTouch_tenantId_opportunityId_createdAt_idx" ON "SalesTouch"("tenantId", "opportunityId", "createdAt");
CREATE INDEX "SalesTouch_tenantId_sentAt_idx" ON "SalesTouch"("tenantId", "sentAt");
CREATE INDEX "SalesTouch_tenantId_recipientDomain_sentAt_idx" ON "SalesTouch"("tenantId", "recipientDomain", "sentAt");
CREATE INDEX "SalesTouch_tenantId_contactId_direction_status_sentAt_idx" ON "SalesTouch"("tenantId", "contactId", "direction", "status", "sentAt");
CREATE INDEX "SalesTouch_tenantId_recipientDomain_direction_status_sentAt_idx" ON "SalesTouch"("tenantId", "recipientDomain", "direction", "status", "sentAt");
CREATE INDEX "SalesTouch_tenantId_status_idx" ON "SalesTouch"("tenantId", "status");
CREATE UNIQUE INDEX "SalesOutreachSequence_tenantId_playbookRunId_key" ON "SalesOutreachSequence"("tenantId", "playbookRunId");
CREATE INDEX "SalesOutreachSequence_tenantId_status_nextDueAt_idx" ON "SalesOutreachSequence"("tenantId", "status", "nextDueAt");
CREATE INDEX "SalesOutreachSequence_tenantId_targetAccountId_idx" ON "SalesOutreachSequence"("tenantId", "targetAccountId");
CREATE INDEX "SalesOutreachSequence_tenantId_opportunityId_idx" ON "SalesOutreachSequence"("tenantId", "opportunityId");
CREATE INDEX "SalesOutreachSequence_tenantId_contactId_idx" ON "SalesOutreachSequence"("tenantId", "contactId");
CREATE UNIQUE INDEX "SalesOutreachSequenceStep_tenantId_sequenceId_stepNumber_key" ON "SalesOutreachSequenceStep"("tenantId", "sequenceId", "stepNumber");
CREATE INDEX "SalesOutreachSequenceStep_tenantId_status_dueAt_idx" ON "SalesOutreachSequenceStep"("tenantId", "status", "dueAt");
CREATE INDEX "SalesOutreachSequenceStep_tenantId_status_sentAt_idx" ON "SalesOutreachSequenceStep"("tenantId", "status", "sentAt");
CREATE INDEX "SalesOutreachSequenceStep_tenantId_sequenceId_status_idx" ON "SalesOutreachSequenceStep"("tenantId", "sequenceId", "status");
CREATE INDEX "SalesOutreachSequenceStep_tenantId_opportunityMessageId_idx" ON "SalesOutreachSequenceStep"("tenantId", "opportunityMessageId");
CREATE INDEX "SalesOutreachSequenceStep_tenantId_salesTouchId_idx" ON "SalesOutreachSequenceStep"("tenantId", "salesTouchId");
CREATE INDEX "SalesOutreachSequenceStep_tenantId_inboundReplyToken_idx" ON "SalesOutreachSequenceStep"("tenantId", "inboundReplyToken");
CREATE UNIQUE INDEX "SalesSendReservation_tenantId_sendKey_key" ON "SalesSendReservation"("tenantId", "sendKey");
CREATE INDEX "SalesSendReservation_tenantId_sequenceStepId_idx" ON "SalesSendReservation"("tenantId", "sequenceStepId");
CREATE INDEX "SalesSendReservation_tenantId_status_reservationDay_idx" ON "SalesSendReservation"("tenantId", "status", "reservationDay");
CREATE INDEX "SalesSendReservation_tenantId_contactId_status_createdAt_idx" ON "SalesSendReservation"("tenantId", "contactId", "status", "createdAt");
CREATE INDEX "SalesSendReservation_tenantId_recipientDomain_status_reservationDay_idx" ON "SalesSendReservation"("tenantId", "recipientDomain", "status", "reservationDay");
CREATE INDEX "SalesSendReservation_tenantId_providerMessageId_idx" ON "SalesSendReservation"("tenantId", "providerMessageId");
CREATE UNIQUE INDEX "SalesWebhookReceipt_tenantId_provider_deliveryId_key" ON "SalesWebhookReceipt"("tenantId", "provider", "deliveryId");
CREATE INDEX "SalesWebhookReceipt_tenantId_provider_receivedAt_idx" ON "SalesWebhookReceipt"("tenantId", "provider", "receivedAt");
CREATE INDEX "SalesWebhookReceipt_tenantId_provider_sourceId_idx" ON "SalesWebhookReceipt"("tenantId", "provider", "sourceId");
CREATE UNIQUE INDEX "SalesInboundProof_tenantId_proofRunId_key" ON "SalesInboundProof"("tenantId", "proofRunId");
CREATE INDEX "SalesInboundProof_tenantId_status_provenAt_idx" ON "SalesInboundProof"("tenantId", "status", "provenAt");
CREATE INDEX "SalesInboundProof_tenantId_webhookDeliveryId_idx" ON "SalesInboundProof"("tenantId", "webhookDeliveryId");
CREATE INDEX "SalesInboundProof_tenantId_providerMessageId_idx" ON "SalesInboundProof"("tenantId", "providerMessageId");
CREATE INDEX "SalesInboundProof_tenantId_opportunityMessageId_idx" ON "SalesInboundProof"("tenantId", "opportunityMessageId");
CREATE INDEX "SalesOutcome_tenantId_targetAccountId_recordedAt_idx" ON "SalesOutcome"("tenantId", "targetAccountId", "recordedAt");
CREATE INDEX "SalesOutcome_tenantId_outcomeType_idx" ON "SalesOutcome"("tenantId", "outcomeType");

ALTER TABLE "SalesTouch" ADD CONSTRAINT "SalesTouch_targetAccountId_fkey" FOREIGN KEY ("targetAccountId") REFERENCES "SalesTargetAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SalesTouch" ADD CONSTRAINT "SalesTouch_playbookRunId_fkey" FOREIGN KEY ("playbookRunId") REFERENCES "SalesPlaybookRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SalesOutreachSequence" ADD CONSTRAINT "SalesOutreachSequence_targetAccountId_fkey" FOREIGN KEY ("targetAccountId") REFERENCES "SalesTargetAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SalesOutreachSequence" ADD CONSTRAINT "SalesOutreachSequence_playbookRunId_fkey" FOREIGN KEY ("playbookRunId") REFERENCES "SalesPlaybookRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SalesOutreachSequenceStep" ADD CONSTRAINT "SalesOutreachSequenceStep_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "SalesOutreachSequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SalesSendReservation" ADD CONSTRAINT "SalesSendReservation_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "SalesOutreachSequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SalesSendReservation" ADD CONSTRAINT "SalesSendReservation_sequenceStepId_fkey" FOREIGN KEY ("sequenceStepId") REFERENCES "SalesOutreachSequenceStep"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SalesSendReservation" ADD CONSTRAINT "SalesSendReservation_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SalesInboundProof" ADD CONSTRAINT "SalesInboundProof_opportunityMessageId_fkey" FOREIGN KEY ("opportunityMessageId") REFERENCES "OpportunityMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SalesInboundProof" ADD CONSTRAINT "SalesInboundProof_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SalesOutcome" ADD CONSTRAINT "SalesOutcome_targetAccountId_fkey" FOREIGN KEY ("targetAccountId") REFERENCES "SalesTargetAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SalesOutcome" ADD CONSTRAINT "SalesOutcome_touchId_fkey" FOREIGN KEY ("touchId") REFERENCES "SalesTouch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

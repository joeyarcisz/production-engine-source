CREATE TABLE "OpportunityAssistantRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "decisionMode" TEXT NOT NULL,
    "userPrompt" TEXT,
    "inputPacket" JSONB NOT NULL,
    "output" JSONB NOT NULL,
    "validationErrors" JSONB,
    "producerAction" TEXT,
    "producerActionAt" TIMESTAMP(3),
    "tokensIn" INTEGER,
    "tokensOut" INTEGER,
    "latencyMs" INTEGER,
    "model" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpportunityAssistantRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OpportunityMessage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "contactId" TEXT,
    "direction" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "subject" TEXT NOT NULL,
    "bodyText" TEXT NOT NULL,
    "bodyHtml" TEXT,
    "fromAddress" TEXT NOT NULL,
    "toAddresses" TEXT[],
    "resendMessageId" TEXT,
    "inboundReplyToken" TEXT,
    "messageIdHeader" TEXT,
    "inReplyToHeader" TEXT,
    "retentionClass" TEXT NOT NULL DEFAULT 'sales_outreach',
    "expiresAt" TIMESTAMPTZ(6),
    "redactedAt" TIMESTAMPTZ(6),
    "draftAssistantRunId" TEXT,
    "sentAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpportunityMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OpportunityAssistantRun_tenantId_opportunityId_createdAt_idx"
ON "OpportunityAssistantRun"("tenantId", "opportunityId", "createdAt");
CREATE INDEX "OpportunityAssistantRun_tenantId_idx"
ON "OpportunityAssistantRun"("tenantId");
CREATE INDEX "OpportunityMessage_tenantId_opportunityId_createdAt_idx"
ON "OpportunityMessage"("tenantId", "opportunityId", "createdAt");
CREATE INDEX "OpportunityMessage_tenantId_resendMessageId_idx"
ON "OpportunityMessage"("tenantId", "resendMessageId");
CREATE INDEX "OpportunityMessage_tenantId_inboundReplyToken_createdAt_idx"
ON "OpportunityMessage"("tenantId", "inboundReplyToken", "createdAt");
CREATE INDEX "OpportunityMessage_tenantId_messageIdHeader_idx"
ON "OpportunityMessage"("tenantId", "messageIdHeader");

ALTER TABLE "OpportunityAssistantRun"
ADD CONSTRAINT "OpportunityAssistantRun_opportunityId_fkey"
FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OpportunityMessage"
ADD CONSTRAINT "OpportunityMessage_opportunityId_fkey"
FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OpportunityMessage"
ADD CONSTRAINT "OpportunityMessage_contactId_fkey"
FOREIGN KEY ("contactId") REFERENCES "Contact"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "EmailSend" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "senderTenantId" TEXT,
    "route" TEXT NOT NULL,
    "toEmail" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "refKind" TEXT,
    "refId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'sent',
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "openedAt" TIMESTAMP(3),
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "clickedAt" TIMESTAMP(3),
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "bouncedAt" TIMESTAMP(3),
    "complainedAt" TIMESTAMP(3),
    "failReason" TEXT,
    "lastEventAt" TIMESTAMP(3),

    CONSTRAINT "EmailSend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailEvent" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailSend_providerId_key" ON "EmailSend"("providerId");

-- CreateIndex
CREATE INDEX "EmailSend_senderTenantId_sentAt_idx" ON "EmailSend"("senderTenantId", "sentAt");

-- CreateIndex
CREATE INDEX "EmailSend_toEmail_sentAt_idx" ON "EmailSend"("toEmail", "sentAt");

-- CreateIndex
CREATE INDEX "EmailSend_refKind_refId_idx" ON "EmailSend"("refKind", "refId");

-- CreateIndex
CREATE INDEX "EmailEvent_providerId_occurredAt_idx" ON "EmailEvent"("providerId", "occurredAt");


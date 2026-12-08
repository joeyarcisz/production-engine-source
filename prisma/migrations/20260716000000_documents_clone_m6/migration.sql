-- Module 6 Documents: additive-only tenant-scoped document lifecycle.
CREATE TYPE "DocumentCategory" AS ENUM ('LEGAL', 'PRODUCTION', 'FINANCIAL', 'CREW', 'INSURANCE', 'COMPLIANCE', 'DELIVERY', 'POST', 'REFERENCE');
CREATE TYPE "DocumentStatus" AS ENUM ('DRAFT', 'SENT', 'VIEWED', 'COMPLETED', 'EXPIRED', 'CANCELLED');
CREATE TYPE "CrewInvoiceStatus" AS ENUM ('SENT', 'RETURNED', 'PAID');
CREATE TYPE "PaymentMethod" AS ENUM ('CARD', 'ACH', 'ZELLE', 'CHECK', 'WIRE', 'PAYPAL', 'VENMO', 'PAYPAL_VENMO');

CREATE TABLE "DocumentTemplate" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "category" "DocumentCategory" NOT NULL,
  "description" TEXT NOT NULL,
  "requiresSignature" BOOLEAN NOT NULL DEFAULT true,
  "isExternal" BOOLEAN NOT NULL DEFAULT false,
  "fieldSchema" JSONB NOT NULL,
  "defaultValues" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DocumentTemplate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Document" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "templateId" TEXT NOT NULL,
  "projectId" TEXT,
  "personId" TEXT,
  "token" TEXT NOT NULL,
  "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT',
  "formData" JSONB NOT NULL DEFAULT '{}',
  "recipientName" TEXT,
  "recipientEmail" TEXT,
  "lastEmailSentAt" TIMESTAMP(3),
  "lastEmailRecipient" TEXT,
  "lastEmailProviderId" TEXT,
  "lastEmailError" TEXT,
  "qbInvoiceId" TEXT,
  "qbInvoiceSyncStatus" TEXT,
  "qbInvoiceLastSyncedAt" TIMESTAMP(3),
  "qbInvoiceSyncError" TEXT,
  "completedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Signature" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "signerName" TEXT NOT NULL,
  "signerIP" TEXT NOT NULL,
  "userAgent" TEXT NOT NULL,
  "agreedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Signature_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CrewInvoice" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "documentId" TEXT NOT NULL,
  "crewMemberId" TEXT NOT NULL,
  "paymentMethod" "PaymentMethod",
  "paymentDetails" JSONB,
  "status" "CrewInvoiceStatus" NOT NULL DEFAULT 'SENT',
  "paidAt" TIMESTAMP(3),
  "paidNote" TEXT,
  "qbBillId" TEXT,
  "qbBillSyncStatus" TEXT,
  "qbLastSyncedAt" TIMESTAMP(3),
  "qbSyncError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CrewInvoice_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DealMemo" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "documentId" TEXT,
  "rateCents" INTEGER,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "rightsTerms" JSONB,
  "notes" TEXT,
  "standingRateCardIdAtLock" TEXT,
  "standingDayRateCentsAtLock" INTEGER,
  "rateVarianceRationale" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DealMemo_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StartworkPacket" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "crewMemberId" TEXT NOT NULL,
  "w9Received" BOOLEAN NOT NULL DEFAULT false,
  "w9ReceivedAt" TIMESTAMP(3),
  "directDepositOnFile" BOOLEAN NOT NULL DEFAULT false,
  "directDepositAt" TIMESTAMP(3),
  "i9Verified" BOOLEAN NOT NULL DEFAULT false,
  "i9VerifiedAt" TIMESTAMP(3),
  "dealMemoOnFile" BOOLEAN NOT NULL DEFAULT false,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StartworkPacket_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DocumentTemplate_tenantId_slug_key" ON "DocumentTemplate"("tenantId", "slug");
CREATE INDEX "DocumentTemplate_tenantId_category_idx" ON "DocumentTemplate"("tenantId", "category");
CREATE UNIQUE INDEX "Document_token_key" ON "Document"("token");
CREATE INDEX "Document_tenantId_status_idx" ON "Document"("tenantId", "status");
CREATE INDEX "Document_tenantId_templateId_idx" ON "Document"("tenantId", "templateId");
CREATE INDEX "Document_tenantId_projectId_idx" ON "Document"("tenantId", "projectId");
CREATE INDEX "Document_tenantId_personId_idx" ON "Document"("tenantId", "personId");
CREATE INDEX "Document_lastEmailProviderId_idx" ON "Document"("lastEmailProviderId");
CREATE INDEX "Document_qbInvoiceId_idx" ON "Document"("qbInvoiceId");
CREATE UNIQUE INDEX "Signature_tenantId_documentId_key" ON "Signature"("tenantId", "documentId");
CREATE INDEX "Signature_tenantId_agreedAt_idx" ON "Signature"("tenantId", "agreedAt");
CREATE UNIQUE INDEX "CrewInvoice_tenantId_documentId_key" ON "CrewInvoice"("tenantId", "documentId");
CREATE INDEX "CrewInvoice_tenantId_crewMemberId_idx" ON "CrewInvoice"("tenantId", "crewMemberId");
CREATE INDEX "CrewInvoice_qbBillId_idx" ON "CrewInvoice"("qbBillId");
CREATE UNIQUE INDEX "DealMemo_tenantId_bookingId_key" ON "DealMemo"("tenantId", "bookingId");
CREATE INDEX "DealMemo_tenantId_documentId_idx" ON "DealMemo"("tenantId", "documentId");
CREATE INDEX "DealMemo_standingRateCardIdAtLock_idx" ON "DealMemo"("standingRateCardIdAtLock");
CREATE UNIQUE INDEX "StartworkPacket_tenantId_projectId_crewMemberId_key" ON "StartworkPacket"("tenantId", "projectId", "crewMemberId");
CREATE INDEX "StartworkPacket_tenantId_projectId_idx" ON "StartworkPacket"("tenantId", "projectId");
CREATE INDEX "StartworkPacket_tenantId_crewMemberId_idx" ON "StartworkPacket"("tenantId", "crewMemberId");

ALTER TABLE "Document" ADD CONSTRAINT "Document_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "DocumentTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Document" ADD CONSTRAINT "Document_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Document" ADD CONSTRAINT "Document_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Signature" ADD CONSTRAINT "Signature_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrewInvoice" ADD CONSTRAINT "CrewInvoice_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CrewInvoice" ADD CONSTRAINT "CrewInvoice_crewMemberId_fkey" FOREIGN KEY ("crewMemberId") REFERENCES "CrewMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DealMemo" ADD CONSTRAINT "DealMemo_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DealMemo" ADD CONSTRAINT "DealMemo_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DealMemo" ADD CONSTRAINT "DealMemo_standingRateCardIdAtLock_fkey" FOREIGN KEY ("standingRateCardIdAtLock") REFERENCES "PersonRateCard"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StartworkPacket" ADD CONSTRAINT "StartworkPacket_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StartworkPacket" ADD CONSTRAINT "StartworkPacket_crewMemberId_fkey" FOREIGN KEY ("crewMemberId") REFERENCES "CrewMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VendorInvoice" ADD CONSTRAINT "VendorInvoice_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "COIRecord" ADD CONSTRAINT "COIRecord_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CommitmentLedgerEntry" ADD CONSTRAINT "CommitmentLedgerEntry_crewInvoiceId_fkey" FOREIGN KEY ("crewInvoiceId") REFERENCES "CrewInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ReimbursableExpense" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "amountCents" INTEGER NOT NULL,
  "category" TEXT,
  "vendorName" TEXT,
  "incurredAt" TIMESTAMP(3),
  "receiptUrl" TEXT,
  "notes" TEXT,
  "markupPercent" DOUBLE PRECISION,
  "invoicedClientInvoiceId" TEXT,
  "createdByUserId" TEXT,
  "deletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ReimbursableExpense_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ReimbursableExpense_tenantId_idx" ON "ReimbursableExpense"("tenantId");
CREATE INDEX "ReimbursableExpense_projectId_idx" ON "ReimbursableExpense"("projectId");
CREATE INDEX "ReimbursableExpense_projectId_invoicedClientInvoiceId_idx" ON "ReimbursableExpense"("projectId", "invoicedClientInvoiceId");
CREATE INDEX "ReimbursableExpense_invoicedClientInvoiceId_idx" ON "ReimbursableExpense"("invoicedClientInvoiceId");
CREATE INDEX "ReimbursableExpense_createdByUserId_idx" ON "ReimbursableExpense"("createdByUserId");

ALTER TABLE "ReimbursableExpense"
  ADD CONSTRAINT "ReimbursableExpense_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReimbursableExpense"
  ADD CONSTRAINT "ReimbursableExpense_invoicedClientInvoiceId_fkey"
  FOREIGN KEY ("invoicedClientInvoiceId") REFERENCES "ClientInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

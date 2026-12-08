ALTER TABLE "ClientInvoice" ADD COLUMN "qbInvoiceId" TEXT;
ALTER TABLE "ClientInvoice" ADD COLUMN "qbInvoiceLink" TEXT;
CREATE INDEX "ClientInvoice_qbInvoiceId_idx" ON "ClientInvoice"("qbInvoiceId");

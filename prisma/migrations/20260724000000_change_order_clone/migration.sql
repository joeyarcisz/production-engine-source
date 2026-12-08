CREATE TYPE "ChangeOrderStatus" AS ENUM ('draft', 'submitted', 'approved', 'rejected', 'cancelled');

CREATE TABLE "ChangeOrder" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "number" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "status" "ChangeOrderStatus" NOT NULL DEFAULT 'draft',
  "summary" TEXT,
  "clientPriceDeltaCents" INTEGER,
  "requestedByUserId" TEXT,
  "submittedAt" TIMESTAMP(3),
  "approvedAt" TIMESTAMP(3),
  "invoicedClientInvoiceId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ChangeOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ScopeChange" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "changeOrderId" TEXT NOT NULL,
  "scopeSnapshotId" TEXT,
  "description" TEXT NOT NULL,
  "delta" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ScopeChange_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CostExposure" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "changeOrderId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "lowCents" INTEGER NOT NULL,
  "highCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CostExposure_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ChangeOrder_tenantId_projectId_number_key" ON "ChangeOrder"("tenantId", "projectId", "number");
CREATE INDEX "ChangeOrder_tenantId_projectId_idx" ON "ChangeOrder"("tenantId", "projectId");
CREATE INDEX "ChangeOrder_tenantId_status_idx" ON "ChangeOrder"("tenantId", "status");
CREATE INDEX "ChangeOrder_tenantId_projectId_status_invoicedClientInvoiceId_idx" ON "ChangeOrder"("tenantId", "projectId", "status", "invoicedClientInvoiceId");
CREATE INDEX "ChangeOrder_tenantId_invoicedClientInvoiceId_idx" ON "ChangeOrder"("tenantId", "invoicedClientInvoiceId");
CREATE INDEX "ScopeChange_tenantId_changeOrderId_idx" ON "ScopeChange"("tenantId", "changeOrderId");
CREATE INDEX "ScopeChange_tenantId_scopeSnapshotId_idx" ON "ScopeChange"("tenantId", "scopeSnapshotId");
CREATE INDEX "CostExposure_tenantId_changeOrderId_idx" ON "CostExposure"("tenantId", "changeOrderId");
CREATE INDEX "OverageRequest_tenantId_changeOrderId_idx" ON "OverageRequest"("tenantId", "changeOrderId");

ALTER TABLE "ChangeOrder" ADD CONSTRAINT "ChangeOrder_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ChangeOrder" ADD CONSTRAINT "ChangeOrder_invoicedClientInvoiceId_fkey" FOREIGN KEY ("invoicedClientInvoiceId") REFERENCES "ClientInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ScopeChange" ADD CONSTRAINT "ScopeChange_changeOrderId_fkey" FOREIGN KEY ("changeOrderId") REFERENCES "ChangeOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScopeChange" ADD CONSTRAINT "ScopeChange_scopeSnapshotId_fkey" FOREIGN KEY ("scopeSnapshotId") REFERENCES "ScopeSnapshot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CostExposure" ADD CONSTRAINT "CostExposure_changeOrderId_fkey" FOREIGN KEY ("changeOrderId") REFERENCES "ChangeOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OverageRequest" ADD CONSTRAINT "OverageRequest_changeOrderId_fkey" FOREIGN KEY ("changeOrderId") REFERENCES "ChangeOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

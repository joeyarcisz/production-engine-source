-- Accepted-budget, schedule, tax, and manual-payment foundation.
-- Additive only: prior application builds can ignore every new column/table.

CREATE TYPE "ClientInvoicePaymentKind" AS ENUM ('RECEIPT', 'REVERSAL');

ALTER TABLE "EstimateLineItem"
  ADD COLUMN "taxable" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ProjectBudget"
  ADD COLUMN "acceptedEstimateId" TEXT,
  ADD COLUMN "baselineLockedAt" TIMESTAMP(3);

ALTER TABLE "BudgetLineItem"
  ADD COLUMN "taxable" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ClientInvoice"
  ADD COLUMN "billingMilestoneKey" TEXT,
  ADD COLUMN "billingScheduleVersion" INTEGER;

ALTER TABLE "ClientInvoiceLineItem"
  ADD COLUMN "taxable" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "ClientInvoicePayment" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "kind" "ClientInvoicePaymentKind" NOT NULL DEFAULT 'RECEIPT',
  "amountCents" INTEGER NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL,
  "method" "PaymentMethod" NOT NULL,
  "reference" TEXT,
  "note" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "reversalOfPaymentId" TEXT,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ClientInvoicePayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ClientInvoicePayment_positive_amount" CHECK ("amountCents" > 0),
  CONSTRAINT "ClientInvoicePayment_nonempty_idempotency" CHECK (length(btrim("idempotencyKey")) > 0),
  CONSTRAINT "ClientInvoicePayment_nonempty_payload_hash" CHECK (length(btrim("payloadHash")) > 0),
  CONSTRAINT "ClientInvoicePayment_reversal_shape" CHECK (
    ("kind" = 'RECEIPT' AND "reversalOfPaymentId" IS NULL)
    OR
    ("kind" = 'REVERSAL' AND "reversalOfPaymentId" IS NOT NULL)
  )
);

CREATE INDEX "ProjectBudget_tenantId_acceptedEstimateId_idx"
  ON "ProjectBudget"("tenantId", "acceptedEstimateId");
CREATE INDEX "ClientInvoice_tenantId_projectId_billingMilestoneKey_idx"
  ON "ClientInvoice"("tenantId", "projectId", "billingMilestoneKey");
CREATE UNIQUE INDEX "ClientInvoice_one_active_milestone"
  ON "ClientInvoice"("tenantId", "projectId", "billingMilestoneKey")
  WHERE "billingMilestoneKey" IS NOT NULL AND "voidedAt" IS NULL;
CREATE UNIQUE INDEX "ClientInvoicePayment_tenantId_idempotencyKey_key"
  ON "ClientInvoicePayment"("tenantId", "idempotencyKey");
CREATE UNIQUE INDEX "ClientInvoicePayment_tenantId_reversalOfPaymentId_key"
  ON "ClientInvoicePayment"("tenantId", "reversalOfPaymentId");
CREATE INDEX "ClientInvoicePayment_tenantId_invoiceId_receivedAt_idx"
  ON "ClientInvoicePayment"("tenantId", "invoiceId", "receivedAt");
CREATE INDEX "ClientInvoicePayment_tenantId_reversalOfPaymentId_idx"
  ON "ClientInvoicePayment"("tenantId", "reversalOfPaymentId");

ALTER TABLE "ProjectBudget"
  ADD CONSTRAINT "ProjectBudget_acceptedEstimateId_fkey"
  FOREIGN KEY ("acceptedEstimateId") REFERENCES "Estimate"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ClientInvoicePayment"
  ADD CONSTRAINT "ClientInvoicePayment_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientInvoicePayment"
  ADD CONSTRAINT "ClientInvoicePayment_invoiceId_fkey"
  FOREIGN KEY ("invoiceId") REFERENCES "ClientInvoice"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClientInvoicePayment"
  ADD CONSTRAINT "ClientInvoicePayment_reversalOfPaymentId_fkey"
  FOREIGN KEY ("reversalOfPaymentId") REFERENCES "ClientInvoicePayment"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- A paid invoice with a non-positive total cannot satisfy both the legacy
-- full-total backfill and the positive-payment invariant. Fail loudly instead
-- of manufacturing false cash evidence.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM "ClientInvoice"
     WHERE "status" = 'paid'
       AND "voidedAt" IS NULL
       AND "totalCents" <= 0
  ) THEN
    RAISE EXCEPTION
      'Cannot backfill paid ClientInvoice with non-positive totalCents';
  END IF;
END $$;

-- Deterministic and retry-safe: ids and idempotency keys derive only from the
-- legacy invoice id. paidAt is the receipt date when the old row has one.
INSERT INTO "ClientInvoicePayment" (
  "id",
  "tenantId",
  "invoiceId",
  "kind",
  "amountCents",
  "receivedAt",
  "method",
  "reference",
  "note",
  "idempotencyKey",
  "payloadHash",
  "createdAt"
)
SELECT
  'legacy-paid-' || md5(invoice."id"),
  invoice."tenantId",
  invoice."id",
  'RECEIPT'::"ClientInvoicePaymentKind",
  invoice."totalCents",
  COALESCE(invoice."paidAt", invoice."updatedAt", invoice."createdAt"),
  'OTHER'::"PaymentMethod",
  'legacy-paid-status:' || invoice."id",
  'Deterministic backfill from legacy ClientInvoice.status=paid',
  'legacy-paid:' || invoice."id",
  md5('legacy-paid:' || invoice."id" || ':' || invoice."totalCents"::text),
  COALESCE(invoice."paidAt", invoice."updatedAt", invoice."createdAt")
FROM "ClientInvoice" AS invoice
WHERE invoice."status" = 'paid'
  AND invoice."voidedAt" IS NULL
ON CONFLICT ("tenantId", "idempotencyKey") DO NOTHING;

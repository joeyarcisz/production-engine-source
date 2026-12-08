-- CreateEnum
CREATE TYPE "MoneyScenarioKind" AS ENUM ('what_if', 'best_case', 'worst_case');

-- CreateEnum
CREATE TYPE "VendorCommitmentStatus" AS ENUM ('proposed', 'booked', 'active', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "VendorPaymentState" AS ENUM ('pending', 'scheduled', 'paid', 'disputed', 'voided');

-- CreateEnum
CREATE TYPE "LedgerSourceType" AS ENUM ('vendor_commitment', 'purchase_order', 'vendor_invoice', 'booking', 'crew_call', 'rental_quote', 'change_order', 'hot_cost', 'crew_invoice', 'manual');

-- CreateEnum
CREATE TYPE "RevenueSourceType" AS ENUM ('client_invoice', 'funding_milestone', 'deposit', 'retention_release', 'manual');

-- CreateEnum
CREATE TYPE "LedgerLifecycleStage" AS ENUM ('expected', 'committed', 'invoiced', 'paid', 'voided');

-- CreateEnum
CREATE TYPE "OverageLadderStep" AS ENUM ('early_warning', 'producer_review', 'client_notice', 'client_approval', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "WrapIssueStatus" AS ENUM ('open', 'resolved', 'deferred');

-- CreateEnum
CREATE TYPE "WrapIssueSeverity" AS ENUM ('low', 'medium', 'high');

-- CreateEnum
CREATE TYPE "VendorCloseoutState" AS ENUM ('open', 'reconciled', 'closed', 'reopened');

-- CreateEnum
CREATE TYPE "PayrollCloseoutState" AS ENUM ('open', 'payroll_issued', 'timecards_final', 'closed');

-- CreateEnum
CREATE TYPE "CollectionStage" AS ENUM ('current', 'aging_30', 'aging_60', 'aging_90', 'aging_over', 'written_off', 'paid');

-- CreateEnum
CREATE TYPE "ReleaseHoldReason" AS ENUM ('legal', 'rights_expired', 'claim_substantiation', 'music_clearance', 'talent_dispute', 'other');

-- CreateEnum
CREATE TYPE "ArchiveKind" AS ENUM ('drive', 'cloud_backup', 'frame_io', 'google_drive', 'box', 'dropbox', 'other');

-- CreateEnum
CREATE TYPE "ClientInvoiceStatus" AS ENUM ('draft', 'sent', 'paid', 'void', 'overdue');

-- CreateEnum
CREATE TYPE "QboSnapshotType" AS ENUM ('pnl', 'balance_sheet', 'ar_aging', 'ap_aging', 'cash_position', 'open_invoices', 'open_bills');

-- AlterTable
ALTER TABLE "HotCostEntry" ADD COLUMN     "ledgerEntryId" TEXT;

-- CreateTable
CREATE TABLE "CashPosition" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "balanceCents" INTEGER NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashPosition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BurdenProfile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "payrollFringeBps" INTEGER NOT NULL DEFAULT 0,
    "workersCompBps" INTEGER NOT NULL DEFAULT 0,
    "healthWelfareBps" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BurdenProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectBudget" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "notes" TEXT,
    "contingencyBps" INTEGER NOT NULL DEFAULT 0,
    "insuranceBps" INTEGER NOT NULL DEFAULT 0,
    "productionFeeBps" INTEGER NOT NULL DEFAULT 0,
    "contractedBaseCents" INTEGER,
    "agencyFeeBps" INTEGER,
    "agencyFeeCents" INTEGER,
    "internalBudgetCents" INTEGER,
    "billingTermsJson" JSONB,
    "marginTargetBps" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectBudget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetLineItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "budgetId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "unitRateCents" INTEGER NOT NULL DEFAULT 0,
    "rateType" "RateType" NOT NULL DEFAULT 'DAY',
    "quantity" DECIMAL(12,4) NOT NULL DEFAULT 1,
    "days" DECIMAL(12,4) NOT NULL DEFAULT 1,
    "overtimeRateCents" INTEGER NOT NULL DEFAULT 0,
    "overtimeHours" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "markupBps" INTEGER NOT NULL DEFAULT 0,
    "actualCents" INTEGER,
    "notes" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "sourceProjectCrewId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BudgetLineItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetScenario" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "MoneyScenarioKind" NOT NULL DEFAULT 'what_if',
    "notes" TEXT,
    "deltaJson" JSONB NOT NULL,
    "computedSummaryJson" JSONB,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BudgetScenario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorCommitment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "status" "VendorCommitmentStatus" NOT NULL DEFAULT 'booked',
    "description" TEXT NOT NULL,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "rateCents" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "vendorQuoteId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorCommitment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "commitmentId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'issued',
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issuedByUserId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorInvoice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "invoiceDate" TIMESTAMP(3) NOT NULL,
    "dueDate" TIMESTAMP(3),
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "documentId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorPaymentStatus" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vendorInvoiceId" TEXT NOT NULL,
    "state" "VendorPaymentState" NOT NULL DEFAULT 'pending',
    "scheduledAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "method" TEXT,
    "reference" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorPaymentStatus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommitmentLedgerEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "sourceType" "LedgerSourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "vendorCommitmentId" TEXT,
    "purchaseOrderId" TEXT,
    "vendorInvoiceId" TEXT,
    "bookingId" TEXT,
    "crewCallId" TEXT,
    "rentalQuoteId" TEXT,
    "changeOrderId" TEXT,
    "hotCostEntryId" TEXT,
    "crewInvoiceId" TEXT,
    "lifecycleStage" "LedgerLifecycleStage" NOT NULL DEFAULT 'committed',
    "department" TEXT,
    "label" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueDate" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommitmentLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RevenueLedgerEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "sourceType" "RevenueSourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "clientInvoiceId" TEXT,
    "fundingMilestoneId" TEXT,
    "depositId" TEXT,
    "retentionReleaseId" TEXT,
    "lifecycleStage" "LedgerLifecycleStage" NOT NULL DEFAULT 'invoiced',
    "category" TEXT,
    "label" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expectedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevenueLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EFCSnapshot" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "capturedByUserId" TEXT,
    "payload" JSONB NOT NULL,
    "payloadVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EFCSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActualizationEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "budgetLineItemId" TEXT,
    "department" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "estimateCents" INTEGER NOT NULL,
    "actualCents" INTEGER NOT NULL,
    "varianceCents" INTEGER NOT NULL,
    "varianceNote" JSONB,
    "status" TEXT NOT NULL DEFAULT 'open',
    "reconciledAt" TIMESTAMP(3),
    "reconciledByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActualizationEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OverageRequest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "currentStep" "OverageLadderStep" NOT NULL DEFAULT 'early_warning',
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "label" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "budgetLineItemId" TEXT,
    "changeOrderId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolution" TEXT,
    "resolvedByUserId" TEXT,
    "openedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OverageRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OverageTransition" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "overageRequestId" TEXT NOT NULL,
    "fromStep" "OverageLadderStep",
    "toStep" "OverageLadderStep" NOT NULL,
    "transitionedByUserId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OverageTransition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WrapPacket" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "contentJson" JSONB NOT NULL,
    "compiledByUserId" TEXT,
    "compiledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WrapPacket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpenIssue" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "severity" "WrapIssueSeverity" NOT NULL DEFAULT 'medium',
    "status" "WrapIssueStatus" NOT NULL DEFAULT 'open',
    "ownerUserId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OpenIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActualizationSummary" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "estimatedTotalCents" INTEGER NOT NULL,
    "actualTotalCents" INTEGER NOT NULL,
    "varianceTotalCents" INTEGER NOT NULL,
    "varianceBps" INTEGER NOT NULL,
    "departmentBreakdown" JSONB NOT NULL,
    "materialVarianceCount" INTEGER NOT NULL DEFAULT 0,
    "computedByUserId" TEXT,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,

    CONSTRAINT "ActualizationSummary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorCloseout" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vendorCommitmentId" TEXT NOT NULL,
    "state" "VendorCloseoutState" NOT NULL DEFAULT 'open',
    "finalInvoiceCents" INTEGER,
    "expectedVsActualCents" INTEGER,
    "closedByUserId" TEXT,
    "closedAt" TIMESTAMP(3),
    "reopenedAt" TIMESTAMP(3),
    "reopenReason" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorCloseout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollCloseout" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "state" "PayrollCloseoutState" NOT NULL DEFAULT 'open',
    "payrollVendorName" TEXT,
    "totalPaidCents" INTEGER,
    "timecardsFinalizedAt" TIMESTAMP(3),
    "payrollIssuedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedByUserId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollCloseout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingReadinessSnapshot" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "ready" BOOLEAN NOT NULL,
    "checksJson" JSONB NOT NULL,
    "runByUserId" TEXT,
    "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingReadinessSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollectionNote" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "stage" "CollectionStage" NOT NULL DEFAULT 'current',
    "amountOutstandingCents" INTEGER NOT NULL,
    "invoiceSentAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "writeOffAt" TIMESTAMP(3),
    "followUpAt" TIMESTAMP(3),
    "note" TEXT NOT NULL,
    "ownerUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CollectionNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReleaseHold" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deliverableId" TEXT NOT NULL,
    "reason" "ReleaseHoldReason" NOT NULL,
    "description" TEXT NOT NULL,
    "placedByUserId" TEXT,
    "placedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),
    "releasedByUserId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReleaseHold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArchiveRecord" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" "ArchiveKind" NOT NULL,
    "label" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "preserveSet" JSONB,
    "verifiedAt" TIMESTAMP(3),
    "verifiedByUserId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ArchiveRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningCapture" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "whatWorked" TEXT,
    "whatFailed" TEXT,
    "hiddenMultiplier" TEXT,
    "pricingAssumptionWrong" TEXT,
    "whatChangesNextTime" TEXT,
    "bidIntelExportedAt" TIMESTAMP(3),
    "bidIntelIngestedAt" TIMESTAMP(3),
    "capturedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearningCapture_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientInvoice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "status" "ClientInvoiceStatus" NOT NULL DEFAULT 'draft',
    "subtotalCents" INTEGER NOT NULL DEFAULT 0,
    "taxCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "issuedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "voidedAt" TIMESTAMP(3),
    "notes" TEXT,
    "memo" TEXT,
    "externalPaymentMethod" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientInvoiceLineItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL DEFAULT 1,
    "unitAmountCents" INTEGER NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientInvoiceLineItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuickBooksConnection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "realmId" TEXT,
    "accessTokenEncrypted" TEXT,
    "refreshTokenEncrypted" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "companyName" TEXT,
    "connected" BOOLEAN NOT NULL DEFAULT false,
    "oauthStateHash" TEXT,
    "oauthStateExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuickBooksConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QbAccountMap" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "category" "CatalogCategory" NOT NULL,
    "qbAccountId" TEXT NOT NULL,
    "qbAccountName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QbAccountMap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QbTermMap" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "qbTermId" TEXT NOT NULL,
    "qbTermName" TEXT NOT NULL,
    "dueDays" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QbTermMap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QbReconcileAlert" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "clientInvoiceId" TEXT,
    "qbInvoiceId" TEXT NOT NULL,
    "driftKind" TEXT NOT NULL,
    "localValue" TEXT,
    "qbValue" TEXT,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByUserId" TEXT,
    "resolveNote" TEXT,

    CONSTRAINT "QbReconcileAlert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QBSyncLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "syncType" TEXT NOT NULL DEFAULT 'write',
    "success" BOOLEAN NOT NULL,
    "qbId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QBSyncLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QboSnapshot" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "realmId" TEXT NOT NULL,
    "snapshotType" "QboSnapshotType" NOT NULL,
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "payload" JSONB NOT NULL,
    "computed" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "staleAfter" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QboSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CashPosition_tenantId_recordedAt_idx" ON "CashPosition"("tenantId", "recordedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BurdenProfile_tenantId_key" ON "BurdenProfile"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectBudget_tenantId_idx" ON "ProjectBudget"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectBudget_tenantId_projectId_key" ON "ProjectBudget"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX "BudgetLineItem_tenantId_budgetId_category_idx" ON "BudgetLineItem"("tenantId", "budgetId", "category");

-- CreateIndex
CREATE INDEX "BudgetLineItem_tenantId_sourceProjectCrewId_idx" ON "BudgetLineItem"("tenantId", "sourceProjectCrewId");

-- CreateIndex
CREATE INDEX "BudgetScenario_tenantId_projectId_idx" ON "BudgetScenario"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX "BudgetScenario_tenantId_deletedAt_idx" ON "BudgetScenario"("tenantId", "deletedAt");

-- CreateIndex
CREATE INDEX "VendorCommitment_tenantId_vendorId_idx" ON "VendorCommitment"("tenantId", "vendorId");

-- CreateIndex
CREATE INDEX "VendorCommitment_tenantId_projectId_idx" ON "VendorCommitment"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX "VendorCommitment_tenantId_status_idx" ON "VendorCommitment"("tenantId", "status");

-- CreateIndex
CREATE INDEX "PurchaseOrder_tenantId_commitmentId_idx" ON "PurchaseOrder"("tenantId", "commitmentId");

-- CreateIndex
CREATE INDEX "PurchaseOrder_tenantId_status_idx" ON "PurchaseOrder"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_tenantId_projectId_number_key" ON "PurchaseOrder"("tenantId", "projectId", "number");

-- CreateIndex
CREATE INDEX "VendorInvoice_tenantId_vendorId_idx" ON "VendorInvoice"("tenantId", "vendorId");

-- CreateIndex
CREATE INDEX "VendorInvoice_tenantId_documentId_idx" ON "VendorInvoice"("tenantId", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "VendorInvoice_tenantId_purchaseOrderId_invoiceNumber_key" ON "VendorInvoice"("tenantId", "purchaseOrderId", "invoiceNumber");

-- CreateIndex
CREATE UNIQUE INDEX "VendorPaymentStatus_tenantId_vendorInvoiceId_key" ON "VendorPaymentStatus"("tenantId", "vendorInvoiceId");

-- CreateIndex
CREATE INDEX "CommitmentLedgerEntry_tenantId_projectId_lifecycleStage_idx" ON "CommitmentLedgerEntry"("tenantId", "projectId", "lifecycleStage");

-- CreateIndex
CREATE INDEX "CommitmentLedgerEntry_tenantId_dueDate_idx" ON "CommitmentLedgerEntry"("tenantId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "CommitmentLedgerEntry_tenantId_sourceType_sourceId_lifecycl_key" ON "CommitmentLedgerEntry"("tenantId", "sourceType", "sourceId", "lifecycleStage");

-- CreateIndex
CREATE INDEX "RevenueLedgerEntry_tenantId_projectId_lifecycleStage_idx" ON "RevenueLedgerEntry"("tenantId", "projectId", "lifecycleStage");

-- CreateIndex
CREATE INDEX "RevenueLedgerEntry_tenantId_expectedAt_idx" ON "RevenueLedgerEntry"("tenantId", "expectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RevenueLedgerEntry_tenantId_sourceType_sourceId_lifecycleSt_key" ON "RevenueLedgerEntry"("tenantId", "sourceType", "sourceId", "lifecycleStage");

-- CreateIndex
CREATE INDEX "EFCSnapshot_tenantId_projectId_capturedAt_idx" ON "EFCSnapshot"("tenantId", "projectId", "capturedAt");

-- CreateIndex
CREATE INDEX "ActualizationEntry_tenantId_projectId_status_idx" ON "ActualizationEntry"("tenantId", "projectId", "status");

-- CreateIndex
CREATE INDEX "ActualizationEntry_tenantId_budgetLineItemId_idx" ON "ActualizationEntry"("tenantId", "budgetLineItemId");

-- CreateIndex
CREATE INDEX "OverageRequest_tenantId_projectId_currentStep_idx" ON "OverageRequest"("tenantId", "projectId", "currentStep");

-- CreateIndex
CREATE INDEX "OverageRequest_tenantId_resolvedAt_idx" ON "OverageRequest"("tenantId", "resolvedAt");

-- CreateIndex
CREATE INDEX "OverageTransition_tenantId_overageRequestId_idx" ON "OverageTransition"("tenantId", "overageRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "WrapPacket_tenantId_projectId_version_key" ON "WrapPacket"("tenantId", "projectId", "version");

-- CreateIndex
CREATE INDEX "OpenIssue_tenantId_projectId_status_idx" ON "OpenIssue"("tenantId", "projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ActualizationSummary_tenantId_projectId_key" ON "ActualizationSummary"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX "VendorCloseout_tenantId_state_idx" ON "VendorCloseout"("tenantId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "VendorCloseout_tenantId_vendorCommitmentId_key" ON "VendorCloseout"("tenantId", "vendorCommitmentId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollCloseout_tenantId_projectId_key" ON "PayrollCloseout"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX "BillingReadinessSnapshot_tenantId_projectId_runAt_idx" ON "BillingReadinessSnapshot"("tenantId", "projectId", "runAt");

-- CreateIndex
CREATE INDEX "CollectionNote_tenantId_projectId_stage_idx" ON "CollectionNote"("tenantId", "projectId", "stage");

-- CreateIndex
CREATE INDEX "CollectionNote_tenantId_stage_followUpAt_idx" ON "CollectionNote"("tenantId", "stage", "followUpAt");

-- CreateIndex
CREATE INDEX "ReleaseHold_tenantId_deliverableId_releasedAt_idx" ON "ReleaseHold"("tenantId", "deliverableId", "releasedAt");

-- CreateIndex
CREATE INDEX "ArchiveRecord_tenantId_projectId_kind_idx" ON "ArchiveRecord"("tenantId", "projectId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "LearningCapture_tenantId_projectId_key" ON "LearningCapture"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX "ClientInvoice_tenantId_projectId_idx" ON "ClientInvoice"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX "ClientInvoice_tenantId_contactId_idx" ON "ClientInvoice"("tenantId", "contactId");

-- CreateIndex
CREATE INDEX "ClientInvoice_tenantId_status_dueAt_idx" ON "ClientInvoice"("tenantId", "status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClientInvoice_tenantId_number_key" ON "ClientInvoice"("tenantId", "number");

-- CreateIndex
CREATE INDEX "ClientInvoiceLineItem_tenantId_invoiceId_idx" ON "ClientInvoiceLineItem"("tenantId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "QuickBooksConnection_tenantId_key" ON "QuickBooksConnection"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "QuickBooksConnection_tenantId_realmId_key" ON "QuickBooksConnection"("tenantId", "realmId");

-- CreateIndex
CREATE UNIQUE INDEX "QbAccountMap_tenantId_category_key" ON "QbAccountMap"("tenantId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "QbTermMap_tenantId_code_key" ON "QbTermMap"("tenantId", "code");

-- CreateIndex
CREATE INDEX "QbReconcileAlert_tenantId_resolvedAt_idx" ON "QbReconcileAlert"("tenantId", "resolvedAt");

-- CreateIndex
CREATE INDEX "QbReconcileAlert_tenantId_detectedAt_idx" ON "QbReconcileAlert"("tenantId", "detectedAt");

-- CreateIndex
CREATE INDEX "QBSyncLog_tenantId_entityType_entityId_idx" ON "QBSyncLog"("tenantId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "QBSyncLog_tenantId_syncType_createdAt_idx" ON "QBSyncLog"("tenantId", "syncType", "createdAt");

-- CreateIndex
CREATE INDEX "QboSnapshot_tenantId_realmId_snapshotType_fetchedAt_idx" ON "QboSnapshot"("tenantId", "realmId", "snapshotType", "fetchedAt" DESC);

-- AddForeignKey
ALTER TABLE "ProjectBudget" ADD CONSTRAINT "ProjectBudget_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetLineItem" ADD CONSTRAINT "BudgetLineItem_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "ProjectBudget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetScenario" ADD CONSTRAINT "BudgetScenario_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorCommitment" ADD CONSTRAINT "VendorCommitment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_commitmentId_fkey" FOREIGN KEY ("commitmentId") REFERENCES "VendorCommitment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorInvoice" ADD CONSTRAINT "VendorInvoice_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorPaymentStatus" ADD CONSTRAINT "VendorPaymentStatus_vendorInvoiceId_fkey" FOREIGN KEY ("vendorInvoiceId") REFERENCES "VendorInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitmentLedgerEntry" ADD CONSTRAINT "CommitmentLedgerEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitmentLedgerEntry" ADD CONSTRAINT "CommitmentLedgerEntry_vendorCommitmentId_fkey" FOREIGN KEY ("vendorCommitmentId") REFERENCES "VendorCommitment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitmentLedgerEntry" ADD CONSTRAINT "CommitmentLedgerEntry_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitmentLedgerEntry" ADD CONSTRAINT "CommitmentLedgerEntry_vendorInvoiceId_fkey" FOREIGN KEY ("vendorInvoiceId") REFERENCES "VendorInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitmentLedgerEntry" ADD CONSTRAINT "CommitmentLedgerEntry_hotCostEntryId_fkey" FOREIGN KEY ("hotCostEntryId") REFERENCES "HotCostEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevenueLedgerEntry" ADD CONSTRAINT "RevenueLedgerEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevenueLedgerEntry" ADD CONSTRAINT "RevenueLedgerEntry_clientInvoiceId_fkey" FOREIGN KEY ("clientInvoiceId") REFERENCES "ClientInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EFCSnapshot" ADD CONSTRAINT "EFCSnapshot_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActualizationEntry" ADD CONSTRAINT "ActualizationEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActualizationEntry" ADD CONSTRAINT "ActualizationEntry_budgetLineItemId_fkey" FOREIGN KEY ("budgetLineItemId") REFERENCES "BudgetLineItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OverageRequest" ADD CONSTRAINT "OverageRequest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OverageRequest" ADD CONSTRAINT "OverageRequest_budgetLineItemId_fkey" FOREIGN KEY ("budgetLineItemId") REFERENCES "BudgetLineItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OverageTransition" ADD CONSTRAINT "OverageTransition_overageRequestId_fkey" FOREIGN KEY ("overageRequestId") REFERENCES "OverageRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WrapPacket" ADD CONSTRAINT "WrapPacket_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenIssue" ADD CONSTRAINT "OpenIssue_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActualizationSummary" ADD CONSTRAINT "ActualizationSummary_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorCloseout" ADD CONSTRAINT "VendorCloseout_vendorCommitmentId_fkey" FOREIGN KEY ("vendorCommitmentId") REFERENCES "VendorCommitment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollCloseout" ADD CONSTRAINT "PayrollCloseout_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingReadinessSnapshot" ADD CONSTRAINT "BillingReadinessSnapshot_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectionNote" ADD CONSTRAINT "CollectionNote_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArchiveRecord" ADD CONSTRAINT "ArchiveRecord_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningCapture" ADD CONSTRAINT "LearningCapture_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientInvoice" ADD CONSTRAINT "ClientInvoice_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientInvoiceLineItem" ADD CONSTRAINT "ClientInvoiceLineItem_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "ClientInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;


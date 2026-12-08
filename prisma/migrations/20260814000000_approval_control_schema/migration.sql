CREATE TYPE "ApprovalStepKind" AS ENUM ('creative', 'legal', 'business_affairs', 'client', 'producer_signoff');
CREATE TYPE "ApprovalDecisionState" AS ENUM ('pending', 'approved', 'changes_requested', 'rejected');
CREATE TYPE "ExtraApprovalKind" AS ENUM ('overtime', 'meal_penalty', 'extra_day_player', 'reshoot', 'other');
CREATE TYPE "PacketType" AS ENUM ('bid', 'award', 'kickoff', 'tech_scout', 'ppm', 'shoot_day', 'post_turnover', 'release', 'wrap');
CREATE TYPE "PacketStatus" AS ENUM ('draft', 'locked', 'distributed', 'superseded');

CREATE TABLE "ApprovalChain" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ApprovalChain_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ApprovalStep" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "chainId" TEXT NOT NULL,
  "order" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "kind" "ApprovalStepKind" NOT NULL,
  "assigneeUserId" TEXT,
  "assigneeContactId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ApprovalStep_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ApprovalDecision" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "stepId" TEXT NOT NULL,
  "subjectType" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "scopeSnapshotId" TEXT,
  "deliverableId" TEXT,
  "budgetLineItemId" TEXT,
  "changeOrderId" TEXT,
  "permitId" TEXT,
  "coiRecordId" TEXT,
  "state" "ApprovalDecisionState" NOT NULL DEFAULT 'pending',
  "decidedByUserId" TEXT,
  "decidedAt" TIMESTAMP(3),
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ApprovalDecision_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ApprovalMemo" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "decisionId" TEXT NOT NULL,
  "authorId" TEXT,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ApprovalMemo_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExtraApproval" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "changeOrderId" TEXT,
  "kind" "ExtraApprovalKind" NOT NULL,
  "label" TEXT NOT NULL,
  "amountCents" INTEGER,
  "approvedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ExtraApproval_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PayrollPacket" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "payrollVendor" TEXT,
  "accountNumber" TEXT,
  "timecardsReady" BOOLEAN NOT NULL DEFAULT false,
  "paychexLinked" BOOLEAN NOT NULL DEFAULT false,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PayrollPacket_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Packet" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "type" "PacketType" NOT NULL,
  "version" INTEGER NOT NULL,
  "status" "PacketStatus" NOT NULL DEFAULT 'draft',
  "ownerId" TEXT,
  "contentJson" JSONB NOT NULL,
  "snapshotAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "supersededById" TEXT,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Packet_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PreferredRateHistory" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "vendorId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "rateCents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "unitLabel" TEXT,
  "paidAt" TIMESTAMP(3) NOT NULL,
  "sourceInvoiceId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PreferredRateHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ApprovalChain_tenantId_projectId_idx" ON "ApprovalChain"("tenantId", "projectId");
CREATE UNIQUE INDEX "ApprovalStep_tenantId_chainId_order_key" ON "ApprovalStep"("tenantId", "chainId", "order");
CREATE INDEX "ApprovalStep_tenantId_assigneeUserId_idx" ON "ApprovalStep"("tenantId", "assigneeUserId");
CREATE INDEX "ApprovalStep_tenantId_assigneeContactId_idx" ON "ApprovalStep"("tenantId", "assigneeContactId");
CREATE INDEX "ApprovalDecision_tenantId_stepId_idx" ON "ApprovalDecision"("tenantId", "stepId");
CREATE INDEX "ApprovalDecision_tenantId_subjectType_subjectId_idx" ON "ApprovalDecision"("tenantId", "subjectType", "subjectId");
CREATE INDEX "ApprovalDecision_tenantId_state_idx" ON "ApprovalDecision"("tenantId", "state");
CREATE INDEX "ApprovalDecision_tenantId_decidedByUserId_idx" ON "ApprovalDecision"("tenantId", "decidedByUserId");
CREATE INDEX "ApprovalDecision_tenantId_scopeSnapshotId_idx" ON "ApprovalDecision"("tenantId", "scopeSnapshotId");
CREATE INDEX "ApprovalDecision_tenantId_deliverableId_idx" ON "ApprovalDecision"("tenantId", "deliverableId");
CREATE INDEX "ApprovalDecision_tenantId_budgetLineItemId_idx" ON "ApprovalDecision"("tenantId", "budgetLineItemId");
CREATE INDEX "ApprovalDecision_tenantId_changeOrderId_idx" ON "ApprovalDecision"("tenantId", "changeOrderId");
CREATE INDEX "ApprovalDecision_tenantId_permitId_idx" ON "ApprovalDecision"("tenantId", "permitId");
CREATE INDEX "ApprovalDecision_tenantId_coiRecordId_idx" ON "ApprovalDecision"("tenantId", "coiRecordId");
CREATE INDEX "ApprovalMemo_tenantId_decisionId_idx" ON "ApprovalMemo"("tenantId", "decisionId");
CREATE INDEX "ApprovalMemo_tenantId_authorId_idx" ON "ApprovalMemo"("tenantId", "authorId");
CREATE INDEX "ExtraApproval_tenantId_projectId_idx" ON "ExtraApproval"("tenantId", "projectId");
CREATE INDEX "ExtraApproval_tenantId_changeOrderId_idx" ON "ExtraApproval"("tenantId", "changeOrderId");
CREATE INDEX "ExtraApproval_tenantId_approvedByUserId_idx" ON "ExtraApproval"("tenantId", "approvedByUserId");
CREATE UNIQUE INDEX "PayrollPacket_tenantId_projectId_key" ON "PayrollPacket"("tenantId", "projectId");
CREATE UNIQUE INDEX "Packet_tenantId_projectId_type_version_key" ON "Packet"("tenantId", "projectId", "type", "version");
CREATE UNIQUE INDEX "Packet_tenantId_supersededById_key" ON "Packet"("tenantId", "supersededById");
CREATE INDEX "Packet_tenantId_projectId_type_idx" ON "Packet"("tenantId", "projectId", "type");
CREATE INDEX "Packet_tenantId_status_idx" ON "Packet"("tenantId", "status");
CREATE INDEX "Packet_tenantId_ownerId_idx" ON "Packet"("tenantId", "ownerId");
CREATE INDEX "PreferredRateHistory_tenantId_vendorId_category_idx" ON "PreferredRateHistory"("tenantId", "vendorId", "category");
CREATE INDEX "PreferredRateHistory_tenantId_paidAt_idx" ON "PreferredRateHistory"("tenantId", "paidAt");

ALTER TABLE "ApprovalChain" ADD CONSTRAINT "ApprovalChain_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApprovalStep" ADD CONSTRAINT "ApprovalStep_chainId_fkey" FOREIGN KEY ("chainId") REFERENCES "ApprovalChain"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApprovalStep" ADD CONSTRAINT "ApprovalStep_assigneeContactId_fkey" FOREIGN KEY ("assigneeContactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "ApprovalStep"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_scopeSnapshotId_fkey" FOREIGN KEY ("scopeSnapshotId") REFERENCES "ScopeSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_deliverableId_fkey" FOREIGN KEY ("deliverableId") REFERENCES "Deliverable"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_budgetLineItemId_fkey" FOREIGN KEY ("budgetLineItemId") REFERENCES "BudgetLineItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_changeOrderId_fkey" FOREIGN KEY ("changeOrderId") REFERENCES "ChangeOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_permitId_fkey" FOREIGN KEY ("permitId") REFERENCES "Permit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApprovalDecision" ADD CONSTRAINT "ApprovalDecision_coiRecordId_fkey" FOREIGN KEY ("coiRecordId") REFERENCES "COIRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApprovalMemo" ADD CONSTRAINT "ApprovalMemo_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "ApprovalDecision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExtraApproval" ADD CONSTRAINT "ExtraApproval_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExtraApproval" ADD CONSTRAINT "ExtraApproval_changeOrderId_fkey" FOREIGN KEY ("changeOrderId") REFERENCES "ChangeOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PayrollPacket" ADD CONSTRAINT "PayrollPacket_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Packet" ADD CONSTRAINT "Packet_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Packet" ADD CONSTRAINT "Packet_supersededById_fkey" FOREIGN KEY ("supersededById") REFERENCES "Packet"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PreferredRateHistory" ADD CONSTRAINT "PreferredRateHistory_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

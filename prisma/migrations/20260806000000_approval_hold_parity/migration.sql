CREATE TABLE "ApprovalHold" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "ownerUserId" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ApprovalHold_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "SetIssue" ADD COLUMN "approvalHoldId" TEXT;
CREATE UNIQUE INDEX "SetIssue_approvalHoldId_key" ON "SetIssue"("approvalHoldId");
CREATE INDEX "ApprovalHold_tenantId_projectId_idx" ON "ApprovalHold"("tenantId", "projectId");
CREATE INDEX "ApprovalHold_tenantId_resolvedAt_idx" ON "ApprovalHold"("tenantId", "resolvedAt");
CREATE INDEX "ApprovalHold_ownerUserId_idx" ON "ApprovalHold"("ownerUserId");
ALTER TABLE "ApprovalHold" ADD CONSTRAINT "ApprovalHold_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SetIssue" ADD CONSTRAINT "SetIssue_approvalHoldId_fkey" FOREIGN KEY ("approvalHoldId") REFERENCES "ApprovalHold"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReleaseHold" ADD CONSTRAINT "ReleaseHold_deliverableId_fkey" FOREIGN KEY ("deliverableId") REFERENCES "Deliverable"("id") ON DELETE CASCADE ON UPDATE CASCADE;

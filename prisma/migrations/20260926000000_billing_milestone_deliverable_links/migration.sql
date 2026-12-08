-- CreateTable
CREATE TABLE "BillingMilestoneDeliverable" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "milestoneKey" TEXT NOT NULL,
    "deliverableId" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingMilestoneDeliverable_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BillingMilestoneDeliverable_tenantId_deliverableId_idx" ON "BillingMilestoneDeliverable"("tenantId", "deliverableId");

-- CreateIndex
CREATE INDEX "BillingMilestoneDeliverable_tenantId_projectId_idx" ON "BillingMilestoneDeliverable"("tenantId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "BillingMilestoneDeliverable_tenantId_projectId_milestoneKey_key" ON "BillingMilestoneDeliverable"("tenantId", "projectId", "milestoneKey", "deliverableId");

-- AddForeignKey
ALTER TABLE "BillingMilestoneDeliverable" ADD CONSTRAINT "BillingMilestoneDeliverable_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingMilestoneDeliverable" ADD CONSTRAINT "BillingMilestoneDeliverable_deliverableId_fkey" FOREIGN KEY ("deliverableId") REFERENCES "Deliverable"("id") ON DELETE CASCADE ON UPDATE CASCADE;


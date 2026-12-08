CREATE TABLE "PortalTask" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "status" TEXT NOT NULL DEFAULT 'todo',
  "createdBy" TEXT NOT NULL,
  "createdByName" TEXT NOT NULL,
  "assignedTo" TEXT NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "dueDate" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PortalTask_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PortalNotification" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "forAdmin" BOOLEAN NOT NULL,
  "read" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortalNotification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PortalTask_tenantId_projectId_assignedTo_idx" ON "PortalTask"("tenantId", "projectId", "assignedTo");
CREATE INDEX "PortalTask_tenantId_assignedTo_status_idx" ON "PortalTask"("tenantId", "assignedTo", "status");
CREATE INDEX "PortalNotification_tenantId_projectId_forAdmin_read_idx" ON "PortalNotification"("tenantId", "projectId", "forAdmin", "read");

ALTER TABLE "PortalTask" ADD CONSTRAINT "PortalTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PortalNotification" ADD CONSTRAINT "PortalNotification_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

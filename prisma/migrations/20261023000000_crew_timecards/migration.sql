-- CreateTable
CREATE TABLE "Timecard" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "projectCrewId" TEXT NOT NULL,
    "workDate" DATE NOT NULL,
    "callTime" TEXT NOT NULL,
    "mealOutTime" TEXT,
    "mealInTime" TEXT,
    "wrapTime" TEXT NOT NULL,
    "miles" INTEGER,
    "workedTenths" INTEGER NOT NULL,
    "straightTenths" INTEGER NOT NULL,
    "overtimeTenths" INTEGER NOT NULL,
    "doubleTimeTenths" INTEGER NOT NULL,
    "guaranteeApplied" BOOLEAN NOT NULL DEFAULT false,
    "laborCents" INTEGER NOT NULL,
    "kitCents" INTEGER NOT NULL DEFAULT 0,
    "perDiemCents" INTEGER NOT NULL DEFAULT 0,
    "mileageCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Timecard_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Timecard_tenantId_projectId_idx" ON "Timecard"("tenantId", "projectId");

-- CreateIndex
CREATE INDEX "Timecard_projectCrewId_idx" ON "Timecard"("projectCrewId");

-- CreateIndex
CREATE UNIQUE INDEX "Timecard_tenantId_projectCrewId_workDate_key" ON "Timecard"("tenantId", "projectCrewId", "workDate");

-- AddForeignKey
ALTER TABLE "Timecard" ADD CONSTRAINT "Timecard_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Timecard" ADD CONSTRAINT "Timecard_projectCrewId_fkey" FOREIGN KEY ("projectCrewId") REFERENCES "ProjectCrew"("id") ON DELETE CASCADE ON UPDATE CASCADE;


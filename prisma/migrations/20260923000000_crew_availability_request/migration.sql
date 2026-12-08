-- CreateEnum
CREATE TYPE "CrewAvailabilityDeliveryStatus" AS ENUM ('pending', 'sent', 'delivered', 'bounced', 'complained', 'failed');

-- CreateEnum
CREATE TYPE "CrewAvailabilityResponse" AS ENUM ('pending', 'available', 'unavailable', 'tentative');

-- CreateTable
CREATE TABLE "CrewAvailabilityRequest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "projectCrewId" TEXT NOT NULL,
    "crewMemberId" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailLower" TEXT NOT NULL,
    "phone" TEXT,
    "role" TEXT NOT NULL,
    "dayRateCents" INTEGER,
    "kitFeeCents" INTEGER,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "locationName" TEXT,
    "message" TEXT,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "emailStatus" "CrewAvailabilityDeliveryStatus" NOT NULL DEFAULT 'pending',
    "emailProviderId" TEXT,
    "emailSentAt" TIMESTAMP(3),
    "emailError" TEXT,
    "emailAttempts" INTEGER NOT NULL DEFAULT 0,
    "firstViewedAt" TIMESTAMP(3),
    "lastViewedAt" TIMESTAMP(3),
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "response" "CrewAvailabilityResponse" NOT NULL DEFAULT 'pending',
    "respondedAt" TIMESTAMP(3),
    "responseNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrewAvailabilityRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CrewAvailabilityRequest_token_key" ON "CrewAvailabilityRequest"("token");

-- CreateIndex
CREATE UNIQUE INDEX "CrewAvailabilityRequest_projectCrewId_key" ON "CrewAvailabilityRequest"("projectCrewId");

-- CreateIndex
CREATE INDEX "CrewAvailabilityRequest_tenantId_projectCrewId_idx" ON "CrewAvailabilityRequest"("tenantId", "projectCrewId");

-- CreateIndex
CREATE INDEX "CrewAvailabilityRequest_projectId_idx" ON "CrewAvailabilityRequest"("projectId");

-- CreateIndex
CREATE INDEX "CrewAvailabilityRequest_tenantId_idx" ON "CrewAvailabilityRequest"("tenantId");

-- CreateIndex
CREATE INDEX "CrewAvailabilityRequest_crewMemberId_idx" ON "CrewAvailabilityRequest"("crewMemberId");

-- CreateIndex
CREATE INDEX "CrewAvailabilityRequest_emailProviderId_idx" ON "CrewAvailabilityRequest"("emailProviderId");

-- AddForeignKey
ALTER TABLE "CrewAvailabilityRequest" ADD CONSTRAINT "CrewAvailabilityRequest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrewAvailabilityRequest" ADD CONSTRAINT "CrewAvailabilityRequest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrewAvailabilityRequest" ADD CONSTRAINT "CrewAvailabilityRequest_projectCrewId_fkey" FOREIGN KEY ("projectCrewId") REFERENCES "ProjectCrew"("id") ON DELETE CASCADE ON UPDATE CASCADE;

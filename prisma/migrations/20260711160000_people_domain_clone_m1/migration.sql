-- CreateEnum
CREATE TYPE "ActivityType" AS ENUM ('note', 'email_sent', 'email_received', 'call', 'meeting', 'stage_change', 'created', 'updated');

-- CreateEnum
CREATE TYPE "ContactStage" AS ENUM ('lead', 'qualifying', 'active_contact', 'active_conversation', 'client_account', 'client_past', 'inactive_contact');

-- CreateEnum
CREATE TYPE "PreferredTier" AS ENUM ('standard', 'preferred', 'top');

-- CreateEnum
CREATE TYPE "UnionStatus" AS ENUM ('NON_UNION', 'SAG_AFTRA', 'SAG_ELIGIBLE', 'FI_CORE');

-- CreateEnum
CREATE TYPE "SocialPlatform" AS ENUM ('INSTAGRAM', 'TIKTOK', 'YOUTUBE', 'X', 'LINKEDIN', 'OTHER');

-- CreateEnum
CREATE TYPE "InfluencerTier" AS ENUM ('NOT_APPLICABLE', 'NANO', 'MICRO', 'MID_TIER', 'MACRO', 'MEGA', 'CELEBRITY');

-- CreateEnum
CREATE TYPE "PersonRateCardUnit" AS ENUM ('DAY', 'HALF_DAY', 'HOUR', 'FLAT', 'PER_DELIVERABLE');

-- CreateEnum
CREATE TYPE "W9RequestStatus" AS ENUM ('REQUESTED', 'VIEWED', 'RECEIVED', 'CANCELLED', 'EXPIRED');

-- DropIndex
DROP INDEX "Contact_tenantId_email_key";

-- AlterTable
ALTER TABLE "Brief" ADD COLUMN     "contactId" TEXT;

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "billingCity" TEXT,
ADD COLUMN     "billingState" TEXT,
ADD COLUMN     "billingStreet" TEXT,
ADD COLUMN     "billingZip" TEXT,
ADD COLUMN     "blogSubscriber" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "callBookedAt" TIMESTAMP(3),
ADD COLUMN     "company" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "doNotContact" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "dripLastStep" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "dripLastStepSentAt" TIMESTAMP(3),
ADD COLUMN     "dripPauseReason" TEXT,
ADD COLUMN     "dripPausedAt" TIMESTAMP(3),
ADD COLUMN     "dripSequence" TEXT,
ADD COLUMN     "dripStartedAt" TIMESTAMP(3),
ADD COLUMN     "dripWorkflowRunId" TEXT,
ADD COLUMN     "instagram" TEXT,
ADD COLUMN     "lastContact" TIMESTAMP(3),
ADD COLUMN     "nextAction" TEXT,
ADD COLUMN     "personId" TEXT,
ADD COLUMN     "qbCustomerId" TEXT,
ADD COLUMN     "qbCustomerLastSyncedAt" TIMESTAMP(3),
ADD COLUMN     "qbCustomerSyncError" TEXT,
ADD COLUMN     "qbCustomerSyncStatus" TEXT,
ADD COLUMN     "qbLifetimePaidCents" INTEGER,
ADD COLUMN     "qbLifetimePaidSyncedAt" TIMESTAMP(3),
ADD COLUMN     "schedulerEventId" TEXT,
ADD COLUMN     "schedulerProvider" TEXT,
ADD COLUMN     "sourceFiles" TEXT,
ADD COLUMN     "stage" "ContactStage" NOT NULL DEFAULT 'lead',
ADD COLUMN     "unsubscribeToken" TEXT;

-- AlterTable
ALTER TABLE "Estimate" ADD COLUMN     "contactId" TEXT;

-- AlterTable
ALTER TABLE "Opportunity" ADD COLUMN     "contactId" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "lastTouch" TIMESTAMP(3),
ADD COLUMN     "nextAction" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "contactId" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Person" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "isShared" BOOLEAN NOT NULL DEFAULT false,
    "displayName" TEXT NOT NULL,
    "legalName" TEXT,
    "preferredPronouns" TEXT,
    "primaryEmail" TEXT,
    "phoneMobile" TEXT,
    "phoneOffice" TEXT,
    "instagramHandle" TEXT,
    "linkedinUrl" TEXT,
    "website" TEXT,
    "dayRateCents" INTEGER,
    "kitFeeCents" INTEGER,
    "gearNotes" TEXT,
    "crewIntakeSubmittedAt" TIMESTAMP(3),
    "crewIntakeReviewedAt" TIMESTAMP(3),
    "city" TEXT,
    "state" TEXT,
    "country" TEXT,
    "timezone" TEXT,
    "pocketFamily" TEXT,
    "pocketInterests" TEXT,
    "pocketPrefs" TEXT,
    "pocketHook" TEXT,
    "isVendor" BOOLEAN NOT NULL DEFAULT false,
    "isOwnStaff" BOOLEAN NOT NULL DEFAULT false,
    "preferredTier" "PreferredTier" NOT NULL DEFAULT 'standard',
    "mergedIntoPersonId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Person_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonMergeEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "sourcePersonId" TEXT NOT NULL,
    "targetPersonId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "contactsMigrated" INTEGER NOT NULL DEFAULT 0,
    "crewMembersMigrated" INTEGER NOT NULL DEFAULT 0,
    "castMembersMigrated" INTEGER NOT NULL DEFAULT 0,
    "talentMigrated" INTEGER NOT NULL DEFAULT 0,
    "vendorContactsMigrated" INTEGER NOT NULL DEFAULT 0,
    "migratedRecords" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonMergeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrewMember" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "isShared" BOOLEAN NOT NULL DEFAULT false,
    "personId" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "role" TEXT NOT NULL,
    "dayRateCents" INTEGER,
    "kitFeeCents" INTEGER,
    "notes" TEXT,
    "city" TEXT,
    "state" TEXT,
    "website" TEXT,
    "instagram" TEXT,
    "imdb" TEXT,
    "qbVendorId" TEXT,
    "w9OnFile" BOOLEAN NOT NULL DEFAULT false,
    "ndaOnFile" BOOLEAN NOT NULL DEFAULT false,
    "rating" INTEGER,
    "lastBooked" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "tags" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "metroArea" TEXT,
    "canonicalDepartment" TEXT,
    "headlinePosition" TEXT,
    "priorityTier" TEXT,
    "validationTier" TEXT,
    "dayRateLowCents" INTEGER,
    "dayRateHighCents" INTEGER,
    "sourceLayers" TEXT,
    "lastVerifiedAt" TIMESTAMP(3),

    CONSTRAINT "CrewMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CastMember" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "isShared" BOOLEAN NOT NULL DEFAULT false,
    "personId" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "agentName" TEXT,
    "agentEmail" TEXT,
    "agentPhone" TEXT,
    "managerName" TEXT,
    "managerEmail" TEXT,
    "managerPhone" TEXT,
    "emergencyContactName" TEXT,
    "emergencyContactPhone" TEXT,
    "city" TEXT,
    "state" TEXT,
    "photoUrl" TEXT,
    "height" TEXT,
    "weight" TEXT,
    "shirtSize" TEXT,
    "pantSize" TEXT,
    "shoeSize" TEXT,
    "dressSize" TEXT,
    "unionStatus" "UnionStatus" NOT NULL DEFAULT 'NON_UNION',
    "website" TEXT,
    "imdbUrl" TEXT,
    "dietaryRestrictions" TEXT,
    "allergies" TEXT,
    "previousBrandWork" TEXT,
    "tags" TEXT,
    "rating" INTEGER,
    "lastBooked" TIMESTAMP(3),
    "notes" TEXT,
    "instagramHandle" TEXT,
    "tiktokHandle" TEXT,
    "youtubeHandle" TEXT,
    "xHandle" TEXT,
    "primaryPlatform" "SocialPlatform",
    "followerCount" INTEGER,
    "engagementRate" DOUBLE PRECISION,
    "contentNiche" TEXT,
    "audienceDemoSummary" TEXT,
    "contentStyle" TEXT,
    "preferredFormats" TEXT,
    "mediaKitUrl" TEXT,
    "hasOwnCrew" BOOLEAN NOT NULL DEFAULT false,
    "influencerTier" "InfluencerTier" NOT NULL DEFAULT 'NOT_APPLICABLE',
    "contactId" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CastMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Talent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "isShared" BOOLEAN NOT NULL DEFAULT true,
    "personId" TEXT,
    "entityId" TEXT,
    "name" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "primaryMarket" TEXT,
    "workMarkets" TEXT,
    "ageBucket" TEXT,
    "ageRange" TEXT,
    "gender" TEXT,
    "ethnicity" TEXT,
    "unionStatus" TEXT,
    "languages" TEXT,
    "specialSkills" TEXT,
    "talentBucket" TEXT,
    "primaryCategory" TEXT,
    "tier" TEXT,
    "priorityTier" TEXT,
    "producerPriority" TEXT,
    "productionFitTags" TEXT,
    "commercialFitTags" TEXT,
    "unscriptedFitTags" TEXT,
    "hostFitTags" TEXT,
    "audienceSignalTags" TEXT,
    "castingTypeTags" TEXT,
    "sessionTags" TEXT,
    "screenRelevance" TEXT,
    "agencyName" TEXT,
    "agencyPrimaryMarket" TEXT,
    "agencyPhone" TEXT,
    "bookingEmail" TEXT,
    "agentContacts" TEXT,
    "talentEmail" TEXT,
    "talentPhone" TEXT,
    "representationStatus" TEXT,
    "publicProfileUrl" TEXT,
    "officialWebsite" TEXT,
    "resumeUrl" TEXT,
    "reelUrl" TEXT,
    "headshotPrimaryUrl" TEXT,
    "headshotCount" INTEGER,
    "portfolioCount" INTEGER,
    "hasReel" BOOLEAN NOT NULL DEFAULT false,
    "hasResume" BOOLEAN NOT NULL DEFAULT false,
    "audioDemoCount" INTEGER,
    "materialsBand" TEXT,
    "commercialSessionFloorCents" INTEGER,
    "theatricalDayFloorCents" INTEGER,
    "corporateDayLowCents" INTEGER,
    "corporateDayHighCents" INTEGER,
    "rateNote" TEXT,
    "budgetTierLowCents" INTEGER,
    "budgetTierHighCents" INTEGER,
    "budgetTierBand" TEXT,
    "rateQuotePriority" TEXT,
    "usageEscalationRisk" TEXT,
    "qualityScore" INTEGER,
    "qualityGate" TEXT,
    "verificationStatus" TEXT,
    "sourceFreshnessTier" TEXT,
    "sourceAuthority" TEXT,
    "validationTier" TEXT,
    "lastVerifiedAt" TIMESTAMP(3),
    "rawNotes" TEXT,
    "deletedAt" TIMESTAMP(3),
    "importedFromKb" BOOLEAN NOT NULL DEFAULT false,
    "notePath" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Talent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorContact" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "roleLabel" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "VendorContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Activity" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "type" "ActivityType" NOT NULL,
    "action" TEXT,
    "description" TEXT NOT NULL,
    "metadata" JSONB,
    "contactId" TEXT,
    "opportunityId" TEXT,
    "crewMemberId" TEXT,
    "castMemberId" TEXT,
    "projectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Activity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApiRateLimit" (
    "id" TEXT NOT NULL,
    "ip" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApiRateLimit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonRateCard" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "serviceLabel" TEXT,
    "dayRateCents" INTEGER,
    "halfDayRateCents" INTEGER,
    "kitFeeCents" INTEGER,
    "otMultiplier" DECIMAL(4,2),
    "unit" "PersonRateCardUnit" NOT NULL DEFAULT 'DAY',
    "notes" TEXT,
    "effectiveDate" TIMESTAMP(3),
    "supersededByCardId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "PersonRateCard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonFollowUp" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "snoozeUntil" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "recurringDays" INTEGER,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "PersonFollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "W9Request" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "status" "W9RequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "recipientName" TEXT,
    "recipientEmail" TEXT,
    "requestedByUserId" TEXT,
    "requestedByName" TEXT,
    "expiresAt" TIMESTAMP(3),
    "viewedAt" TIMESTAMP(3),
    "fileUrl" TEXT,
    "fileName" TEXT,
    "fileSize" INTEGER,
    "fileType" TEXT,
    "uploadedAt" TIMESTAMP(3),
    "uploadedByName" TEXT,
    "uploadedIp" TEXT,
    "uploadedUserAgent" TEXT,
    "lastEmailSentAt" TIMESTAMP(3),
    "lastEmailRecipient" TEXT,
    "lastEmailProviderId" TEXT,
    "lastEmailError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "W9Request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Person_tenantId_idx" ON "Person"("tenantId");

-- CreateIndex
CREATE INDEX "Person_primaryEmail_idx" ON "Person"("primaryEmail");

-- CreateIndex
CREATE INDEX "Person_displayName_idx" ON "Person"("displayName");

-- CreateIndex
CREATE INDEX "Person_deletedAt_idx" ON "Person"("deletedAt");

-- CreateIndex
CREATE INDEX "Person_mergedIntoPersonId_idx" ON "Person"("mergedIntoPersonId");

-- CreateIndex
CREATE INDEX "Person_tenantId_preferredTier_displayName_idx" ON "Person"("tenantId", "preferredTier", "displayName");

-- CreateIndex
CREATE INDEX "Person_tenantId_crewIntakeSubmittedAt_crewIntakeReviewedAt_idx" ON "Person"("tenantId", "crewIntakeSubmittedAt", "crewIntakeReviewedAt");

-- CreateIndex
CREATE INDEX "PersonMergeEvent_sourcePersonId_idx" ON "PersonMergeEvent"("sourcePersonId");

-- CreateIndex
CREATE INDEX "PersonMergeEvent_targetPersonId_idx" ON "PersonMergeEvent"("targetPersonId");

-- CreateIndex
CREATE INDEX "PersonMergeEvent_actorUserId_idx" ON "PersonMergeEvent"("actorUserId");

-- CreateIndex
CREATE INDEX "PersonMergeEvent_tenantId_idx" ON "PersonMergeEvent"("tenantId");

-- CreateIndex
CREATE INDEX "PersonMergeEvent_createdAt_idx" ON "PersonMergeEvent"("createdAt");

-- CreateIndex
CREATE INDEX "CrewMember_deletedAt_idx" ON "CrewMember"("deletedAt");

-- CreateIndex
CREATE INDEX "CrewMember_role_idx" ON "CrewMember"("role");

-- CreateIndex
CREATE INDEX "CrewMember_metroArea_idx" ON "CrewMember"("metroArea");

-- CreateIndex
CREATE INDEX "CrewMember_canonicalDepartment_idx" ON "CrewMember"("canonicalDepartment");

-- CreateIndex
CREATE INDEX "CrewMember_priorityTier_idx" ON "CrewMember"("priorityTier");

-- CreateIndex
CREATE INDEX "CrewMember_tenantId_idx" ON "CrewMember"("tenantId");

-- CreateIndex
CREATE INDEX "CrewMember_isShared_idx" ON "CrewMember"("isShared");

-- CreateIndex
CREATE INDEX "CrewMember_qbVendorId_idx" ON "CrewMember"("qbVendorId");

-- CreateIndex
CREATE INDEX "CrewMember_personId_idx" ON "CrewMember"("personId");

-- CreateIndex
CREATE INDEX "CastMember_deletedAt_idx" ON "CastMember"("deletedAt");

-- CreateIndex
CREATE INDEX "CastMember_influencerTier_idx" ON "CastMember"("influencerTier");

-- CreateIndex
CREATE INDEX "CastMember_contactId_idx" ON "CastMember"("contactId");

-- CreateIndex
CREATE INDEX "CastMember_tenantId_idx" ON "CastMember"("tenantId");

-- CreateIndex
CREATE INDEX "CastMember_isShared_idx" ON "CastMember"("isShared");

-- CreateIndex
CREATE INDEX "CastMember_personId_idx" ON "CastMember"("personId");

-- CreateIndex
CREATE INDEX "Talent_region_deletedAt_idx" ON "Talent"("region", "deletedAt");

-- CreateIndex
CREATE INDEX "Talent_tenantId_isShared_idx" ON "Talent"("tenantId", "isShared");

-- CreateIndex
CREATE INDEX "Talent_primaryMarket_idx" ON "Talent"("primaryMarket");

-- CreateIndex
CREATE INDEX "Talent_priorityTier_idx" ON "Talent"("priorityTier");

-- CreateIndex
CREATE INDEX "Talent_agencyName_idx" ON "Talent"("agencyName");

-- CreateIndex
CREATE INDEX "Talent_unionStatus_idx" ON "Talent"("unionStatus");

-- CreateIndex
CREATE INDEX "Talent_ageBucket_gender_idx" ON "Talent"("ageBucket", "gender");

-- CreateIndex
CREATE INDEX "Talent_talentBucket_idx" ON "Talent"("talentBucket");

-- CreateIndex
CREATE INDEX "Talent_qualityScore_idx" ON "Talent"("qualityScore");

-- CreateIndex
CREATE INDEX "Talent_deletedAt_idx" ON "Talent"("deletedAt");

-- CreateIndex
CREATE INDEX "Talent_personId_idx" ON "Talent"("personId");

-- CreateIndex
CREATE UNIQUE INDEX "Talent_tenantId_entityId_key" ON "Talent"("tenantId", "entityId");

-- CreateIndex
CREATE INDEX "VendorContact_personId_idx" ON "VendorContact"("personId");

-- CreateIndex
CREATE INDEX "VendorContact_vendorId_idx" ON "VendorContact"("vendorId");

-- CreateIndex
CREATE INDEX "VendorContact_tenantId_idx" ON "VendorContact"("tenantId");

-- CreateIndex
CREATE INDEX "VendorContact_deletedAt_idx" ON "VendorContact"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "VendorContact_tenantId_personId_vendorId_key" ON "VendorContact"("tenantId", "personId", "vendorId");

-- CreateIndex
CREATE INDEX "Activity_contactId_idx" ON "Activity"("contactId");

-- CreateIndex
CREATE INDEX "Activity_createdAt_idx" ON "Activity"("createdAt");

-- CreateIndex
CREATE INDEX "Activity_type_idx" ON "Activity"("type");

-- CreateIndex
CREATE INDEX "Activity_tenantId_action_createdAt_idx" ON "Activity"("tenantId", "action", "createdAt");

-- CreateIndex
CREATE INDEX "Activity_castMemberId_idx" ON "Activity"("castMemberId");

-- CreateIndex
CREATE INDEX "Activity_projectId_idx" ON "Activity"("projectId");

-- CreateIndex
CREATE INDEX "Activity_tenantId_idx" ON "Activity"("tenantId");

-- CreateIndex
CREATE INDEX "Activity_crewMemberId_idx" ON "Activity"("crewMemberId");

-- CreateIndex
CREATE INDEX "Activity_opportunityId_idx" ON "Activity"("opportunityId");

-- CreateIndex
CREATE INDEX "ApiRateLimit_ip_action_createdAt_idx" ON "ApiRateLimit"("ip", "action", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PersonRateCard_supersededByCardId_key" ON "PersonRateCard"("supersededByCardId");

-- CreateIndex
CREATE INDEX "PersonRateCard_personId_idx" ON "PersonRateCard"("personId");

-- CreateIndex
CREATE INDEX "PersonRateCard_tenantId_idx" ON "PersonRateCard"("tenantId");

-- CreateIndex
CREATE INDEX "PersonRateCard_deletedAt_idx" ON "PersonRateCard"("deletedAt");

-- CreateIndex
CREATE INDEX "PersonRateCard_supersededByCardId_idx" ON "PersonRateCard"("supersededByCardId");

-- CreateIndex
CREATE INDEX "PersonRateCard_createdByUserId_idx" ON "PersonRateCard"("createdByUserId");

-- CreateIndex
CREATE INDEX "PersonRateCard_personId_serviceLabel_idx" ON "PersonRateCard"("personId", "serviceLabel");

-- CreateIndex
CREATE INDEX "PersonFollowUp_personId_deletedAt_idx" ON "PersonFollowUp"("personId", "deletedAt");

-- CreateIndex
CREATE INDEX "PersonFollowUp_tenantId_idx" ON "PersonFollowUp"("tenantId");

-- CreateIndex
CREATE INDEX "PersonFollowUp_dueAt_idx" ON "PersonFollowUp"("dueAt");

-- CreateIndex
CREATE INDEX "PersonFollowUp_completedAt_idx" ON "PersonFollowUp"("completedAt");

-- CreateIndex
CREATE UNIQUE INDEX "W9Request_token_key" ON "W9Request"("token");

-- CreateIndex
CREATE INDEX "W9Request_tenantId_idx" ON "W9Request"("tenantId");

-- CreateIndex
CREATE INDEX "W9Request_personId_status_idx" ON "W9Request"("personId", "status");

-- CreateIndex
CREATE INDEX "W9Request_createdAt_idx" ON "W9Request"("createdAt");

-- CreateIndex
CREATE INDEX "W9Request_uploadedAt_idx" ON "W9Request"("uploadedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_schedulerEventId_key" ON "Contact"("schedulerEventId");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_unsubscribeToken_key" ON "Contact"("unsubscribeToken");

-- CreateIndex
CREATE INDEX "Contact_stage_idx" ON "Contact"("stage");

-- CreateIndex
CREATE INDEX "Contact_lastContact_idx" ON "Contact"("lastContact");

-- CreateIndex
CREATE INDEX "Contact_deletedAt_idx" ON "Contact"("deletedAt");

-- CreateIndex
CREATE INDEX "Contact_tenantId_idx" ON "Contact"("tenantId");

-- CreateIndex
CREATE INDEX "Contact_personId_idx" ON "Contact"("personId");

-- CreateIndex
CREATE INDEX "Contact_qbCustomerId_idx" ON "Contact"("qbCustomerId");

-- CreateIndex
CREATE INDEX "Contact_callBookedAt_idx" ON "Contact"("callBookedAt");

-- CreateIndex
CREATE INDEX "Contact_dripPausedAt_dripLastStep_dripLastStepSentAt_idx" ON "Contact"("dripPausedAt", "dripLastStep", "dripLastStepSentAt");

-- CreateIndex
CREATE INDEX "Contact_tenantId_email_idx" ON "Contact"("tenantId", "email");

-- CreateIndex
CREATE INDEX "Opportunity_deletedAt_idx" ON "Opportunity"("deletedAt");

-- AddForeignKey
ALTER TABLE "Brief" ADD CONSTRAINT "Brief_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Estimate" ADD CONSTRAINT "Estimate_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Opportunity" ADD CONSTRAINT "Opportunity_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Person" ADD CONSTRAINT "Person_mergedIntoPersonId_fkey" FOREIGN KEY ("mergedIntoPersonId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonMergeEvent" ADD CONSTRAINT "PersonMergeEvent_targetPersonId_fkey" FOREIGN KEY ("targetPersonId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrewMember" ADD CONSTRAINT "CrewMember_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CastMember" ADD CONSTRAINT "CastMember_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CastMember" ADD CONSTRAINT "CastMember_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Talent" ADD CONSTRAINT "Talent_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorContact" ADD CONSTRAINT "VendorContact_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorContact" ADD CONSTRAINT "VendorContact_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_crewMemberId_fkey" FOREIGN KEY ("crewMemberId") REFERENCES "CrewMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_castMemberId_fkey" FOREIGN KEY ("castMemberId") REFERENCES "CastMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonRateCard" ADD CONSTRAINT "PersonRateCard_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonRateCard" ADD CONSTRAINT "PersonRateCard_supersededByCardId_fkey" FOREIGN KEY ("supersededByCardId") REFERENCES "PersonRateCard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonFollowUp" ADD CONSTRAINT "PersonFollowUp_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "W9Request" ADD CONSTRAINT "W9Request_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Donor parity: CrewMember email uniqueness is a PARTIAL unique on
-- (tenantId, email) over live rows only (soft-deleted rows release the
-- address). Prisma cannot model partial uniques; raw SQL per the donor's own
-- migration precedent.
CREATE UNIQUE INDEX "CrewMember_tenantId_email_active_key"
  ON "CrewMember"("tenantId", "email")
  WHERE "deletedAt" IS NULL AND "email" IS NOT NULL;

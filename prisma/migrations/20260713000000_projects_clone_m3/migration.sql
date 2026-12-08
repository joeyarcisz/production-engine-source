-- CreateEnum
CREATE TYPE "ProjectPhase" AS ENUM ('brief', 'scope_bid', 'awarded', 'pre_pro', 'shoot', 'post', 'wrap', 'closed');

-- CreateEnum
CREATE TYPE "ScheduleBlockType" AS ENUM ('CREW_CALL', 'LOAD_IN', 'SAFETY_MEETING', 'TALENT_ARRIVAL', 'HMU', 'WARDROBE', 'BLOCKING_REHEARSAL', 'SHOT', 'SETUP_RESET', 'MEAL_BREAK', 'COMPANY_MOVE', 'CLIENT_REVIEW', 'WRAP_LOAD_OUT', 'CUSTOM');

-- CreateEnum
CREATE TYPE "ScheduleBlockTrack" AS ENUM ('PRODUCTION', 'TALENT');

-- CreateEnum
CREATE TYPE "ShootDayScheduleStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'LIVE');

-- CreateEnum
CREATE TYPE "ShotListWorkflowStatus" AS ENUM ('PLANNING', 'FIELD_ACTIVE', 'WRAPPED', 'INGESTED', 'IN_POST', 'DELIVERED');

-- CreateEnum
CREATE TYPE "ShotIngestStatus" AS ENUM ('NOT_RECEIVED', 'RECEIVED', 'INGESTED', 'TAGGED', 'IN_POST', 'DELIVERED', 'MISSING_MEDIA');

-- CreateEnum
CREATE TYPE "ProjectFileCategory" AS ENUM ('NDA', 'RELEASE_TALENT', 'RELEASE_LOCATION', 'INSURANCE', 'CONTRACT', 'OTHER', 'TALENT_CONTRACT', 'TALENT_MEDIA_KIT');

-- CreateEnum
CREATE TYPE "RoleType" AS ENUM ('PRINCIPAL', 'FEATURED_EXTRA', 'EXTRA', 'VOICE_OVER', 'HAND_MODEL', 'STAND_IN', 'STUNT', 'INFLUENCER', 'BRAND_AMBASSADOR', 'HOST_PRESENTER');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('SCOUTED', 'CONTACTED', 'NEGOTIATING', 'BOOKED', 'CONFIRMED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BookingSource" AS ENUM ('AGENCY', 'DIRECT', 'CASTING_CALL', 'REFERRAL', 'SOCIAL_MEDIA', 'OTHER');

-- CreateEnum
CREATE TYPE "PaymentStructure" AS ENUM ('FLAT_FEE', 'PER_DELIVERABLE', 'MILESTONE', 'HYBRID');

-- CreateEnum
CREATE TYPE "ContentOwnership" AS ENUM ('CREATOR_OWNS_BRAND_LICENSE', 'WORK_FOR_HIRE');

-- CreateEnum
CREATE TYPE "ExclusivityType" AS ENUM ('NONE', 'CATEGORY', 'COMPETITOR_SPECIFIC', 'FULL');

-- CreateEnum
CREATE TYPE "W9Status" AS ENUM ('NOT_REQUESTED', 'REQUESTED', 'RECEIVED');

-- CreateEnum
CREATE TYPE "UsageDurationStart" AS ENUM ('SHOOT_DATE', 'APPROVAL_DATE', 'FIRST_POST_DATE');

-- CreateEnum
CREATE TYPE "ReleaseFormStatus" AS ENUM ('NOT_SENT', 'SENT', 'SIGNED');

-- CreateEnum
CREATE TYPE "DeliverableFormat" AS ENUM ('IG_REEL', 'IG_STORY', 'IG_FEED_POST', 'IG_CAROUSEL', 'TIKTOK', 'TIKTOK_STORY', 'YT_SHORT', 'YT_LONG_FORM', 'X_POST', 'X_VIDEO', 'LIVE_STREAM', 'OTHER');

-- CreateEnum
CREATE TYPE "InfluencerDeliverableStatus" AS ENUM ('BRIEFED', 'CONCEPT_APPROVED', 'DRAFT_SUBMITTED', 'IN_REVIEW', 'REVISION_REQUESTED', 'REVISED', 'COMPLIANCE_REVIEW', 'CONTENT_APPROVED', 'CAPTION_APPROVED', 'SCHEDULED', 'POSTED', 'METRICS_DUE', 'METRICS_RECEIVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "CallSheetStatus" AS ENUM ('draft', 'sent', 'confirmed');

-- CreateEnum
CREATE TYPE "CallSheetRecipientDeliveryStatus" AS ENUM ('pending', 'sent', 'delivered', 'bounced', 'complained', 'failed');

-- CreateEnum
CREATE TYPE "CallSheetRecipientConfirmStatus" AS ENUM ('pending', 'confirmed', 'declined');

-- CreateEnum
CREATE TYPE "CrewBookingStatus" AS ENUM ('suggested', 'held', 'booked', 'cancelled', 'paid');

-- CreateEnum
CREATE TYPE "SeasonUnitKind" AS ENUM ('episode', 'plus', 'boost', 'influencer');

-- CreateEnum
CREATE TYPE "ScheduleDayHoldStatus" AS ENUM ('pencil', 'first_hold', 'second_hold', 'confirmed', 'released');

-- CreateEnum
CREATE TYPE "TreatmentStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'REVISION_REQUESTED', 'APPROVED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "TreatmentSlideLayout" AS ENUM ('COVER', 'STATS_COLUMN', 'NUMBERED_LIST', 'TEST_ITEMS', 'THREE_COLUMN', 'SCHEDULE_GRID', 'LOCATION_THREE_COL', 'CLOSING');

-- CreateEnum
CREATE TYPE "ScriptStatus" AS ENUM ('RAW_INTAKE', 'INTERNAL_DRAFT', 'CLIENT_REVIEW', 'LOCKED', 'PRODUCTION_SCRIPT', 'ON_SET_REVISION', 'POST_REVISION', 'FINAL_ARCHIVE');

-- CreateEnum
CREATE TYPE "ReferenceCategory" AS ENUM ('REFERENCE', 'MOOD', 'SCRIPT', 'BRIEF', 'STORYBOARD', 'OTHER');

-- CreateEnum
CREATE TYPE "RiskSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "RiskStatus" AS ENUM ('IDENTIFIED', 'MITIGATED', 'ACCEPTED');

-- CreateEnum
CREATE TYPE "SafetyFileCategory" AS ENUM ('INSURANCE', 'PERMIT', 'NOTIFICATION', 'CERTIFICATION', 'OTHER');

-- CreateEnum
CREATE TYPE "BackupStatus" AS ENUM ('PRIMARY', 'MIRRORED', 'SHIPPED', 'RECEIVED');

-- CreateEnum
CREATE TYPE "DeliverableStatus" AS ENUM ('NOT_STARTED', 'IN_PRODUCTION', 'IN_EDIT', 'IN_REVIEW', 'REVISION', 'APPROVED', 'DELIVERED');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REVISION_REQUESTED');

-- CreateEnum
CREATE TYPE "BoardElementType" AS ENUM ('note', 'board', 'image', 'column', 'link', 'comment', 'file', 'line');

-- CreateEnum
CREATE TYPE "DPRStatus" AS ENUM ('draft', 'in_progress', 'wrapped');

-- CreateEnum
CREATE TYPE "SetIssueSeverity" AS ENUM ('info', 'warning', 'safety_critical');

-- CreateEnum
CREATE TYPE "HotCostCategory" AS ENUM ('overtime', 'meal_penalty', 'extra_day_player', 'extra_gear', 'weather_related', 'safety_related', 'creative_add', 'other');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ProjectStatus" ADD VALUE 'pre_production';
ALTER TYPE "ProjectStatus" ADD VALUE 'production';
ALTER TYPE "ProjectStatus" ADD VALUE 'post_production';
ALTER TYPE "ProjectStatus" ADD VALUE 'wrap';
ALTER TYPE "ProjectStatus" ADD VALUE 'closed';
ALTER TYPE "ProjectStatus" ADD VALUE 'archived';

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "budgetHighCents" INTEGER,
ADD COLUMN     "budgetLowCents" INTEGER,
ADD COLUMN     "clientLogoUrl" TEXT,
ADD COLUMN     "clientName" TEXT,
ADD COLUMN     "closedAt" TIMESTAMPTZ(6),
ADD COLUMN     "color" TEXT,
ADD COLUMN     "director" TEXT,
ADD COLUMN     "directorPersonId" TEXT,
ADD COLUMN     "poNumber" TEXT,
ADD COLUMN     "producer" TEXT,
ADD COLUMN     "qbClassId" TEXT,
ADD COLUMN     "seasonId" TEXT,
ADD COLUMN     "seasonUnitKind" "SeasonUnitKind",
ADD COLUMN     "seasonUnitLabel" TEXT,
ADD COLUMN     "shareExpiresAt" TIMESTAMP(3),
ADD COLUMN     "shareToken" TEXT;

-- Formalize Project.phase (TEXT since module 2, donor-token values) as the
-- donor ProjectPhase enum WITHOUT dropping data. `prisma migrate diff`
-- emitted a lossy DROP COLUMN / ADD COLUMN pair here; replaced by a
-- value-preserving cast (module-2 code only ever wrote donor enum tokens).
ALTER TABLE "Project"
  ALTER COLUMN "phase" SET DATA TYPE "ProjectPhase" USING ("phase"::"ProjectPhase");

-- CreateTable
CREATE TABLE "Season" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "showName" TEXT NOT NULL,
    "seasonNumber" INTEGER NOT NULL DEFAULT 1,
    "clientName" TEXT,
    "agencyName" TEXT,
    "contactId" TEXT,
    "clientFacingBudgetCents" INTEGER,
    "agencyFeeBps" INTEGER,
    "internalBudgetCents" INTEGER,
    "contingencyBps" INTEGER,
    "hostContactId" TEXT,
    "hostFeeCents" INTEGER,
    "hostFeePerEpisodeCents" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'active',
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Season_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectMember" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "addedById" TEXT,

    CONSTRAINT "ProjectMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectCrew" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "crewMemberId" TEXT,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "dayRateCents" INTEGER,
    "kitFeeCents" INTEGER,
    "notes" TEXT,
    "bookingStatus" "CrewBookingStatus",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectCrew_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectCast" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "castMemberId" TEXT NOT NULL,
    "bookingStatus" "BookingStatus" NOT NULL DEFAULT 'SCOUTED',
    "bookingSource" "BookingSource" NOT NULL DEFAULT 'DIRECT',
    "characterName" TEXT,
    "roleType" "RoleType" NOT NULL DEFAULT 'PRINCIPAL',
    "notes" TEXT,
    "paymentStructure" "PaymentStructure" NOT NULL DEFAULT 'FLAT_FEE',
    "totalFeeCents" INTEGER,
    "dayRateCents" INTEGER,
    "paymentNotes" TEXT,
    "w9Status" "W9Status" NOT NULL DEFAULT 'NOT_REQUESTED',
    "contentBriefUrl" TEXT,
    "brandGuidelines" TEXT,
    "visualGuidelines" TEXT,
    "talkingPoints" TEXT,
    "prohibitedClaims" TEXT,
    "requiredHashtags" TEXT,
    "requiredTags" TEXT,
    "hasDeliverables" BOOLEAN NOT NULL DEFAULT false,
    "contentApprovalRequired" BOOLEAN NOT NULL DEFAULT false,
    "maxRevisionRounds" INTEGER NOT NULL DEFAULT 2,
    "draftReviewSLA" TEXT,
    "usageTerritory" TEXT,
    "usageDuration" TEXT,
    "usageDurationStart" "UsageDurationStart",
    "organicSocialAllowed" BOOLEAN NOT NULL DEFAULT false,
    "paidSocialAllowed" BOOLEAN NOT NULL DEFAULT false,
    "whitelistingPermitted" BOOLEAN NOT NULL DEFAULT false,
    "darkPostingPermitted" BOOLEAN NOT NULL DEFAULT false,
    "brandWebsiteAllowed" BOOLEAN NOT NULL DEFAULT false,
    "emailMarketingAllowed" BOOLEAN NOT NULL DEFAULT false,
    "oohAllowed" BOOLEAN NOT NULL DEFAULT false,
    "broadcastAllowed" BOOLEAN NOT NULL DEFAULT false,
    "modificationRights" TEXT,
    "contentOwnership" "ContentOwnership" NOT NULL DEFAULT 'CREATOR_OWNS_BRAND_LICENSE',
    "exclusivityType" "ExclusivityType" NOT NULL DEFAULT 'NONE',
    "exclusivityCategory" TEXT,
    "exclusivityWindow" TEXT,
    "exclusivityPlatformScope" TEXT,
    "ftcDisclosureRequired" BOOLEAN NOT NULL DEFAULT true,
    "releaseFormStatus" "ReleaseFormStatus" NOT NULL DEFAULT 'NOT_SENT',
    "ndaRequired" BOOLEAN NOT NULL DEFAULT false,
    "ndaSigned" BOOLEAN NOT NULL DEFAULT false,
    "moralityClause" BOOLEAN NOT NULL DEFAULT false,
    "killFeeStructure" TEXT,
    "travelRequired" BOOLEAN NOT NULL DEFAULT false,
    "lodgingDetails" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "standingRateCardIdAtLock" TEXT,
    "standingDayRateCentsAtLock" INTEGER,
    "rateVarianceRationale" TEXT,

    CONSTRAINT "ProjectCast_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InfluencerDeliverable" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectCastId" TEXT NOT NULL,
    "platform" "SocialPlatform" NOT NULL,
    "format" "DeliverableFormat" NOT NULL,
    "description" TEXT,
    "durationSpec" TEXT,
    "aspectRatio" TEXT,
    "talkingPoints" TEXT,
    "prohibitedClaims" TEXT,
    "requiredHashtags" TEXT,
    "requiredTags" TEXT,
    "requiredDisclosure" TEXT,
    "ctaText" TEXT,
    "promoCode" TEXT,
    "utmLink" TEXT,
    "draftDueDate" TIMESTAMP(3),
    "goLiveDate" TIMESTAMP(3),
    "embargoDate" TIMESTAMP(3),
    "status" "InfluencerDeliverableStatus" NOT NULL DEFAULT 'BRIEFED',
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "revisionCount" INTEGER NOT NULL DEFAULT 0,
    "revisionNotes" TEXT,
    "draftUrl" TEXT,
    "captionDraft" TEXT,
    "captionApproved" BOOLEAN NOT NULL DEFAULT false,
    "captionApprovedBy" TEXT,
    "captionApprovedAt" TIMESTAMP(3),
    "contentApprovedBy" TEXT,
    "contentApprovedAt" TIMESTAMP(3),
    "postUrl" TEXT,
    "postedAt" TIMESTAMP(3),
    "complianceScreenshotUrl" TEXT,
    "metricsDueDate" TIMESTAMP(3),
    "metricsScreenshotUrl" TEXT,
    "reach" INTEGER,
    "impressions" INTEGER,
    "likes" INTEGER,
    "comments" INTEGER,
    "shares" INTEGER,
    "saves" INTEGER,
    "videoViews" INTEGER,
    "videoCompletionRate" DOUBLE PRECISION,
    "linkClicks" INTEGER,
    "promoCodeUses" INTEGER,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InfluencerDeliverable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallSheet" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "shootDate" TIMESTAMP(3) NOT NULL,
    "callTime" TEXT NOT NULL,
    "wrapTime" TEXT,
    "locationName" TEXT,
    "locationAddress" TEXT,
    "parkingNotes" TEXT,
    "weatherSummary" TEXT,
    "weatherTemp" TEXT,
    "sunrise" TEXT,
    "sunset" TEXT,
    "generalNotes" TEXT,
    "specialInstructions" TEXT,
    "scheduleDayId" TEXT,
    "lunchTime" TEXT,
    "hospitalName" TEXT,
    "hospitalAddress" TEXT,
    "hospitalPhone" TEXT,
    "hospitalDistance" TEXT,
    "status" "CallSheetStatus" NOT NULL DEFAULT 'draft',
    "equipmentCamera" TEXT,
    "equipmentLighting" TEXT,
    "equipmentGrip" TEXT,
    "equipmentSpecialty" TEXT,
    "equipmentArriving" TEXT,
    "equipmentReturning" TEXT,
    "equipmentNotes" TEXT,
    "weatherMorningSummary" TEXT,
    "weatherMorningTemp" TEXT,
    "weatherEveningSummary" TEXT,
    "weatherEveningTemp" TEXT,
    "weatherFetchedAt" TIMESTAMP(3),
    "lastSentAt" TIMESTAMP(3),
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "shareToken" TEXT,
    "shareExpiresAt" TIMESTAMP(3),

    CONSTRAINT "CallSheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallSheetKeyContact" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "callSheetId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "role" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallSheetKeyContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallSheetCastCall" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "callSheetId" TEXT NOT NULL,
    "castMemberId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "characterName" TEXT,
    "actorName" TEXT,
    "pickupTime" TEXT,
    "hmuCall" TEXT,
    "onSetCall" TEXT,
    "scenes" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallSheetCastCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallSheetEmergencyContact" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "callSheetId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "label" TEXT NOT NULL,
    "info" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallSheetEmergencyContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallSheetMeal" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "callSheetId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "meal" TEXT NOT NULL,
    "time" TEXT,
    "vendor" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallSheetMeal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallSheetVehicle" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "callSheetId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "vehicle" TEXT NOT NULL,
    "assignment" TEXT,
    "driver" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallSheetVehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallSheetNote" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "callSheetId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "body" TEXT NOT NULL,
    "checked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallSheetNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallSheetRecipient" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "callSheetId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailLower" TEXT NOT NULL,
    "personalCall" TEXT,
    "sourceLabel" TEXT NOT NULL,
    "phone" TEXT,
    "crewMemberId" TEXT,
    "castMemberId" TEXT,
    "token" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "emailStatus" "CallSheetRecipientDeliveryStatus" NOT NULL DEFAULT 'pending',
    "emailProviderId" TEXT,
    "emailSentAt" TIMESTAMP(3),
    "emailDeliveredAt" TIMESTAMP(3),
    "emailError" TEXT,
    "emailAttempts" INTEGER NOT NULL DEFAULT 0,
    "firstViewedAt" TIMESTAMP(3),
    "lastViewedAt" TIMESTAMP(3),
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "confirmStatus" "CallSheetRecipientConfirmStatus" NOT NULL DEFAULT 'pending',
    "confirmedAt" TIMESTAMP(3),
    "confirmNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallSheetRecipient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TalentCallSheet" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "scheduleDayId" TEXT,
    "shootDate" TIMESTAMP(3) NOT NULL,
    "generalCallTime" TEXT NOT NULL,
    "wrapTime" TEXT,
    "locationName" TEXT,
    "locationAddress" TEXT,
    "talentEntrance" TEXT,
    "parkingNotes" TEXT,
    "holdingLocation" TEXT,
    "mealInfo" TEXT,
    "wardrobeNotes" TEXT,
    "generalNotes" TEXT,
    "specialInstructions" TEXT,
    "weatherSummary" TEXT,
    "weatherTemp" TEXT,
    "sunrise" TEXT,
    "sunset" TEXT,
    "hospitalName" TEXT,
    "hospitalAddress" TEXT,
    "hospitalPhone" TEXT,
    "hospitalDistance" TEXT,
    "wifiNetwork" TEXT,
    "wifiPassword" TEXT,
    "fileTransferMethod" TEXT,
    "fileTransferLink" TEXT,
    "brandRepName" TEXT,
    "brandRepPhone" TEXT,
    "socialCoordinatorName" TEXT,
    "socialCoordinatorPhone" TEXT,
    "complianceContactName" TEXT,
    "complianceContactPhone" TEXT,
    "embargoNotes" TEXT,
    "approvedHashtags" TEXT,
    "postingProtocol" TEXT,
    "productStagingLead" TEXT,
    "status" "CallSheetStatus" NOT NULL DEFAULT 'draft',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "shareToken" TEXT,
    "shareExpiresAt" TIMESTAMP(3),

    CONSTRAINT "TalentCallSheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TalentCall" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "talentCallSheetId" TEXT NOT NULL,
    "castMemberId" TEXT,
    "name" TEXT NOT NULL,
    "characterName" TEXT,
    "roleType" "RoleType",
    "callTime" TEXT NOT NULL,
    "hmuTime" TEXT,
    "wardrobeTime" TEXT,
    "onSetTime" TEXT,
    "scenes" TEXT,
    "notes" TEXT,
    "onSetLiaison" TEXT,
    "onSetLiaisonPhone" TEXT,
    "talentCrewNotes" TEXT,
    "contentCaptureStart" TEXT,
    "contentCaptureEnd" TEXT,
    "contentCaptureLocation" TEXT,
    "contentCaptureCrewSupport" TEXT,
    "contentCaptureNotes" TEXT,
    "realTimePostingAllowed" BOOLEAN NOT NULL DEFAULT false,
    "draftSubmissionDeadline" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TalentCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TalentCallSheetRecipient" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "talentCallSheetId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailLower" TEXT NOT NULL,
    "personalCall" TEXT,
    "sourceLabel" TEXT NOT NULL,
    "phone" TEXT,
    "castMemberId" TEXT,
    "token" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "emailStatus" "CallSheetRecipientDeliveryStatus" NOT NULL DEFAULT 'pending',
    "emailProviderId" TEXT,
    "emailSentAt" TIMESTAMP(3),
    "emailDeliveredAt" TIMESTAMP(3),
    "emailError" TEXT,
    "emailAttempts" INTEGER NOT NULL DEFAULT 0,
    "firstViewedAt" TIMESTAMP(3),
    "lastViewedAt" TIMESTAMP(3),
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "confirmStatus" "CallSheetRecipientConfirmStatus" NOT NULL DEFAULT 'pending',
    "confirmedAt" TIMESTAMP(3),
    "confirmNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TalentCallSheetRecipient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrewCall" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "callSheetId" TEXT NOT NULL,
    "crewMemberId" TEXT,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "callTime" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrewCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShotList" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "scheduleDayId" TEXT,
    "title" TEXT NOT NULL,
    "sceneNumber" TEXT,
    "description" TEXT,
    "workflowStatus" "ShotListWorkflowStatus" NOT NULL DEFAULT 'PLANNING',
    "workflowUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "shareToken" TEXT,
    "shareExpiresAt" TIMESTAMP(3),

    CONSTRAINT "ShotList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shot" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "shotListId" TEXT NOT NULL,
    "shotNumber" TEXT NOT NULL,
    "size" TEXT,
    "movement" TEXT,
    "angle" TEXT,
    "lens" TEXT,
    "frameRate" TEXT,
    "equipment" TEXT,
    "lighting" TEXT,
    "description" TEXT NOT NULL,
    "imageUrl" TEXT,
    "notes" TEXT,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "ingestStatus" "ShotIngestStatus" NOT NULL DEFAULT 'NOT_RECEIVED',
    "sourceLabel" TEXT,
    "fileCount" INTEGER,
    "missingMedia" BOOLEAN NOT NULL DEFAULT false,
    "ingestNotes" TEXT,
    "ingestedAt" TIMESTAMP(3),
    "taggedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "estimatedDuration" INTEGER,
    "blockingNotes" TEXT,
    "cameraPlacement" TEXT,
    "lightingPlotNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleDay" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "startTime" TEXT NOT NULL,
    "wrapTime" TEXT,
    "locationName" TEXT,
    "locationAddress" TEXT,
    "notes" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "holdStatus" "ScheduleDayHoldStatus" NOT NULL DEFAULT 'pencil',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "label" TEXT,
    "calendarEventId" TEXT,

    CONSTRAINT "ScheduleDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleCrewAssignment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "scheduleDayId" TEXT NOT NULL,
    "crewMemberId" TEXT,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "callTime" TEXT,
    "rateCents" INTEGER,
    "notes" TEXT,

    CONSTRAINT "ScheduleCrewAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleEquipmentAssignment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "scheduleDayId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "category" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "dailyRateCents" INTEGER,
    "notes" TEXT,

    CONSTRAINT "ScheduleEquipmentAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShootDaySchedule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "scheduleDayId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "ShootDayScheduleStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "callSheetId" TEXT,
    "talentCallSheetId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "shareToken" TEXT,
    "shareExpiresAt" TIMESTAMP(3),

    CONSTRAINT "ShootDaySchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleBlock" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "shootDayScheduleId" TEXT NOT NULL,
    "blockType" "ScheduleBlockType" NOT NULL,
    "track" "ScheduleBlockTrack" NOT NULL DEFAULT 'PRODUCTION',
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "shotId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduleBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShotCastAssignment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "shotId" TEXT NOT NULL,
    "projectCastId" TEXT NOT NULL,
    "notes" TEXT,

    CONSTRAINT "ShotCastAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShotCreativeRef" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "shotId" TEXT NOT NULL,
    "referenceItemId" TEXT,
    "treatmentFileId" TEXT,
    "notes" TEXT,

    CONSTRAINT "ShotCreativeRef_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Treatment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "status" "TreatmentStatus" NOT NULL DEFAULT 'DRAFT',
    "content" TEXT,
    "revisionNotes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "clientName" TEXT,
    "partnershipCredit" TEXT,
    "directorName" TEXT,
    "directorRole" TEXT,
    "tagline" TEXT,
    "viewToken" TEXT,
    "viewTokenExpiresAt" TIMESTAMP(3),
    "supersededByTreatmentId" TEXT,

    CONSTRAINT "Treatment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreatmentFile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "treatmentId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "fileType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreatmentFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreatmentSlide" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "treatmentId" TEXT NOT NULL,
    "slotKey" TEXT NOT NULL,
    "layoutType" "TreatmentSlideLayout" NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "kicker" TEXT,
    "heading" TEXT,
    "body" TEXT,
    "content" JSONB NOT NULL DEFAULT '{}',
    "backgroundImageUrl" TEXT,
    "backgroundCropPosition" TEXT,
    "overlayDirection" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TreatmentSlide_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Script" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "briefId" TEXT,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "status" "ScriptStatus" NOT NULL DEFAULT 'INTERNAL_DRAFT',
    "content" TEXT,
    "revisionNotes" TEXT,
    "pageCount" INTEGER,
    "runtimeSeconds" INTEGER,
    "speakingRoleCount" INTEGER,
    "locationCount" INTEGER,
    "voNeeded" BOOLEAN NOT NULL DEFAULT false,
    "voSections" JSONB,
    "source" TEXT,
    "externalDocUrl" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Script_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScriptFile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "scriptId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "fileType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScriptFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferenceItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" "ReferenceCategory" NOT NULL,
    "description" TEXT,
    "sourceAttribution" TEXT,
    "fileUrl" TEXT,
    "externalUrl" TEXT,
    "fileType" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReferenceItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Board" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "parentId" TEXT,
    "title" TEXT NOT NULL DEFAULT 'Untitled Board',
    "color" TEXT NOT NULL DEFAULT '#4488ff',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Board_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoardElement" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "type" "BoardElementType" NOT NULL,
    "x" DOUBLE PRECISION,
    "y" DOUBLE PRECISION,
    "width" DOUBLE PRECISION,
    "height" DOUBLE PRECISION,
    "zIndex" INTEGER NOT NULL DEFAULT 0,
    "title" TEXT,
    "content" TEXT,
    "color" TEXT,
    "url" TEXT,
    "fileUrl" TEXT,
    "fileName" TEXT,
    "fileSize" INTEGER,
    "fileType" TEXT,
    "linkedBoardId" TEXT,
    "parentColumnId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "lineFromId" TEXT,
    "lineToId" TEXT,
    "lineStyle" TEXT DEFAULT 'solid',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BoardElement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyPlan" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "hospitalName" TEXT,
    "hospitalAddress" TEXT,
    "hospitalPhone" TEXT,
    "hospitalDistance" TEXT,
    "evacuationPlan" TEXT,
    "emergencyContacts" JSONB,
    "insuranceNotes" TEXT,
    "briefingDocument" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyRisk" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "safetyPlanId" TEXT NOT NULL,
    "sequence" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "severity" "RiskSeverity" NOT NULL,
    "mitigation" TEXT NOT NULL,
    "status" "RiskStatus" NOT NULL DEFAULT 'IDENTIFIED',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyRisk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyEquipment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "safetyPlanId" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "sourced" BOOLEAN NOT NULL DEFAULT false,
    "assignedTo" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyEquipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyCertification" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "safetyPlanId" TEXT NOT NULL,
    "crewMemberId" TEXT,
    "personName" TEXT NOT NULL,
    "certType" TEXT NOT NULL,
    "certNumber" TEXT,
    "expirationDate" TIMESTAMP(3),
    "fileUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SafetyCertification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyFile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "safetyPlanId" TEXT NOT NULL,
    "category" "SafetyFileCategory" NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "fileType" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskBoard" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT,
    "columns" JSONB NOT NULL DEFAULT '["To Do", "In Progress", "Review", "Done"]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaskBoard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Task" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'To Do',
    "position" INTEGER NOT NULL DEFAULT 0,
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "department" TEXT,
    "category" TEXT,
    "assigneeId" TEXT,
    "dueDate" TIMESTAMP(3),
    "notes" TEXT,
    "isCritical" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskChecklistItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Default',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaskTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskTemplateItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "department" TEXT,
    "category" TEXT,
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "position" INTEGER NOT NULL DEFAULT 0,
    "checklistItems" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskTemplateItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarFeed" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "color" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastSyncedAt" TIMESTAMP(3),
    "lastSyncError" TEXT,
    "eventCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarFeed_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarFeedEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "feedId" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3),
    "allDay" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarFeedEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3),
    "allDay" BOOLEAN NOT NULL DEFAULT false,
    "color" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaDrive" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "capacity" TEXT NOT NULL,
    "cameraSource" TEXT NOT NULL,
    "shootDay" TEXT,
    "scheduleDayId" TEXT,
    "backupStatus" "BackupStatus" NOT NULL DEFAULT 'PRIMARY',
    "shippingTracker" TEXT,
    "recipient" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaDrive_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Deliverable" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "format" TEXT,
    "duration" TEXT,
    "platform" TEXT,
    "status" "DeliverableStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "currentReviewRound" INTEGER NOT NULL DEFAULT 0,
    "deliverySpecs" JSONB,
    "dueDate" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "notes" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "blobUrl" TEXT,
    "externalUrl" TEXT,
    "thumbnailUrl" TEXT,
    "clientVisible" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Deliverable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliverableReview" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "deliverableId" TEXT NOT NULL,
    "roundNumber" INTEGER NOT NULL,
    "reviewerName" TEXT NOT NULL,
    "status" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "createdBy" TEXT NOT NULL DEFAULT 'system',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliverableReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectFile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "category" "ProjectFileCategory" NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "fileType" TEXT NOT NULL,
    "blobUrl" TEXT NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "uploadedByName" TEXT NOT NULL,
    "notes" TEXT,
    "castMemberId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TravelBooking" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "crewMemberId" TEXT,
    "castMemberId" TEXT,
    "contactId" TEXT,
    "scheduleDayId" TEXT,
    "travelerType" TEXT,
    "travelerName" TEXT,
    "mode" TEXT NOT NULL,
    "confirmationNumber" TEXT,
    "carrier" TEXT,
    "fromLocation" TEXT,
    "toLocation" TEXT,
    "departAt" TIMESTAMP(3),
    "arriveAt" TIMESTAMP(3),
    "costCents" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TravelBooking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyProductionReport" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "callSheetId" TEXT,
    "shootDate" TIMESTAMP(3) NOT NULL,
    "status" "DPRStatus" NOT NULL DEFAULT 'draft',
    "startedAt" TIMESTAMP(3),
    "wrappedAt" TIMESTAMP(3),
    "wrappedByUserId" TEXT,
    "pressurePoints" JSONB,
    "morningNotes" TEXT,
    "lunchCheckNotes" TEXT,
    "wrapNotes" TEXT,
    "setupsPlanned" INTEGER,
    "setupsCompleted" INTEGER,
    "pagesPlanned" DOUBLE PRECISION,
    "pagesCompleted" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyProductionReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DPRSetup" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "dprId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "plannedAt" TIMESTAMP(3),
    "actualStartAt" TIMESTAMP(3),
    "actualEndAt" TIMESTAMP(3),
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "shotIds" JSONB,
    "notes" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DPRSetup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MealEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "dprId" TEXT NOT NULL,
    "calledAt" TIMESTAMP(3) NOT NULL,
    "restartedAt" TIMESTAMP(3),
    "penaltyUnits" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MealEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyMove" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "dprId" TEXT NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "arrivedAt" TIMESTAMP(3),
    "restartedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyMove_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HotCostEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "dprId" TEXT,
    "projectId" TEXT NOT NULL,
    "category" "HotCostCategory" NOT NULL,
    "department" TEXT,
    "label" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotCostEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HotCostSnapshot" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "capturedByUserId" TEXT,
    "estimateTotalCents" INTEGER NOT NULL,
    "committedTotalCents" INTEGER NOT NULL,
    "actualTotalCents" INTEGER NOT NULL,
    "forecastTotalCents" INTEGER NOT NULL,
    "varianceTotalCents" INTEGER NOT NULL,
    "byDepartment" JSONB NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HotCostSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SetIssue" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "dprId" TEXT,
    "projectId" TEXT NOT NULL,
    "severity" "SetIssueSeverity" NOT NULL DEFAULT 'info',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SetIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeatherEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "dprId" TEXT,
    "projectId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "condition" TEXT NOT NULL,
    "impact" TEXT,
    "callChanged" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeatherEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssistantRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "decisionMode" TEXT NOT NULL,
    "userPrompt" TEXT,
    "inputPacket" JSONB NOT NULL,
    "output" JSONB NOT NULL,
    "validationErrors" JSONB,
    "producerAction" TEXT,
    "producerActionAt" TIMESTAMP(3),
    "retrievalStats" JSONB,
    "tokensIn" INTEGER,
    "tokensOut" INTEGER,
    "latencyMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssistantMessage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "toolCalls" JSONB,
    "toolResults" JSONB,
    "tokensIn" INTEGER,
    "tokensOut" INTEGER,
    "latencyMs" INTEGER,
    "model" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectAuditRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "generatedBy" TEXT NOT NULL DEFAULT 'system',
    "status" TEXT NOT NULL DEFAULT 'open',
    "summary" TEXT NOT NULL,
    "readinessScore" INTEGER NOT NULL,
    "riskLevel" TEXT NOT NULL,
    "sourceRecords" JSONB NOT NULL DEFAULT '[]',
    "counts" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectAuditRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectReadinessSnapshot" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "auditRunId" TEXT,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "generatedBy" TEXT NOT NULL DEFAULT 'system',
    "status" TEXT NOT NULL DEFAULT 'open',
    "overallScore" INTEGER NOT NULL,
    "riskLevel" TEXT NOT NULL,
    "categories" JSONB NOT NULL,
    "sourceRecords" JSONB NOT NULL DEFAULT '[]',
    "lastEvaluatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectReadinessSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectRisk" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "auditRunId" TEXT,
    "findingKey" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "generatedBy" TEXT NOT NULL DEFAULT 'system',
    "status" TEXT NOT NULL DEFAULT 'open',
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "probability" TEXT NOT NULL,
    "impact" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '[]',
    "recommendedAction" TEXT NOT NULL,
    "ownerId" TEXT,
    "ownerLabel" TEXT,
    "dueDate" TIMESTAMP(3),
    "sourceType" TEXT,
    "sourceId" TEXT,

    CONSTRAINT "ProjectRisk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectBlocker" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "auditRunId" TEXT,
    "findingKey" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "generatedBy" TEXT NOT NULL DEFAULT 'system',
    "status" TEXT NOT NULL DEFAULT 'open',
    "title" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "ownerId" TEXT,
    "ownerLabel" TEXT,
    "dueDate" TIMESTAMP(3),
    "sourceRecord" JSONB,
    "affectedPhase" "ProjectPhase" NOT NULL,
    "requiredBefore" "ProjectPhase" NOT NULL,

    CONSTRAINT "ProjectBlocker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectDecision" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "auditRunId" TEXT,
    "findingKey" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "generatedBy" TEXT NOT NULL DEFAULT 'system',
    "status" TEXT NOT NULL DEFAULT 'open',
    "title" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "options" JSONB NOT NULL DEFAULT '[]',
    "recommendedOption" TEXT NOT NULL,
    "financialImpact" TEXT NOT NULL,
    "scheduleImpact" TEXT NOT NULL,
    "safetyImpact" TEXT NOT NULL,
    "requiredByDate" TIMESTAMP(3),
    "ownerId" TEXT,
    "ownerLabel" TEXT,
    "sourceRecords" JSONB NOT NULL DEFAULT '[]',
    "auditTrail" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "ProjectDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectDependencyChain" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "auditRunId" TEXT,
    "findingKey" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "generatedBy" TEXT NOT NULL DEFAULT 'system',
    "status" TEXT NOT NULL DEFAULT 'open',
    "name" TEXT NOT NULL,
    "scenario" TEXT NOT NULL,
    "chainStatus" TEXT NOT NULL,
    "items" JSONB NOT NULL DEFAULT '[]',
    "sourceRecords" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "ProjectDependencyChain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectAccuracyIssue" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "auditRunId" TEXT,
    "findingKey" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "generatedBy" TEXT NOT NULL DEFAULT 'system',
    "status" TEXT NOT NULL DEFAULT 'open',
    "title" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '[]',
    "recommendedFix" TEXT NOT NULL,
    "canAutoFix" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ProjectAccuracyIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectAutomationDraft" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "auditRunId" TEXT,
    "findingKey" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "generatedBy" TEXT NOT NULL DEFAULT 'system',
    "status" TEXT NOT NULL DEFAULT 'draft_opportunity',
    "title" TEXT NOT NULL,
    "draftType" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "authorityLevel" INTEGER NOT NULL DEFAULT 3,
    "sourceRecords" JSONB NOT NULL DEFAULT '[]',
    "draftSubject" TEXT,
    "draftBody" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedBy" TEXT,

    CONSTRAINT "ProjectAutomationDraft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectPhaseGateOverride" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fromPhase" "ProjectPhase" NOT NULL,
    "toPhase" "ProjectPhase" NOT NULL,
    "reason" TEXT NOT NULL,
    "userId" TEXT,
    "userLabel" TEXT,
    "acknowledgedRisks" JSONB NOT NULL DEFAULT '[]',
    "gateResult" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectPhaseGateOverride_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Season_status_idx" ON "Season"("status");

-- CreateIndex
CREATE INDEX "Season_tenantId_idx" ON "Season"("tenantId");

-- CreateIndex
CREATE INDEX "Season_contactId_idx" ON "Season"("contactId");

-- CreateIndex
CREATE INDEX "Season_hostContactId_idx" ON "Season"("hostContactId");

-- CreateIndex
CREATE UNIQUE INDEX "Season_tenantId_showName_seasonNumber_key" ON "Season"("tenantId", "showName", "seasonNumber");

-- CreateIndex
CREATE INDEX "ProjectMember_userId_idx" ON "ProjectMember"("userId");

-- CreateIndex
CREATE INDEX "ProjectMember_tenantId_idx" ON "ProjectMember"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectMember_addedById_idx" ON "ProjectMember"("addedById");

-- CreateIndex
CREATE INDEX "ProjectMember_projectId_idx" ON "ProjectMember"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectMember_tenantId_projectId_userId_key" ON "ProjectMember"("tenantId", "projectId", "userId");

-- CreateIndex
CREATE INDEX "ProjectCrew_crewMemberId_idx" ON "ProjectCrew"("crewMemberId");

-- CreateIndex
CREATE INDEX "ProjectCrew_projectId_idx" ON "ProjectCrew"("projectId");

-- CreateIndex
CREATE INDEX "ProjectCrew_tenantId_idx" ON "ProjectCrew"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectCast_projectId_idx" ON "ProjectCast"("projectId");

-- CreateIndex
CREATE INDEX "ProjectCast_castMemberId_idx" ON "ProjectCast"("castMemberId");

-- CreateIndex
CREATE INDEX "ProjectCast_bookingStatus_idx" ON "ProjectCast"("bookingStatus");

-- CreateIndex
CREATE INDEX "ProjectCast_standingRateCardIdAtLock_idx" ON "ProjectCast"("standingRateCardIdAtLock");

-- CreateIndex
CREATE INDEX "ProjectCast_tenantId_idx" ON "ProjectCast"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectCast_tenantId_projectId_castMemberId_key" ON "ProjectCast"("tenantId", "projectId", "castMemberId");

-- CreateIndex
CREATE INDEX "InfluencerDeliverable_projectCastId_idx" ON "InfluencerDeliverable"("projectCastId");

-- CreateIndex
CREATE INDEX "InfluencerDeliverable_status_idx" ON "InfluencerDeliverable"("status");

-- CreateIndex
CREATE INDEX "InfluencerDeliverable_draftDueDate_idx" ON "InfluencerDeliverable"("draftDueDate");

-- CreateIndex
CREATE INDEX "InfluencerDeliverable_goLiveDate_idx" ON "InfluencerDeliverable"("goLiveDate");

-- CreateIndex
CREATE INDEX "InfluencerDeliverable_tenantId_idx" ON "InfluencerDeliverable"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "CallSheet_scheduleDayId_key" ON "CallSheet"("scheduleDayId");

-- CreateIndex
CREATE UNIQUE INDEX "CallSheet_shareToken_key" ON "CallSheet"("shareToken");

-- CreateIndex
CREATE INDEX "CallSheet_projectId_idx" ON "CallSheet"("projectId");

-- CreateIndex
CREATE INDEX "CallSheet_shootDate_idx" ON "CallSheet"("shootDate");

-- CreateIndex
CREATE INDEX "CallSheet_tenantId_idx" ON "CallSheet"("tenantId");

-- CreateIndex
CREATE INDEX "CallSheetKeyContact_callSheetId_idx" ON "CallSheetKeyContact"("callSheetId");

-- CreateIndex
CREATE INDEX "CallSheetKeyContact_tenantId_idx" ON "CallSheetKeyContact"("tenantId");

-- CreateIndex
CREATE INDEX "CallSheetCastCall_callSheetId_idx" ON "CallSheetCastCall"("callSheetId");

-- CreateIndex
CREATE INDEX "CallSheetCastCall_castMemberId_idx" ON "CallSheetCastCall"("castMemberId");

-- CreateIndex
CREATE INDEX "CallSheetCastCall_tenantId_idx" ON "CallSheetCastCall"("tenantId");

-- CreateIndex
CREATE INDEX "CallSheetEmergencyContact_callSheetId_idx" ON "CallSheetEmergencyContact"("callSheetId");

-- CreateIndex
CREATE INDEX "CallSheetEmergencyContact_tenantId_idx" ON "CallSheetEmergencyContact"("tenantId");

-- CreateIndex
CREATE INDEX "CallSheetMeal_callSheetId_idx" ON "CallSheetMeal"("callSheetId");

-- CreateIndex
CREATE INDEX "CallSheetMeal_tenantId_idx" ON "CallSheetMeal"("tenantId");

-- CreateIndex
CREATE INDEX "CallSheetVehicle_callSheetId_idx" ON "CallSheetVehicle"("callSheetId");

-- CreateIndex
CREATE INDEX "CallSheetVehicle_tenantId_idx" ON "CallSheetVehicle"("tenantId");

-- CreateIndex
CREATE INDEX "CallSheetNote_callSheetId_idx" ON "CallSheetNote"("callSheetId");

-- CreateIndex
CREATE INDEX "CallSheetNote_tenantId_idx" ON "CallSheetNote"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "CallSheetRecipient_token_key" ON "CallSheetRecipient"("token");

-- CreateIndex
CREATE INDEX "CallSheetRecipient_callSheetId_idx" ON "CallSheetRecipient"("callSheetId");

-- CreateIndex
CREATE INDEX "CallSheetRecipient_tenantId_idx" ON "CallSheetRecipient"("tenantId");

-- CreateIndex
CREATE INDEX "CallSheetRecipient_emailProviderId_idx" ON "CallSheetRecipient"("emailProviderId");

-- CreateIndex
CREATE INDEX "CallSheetRecipient_crewMemberId_idx" ON "CallSheetRecipient"("crewMemberId");

-- CreateIndex
CREATE INDEX "CallSheetRecipient_castMemberId_idx" ON "CallSheetRecipient"("castMemberId");

-- CreateIndex
CREATE UNIQUE INDEX "CallSheetRecipient_tenantId_callSheetId_emailLower_key" ON "CallSheetRecipient"("tenantId", "callSheetId", "emailLower");

-- CreateIndex
CREATE UNIQUE INDEX "TalentCallSheet_scheduleDayId_key" ON "TalentCallSheet"("scheduleDayId");

-- CreateIndex
CREATE UNIQUE INDEX "TalentCallSheet_shareToken_key" ON "TalentCallSheet"("shareToken");

-- CreateIndex
CREATE INDEX "TalentCallSheet_projectId_idx" ON "TalentCallSheet"("projectId");

-- CreateIndex
CREATE INDEX "TalentCallSheet_shootDate_idx" ON "TalentCallSheet"("shootDate");

-- CreateIndex
CREATE INDEX "TalentCallSheet_tenantId_idx" ON "TalentCallSheet"("tenantId");

-- CreateIndex
CREATE INDEX "TalentCall_talentCallSheetId_idx" ON "TalentCall"("talentCallSheetId");

-- CreateIndex
CREATE INDEX "TalentCall_castMemberId_idx" ON "TalentCall"("castMemberId");

-- CreateIndex
CREATE INDEX "TalentCall_tenantId_idx" ON "TalentCall"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "TalentCallSheetRecipient_token_key" ON "TalentCallSheetRecipient"("token");

-- CreateIndex
CREATE INDEX "TalentCallSheetRecipient_talentCallSheetId_idx" ON "TalentCallSheetRecipient"("talentCallSheetId");

-- CreateIndex
CREATE INDEX "TalentCallSheetRecipient_tenantId_idx" ON "TalentCallSheetRecipient"("tenantId");

-- CreateIndex
CREATE INDEX "TalentCallSheetRecipient_emailProviderId_idx" ON "TalentCallSheetRecipient"("emailProviderId");

-- CreateIndex
CREATE INDEX "TalentCallSheetRecipient_castMemberId_idx" ON "TalentCallSheetRecipient"("castMemberId");

-- CreateIndex
CREATE UNIQUE INDEX "TalentCallSheetRecipient_tenantId_talentCallSheetId_emailLo_key" ON "TalentCallSheetRecipient"("tenantId", "talentCallSheetId", "emailLower");

-- CreateIndex
CREATE INDEX "CrewCall_callSheetId_idx" ON "CrewCall"("callSheetId");

-- CreateIndex
CREATE INDEX "CrewCall_crewMemberId_idx" ON "CrewCall"("crewMemberId");

-- CreateIndex
CREATE INDEX "CrewCall_tenantId_idx" ON "CrewCall"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ShotList_shareToken_key" ON "ShotList"("shareToken");

-- CreateIndex
CREATE INDEX "ShotList_tenantId_idx" ON "ShotList"("tenantId");

-- CreateIndex
CREATE INDEX "ShotList_projectId_idx" ON "ShotList"("projectId");

-- CreateIndex
CREATE INDEX "ShotList_scheduleDayId_idx" ON "ShotList"("scheduleDayId");

-- CreateIndex
CREATE INDEX "Shot_shotListId_idx" ON "Shot"("shotListId");

-- CreateIndex
CREATE INDEX "Shot_tenantId_idx" ON "Shot"("tenantId");

-- CreateIndex
CREATE INDEX "ScheduleDay_projectId_idx" ON "ScheduleDay"("projectId");

-- CreateIndex
CREATE INDEX "ScheduleDay_tenantId_idx" ON "ScheduleDay"("tenantId");

-- CreateIndex
CREATE INDEX "ScheduleDay_date_idx" ON "ScheduleDay"("date");

-- CreateIndex
CREATE INDEX "ScheduleCrewAssignment_crewMemberId_idx" ON "ScheduleCrewAssignment"("crewMemberId");

-- CreateIndex
CREATE INDEX "ScheduleCrewAssignment_scheduleDayId_idx" ON "ScheduleCrewAssignment"("scheduleDayId");

-- CreateIndex
CREATE INDEX "ScheduleCrewAssignment_tenantId_idx" ON "ScheduleCrewAssignment"("tenantId");

-- CreateIndex
CREATE INDEX "ScheduleEquipmentAssignment_scheduleDayId_idx" ON "ScheduleEquipmentAssignment"("scheduleDayId");

-- CreateIndex
CREATE INDEX "ScheduleEquipmentAssignment_tenantId_idx" ON "ScheduleEquipmentAssignment"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ShootDaySchedule_scheduleDayId_key" ON "ShootDaySchedule"("scheduleDayId");

-- CreateIndex
CREATE UNIQUE INDEX "ShootDaySchedule_callSheetId_key" ON "ShootDaySchedule"("callSheetId");

-- CreateIndex
CREATE UNIQUE INDEX "ShootDaySchedule_talentCallSheetId_key" ON "ShootDaySchedule"("talentCallSheetId");

-- CreateIndex
CREATE UNIQUE INDEX "ShootDaySchedule_shareToken_key" ON "ShootDaySchedule"("shareToken");

-- CreateIndex
CREATE INDEX "ShootDaySchedule_projectId_idx" ON "ShootDaySchedule"("projectId");

-- CreateIndex
CREATE INDEX "ShootDaySchedule_tenantId_idx" ON "ShootDaySchedule"("tenantId");

-- CreateIndex
CREATE INDEX "ScheduleBlock_shootDayScheduleId_idx" ON "ScheduleBlock"("shootDayScheduleId");

-- CreateIndex
CREATE INDEX "ScheduleBlock_sortOrder_idx" ON "ScheduleBlock"("sortOrder");

-- CreateIndex
CREATE INDEX "ScheduleBlock_shotId_idx" ON "ScheduleBlock"("shotId");

-- CreateIndex
CREATE INDEX "ScheduleBlock_tenantId_idx" ON "ScheduleBlock"("tenantId");

-- CreateIndex
CREATE INDEX "ShotCastAssignment_shotId_idx" ON "ShotCastAssignment"("shotId");

-- CreateIndex
CREATE INDEX "ShotCastAssignment_projectCastId_idx" ON "ShotCastAssignment"("projectCastId");

-- CreateIndex
CREATE INDEX "ShotCastAssignment_tenantId_idx" ON "ShotCastAssignment"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ShotCastAssignment_tenantId_shotId_projectCastId_key" ON "ShotCastAssignment"("tenantId", "shotId", "projectCastId");

-- CreateIndex
CREATE INDEX "ShotCreativeRef_shotId_idx" ON "ShotCreativeRef"("shotId");

-- CreateIndex
CREATE INDEX "ShotCreativeRef_referenceItemId_idx" ON "ShotCreativeRef"("referenceItemId");

-- CreateIndex
CREATE INDEX "ShotCreativeRef_treatmentFileId_idx" ON "ShotCreativeRef"("treatmentFileId");

-- CreateIndex
CREATE INDEX "ShotCreativeRef_tenantId_idx" ON "ShotCreativeRef"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "Treatment_viewToken_key" ON "Treatment"("viewToken");

-- CreateIndex
CREATE UNIQUE INDEX "Treatment_supersededByTreatmentId_key" ON "Treatment"("supersededByTreatmentId");

-- CreateIndex
CREATE INDEX "Treatment_projectId_idx" ON "Treatment"("projectId");

-- CreateIndex
CREATE INDEX "Treatment_tenantId_idx" ON "Treatment"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "Treatment_tenantId_projectId_version_key" ON "Treatment"("tenantId", "projectId", "version");

-- CreateIndex
CREATE INDEX "TreatmentFile_treatmentId_idx" ON "TreatmentFile"("treatmentId");

-- CreateIndex
CREATE INDEX "TreatmentFile_tenantId_idx" ON "TreatmentFile"("tenantId");

-- CreateIndex
CREATE INDEX "TreatmentSlide_treatmentId_sortOrder_idx" ON "TreatmentSlide"("treatmentId", "sortOrder");

-- CreateIndex
CREATE INDEX "TreatmentSlide_tenantId_idx" ON "TreatmentSlide"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "TreatmentSlide_tenantId_treatmentId_slotKey_key" ON "TreatmentSlide"("tenantId", "treatmentId", "slotKey");

-- CreateIndex
CREATE INDEX "Script_projectId_idx" ON "Script"("projectId");

-- CreateIndex
CREATE INDEX "Script_tenantId_idx" ON "Script"("tenantId");

-- CreateIndex
CREATE INDEX "Script_briefId_idx" ON "Script"("briefId");

-- CreateIndex
CREATE UNIQUE INDEX "Script_tenantId_projectId_version_key" ON "Script"("tenantId", "projectId", "version");

-- CreateIndex
CREATE INDEX "ScriptFile_scriptId_idx" ON "ScriptFile"("scriptId");

-- CreateIndex
CREATE INDEX "ScriptFile_tenantId_idx" ON "ScriptFile"("tenantId");

-- CreateIndex
CREATE INDEX "ReferenceItem_projectId_idx" ON "ReferenceItem"("projectId");

-- CreateIndex
CREATE INDEX "ReferenceItem_tenantId_idx" ON "ReferenceItem"("tenantId");

-- CreateIndex
CREATE INDEX "Board_projectId_idx" ON "Board"("projectId");

-- CreateIndex
CREATE INDEX "Board_parentId_idx" ON "Board"("parentId");

-- CreateIndex
CREATE INDEX "Board_tenantId_idx" ON "Board"("tenantId");

-- CreateIndex
CREATE INDEX "BoardElement_boardId_idx" ON "BoardElement"("boardId");

-- CreateIndex
CREATE INDEX "BoardElement_parentColumnId_idx" ON "BoardElement"("parentColumnId");

-- CreateIndex
CREATE INDEX "BoardElement_boardId_type_idx" ON "BoardElement"("boardId", "type");

-- CreateIndex
CREATE INDEX "BoardElement_lineFromId_idx" ON "BoardElement"("lineFromId");

-- CreateIndex
CREATE INDEX "BoardElement_lineToId_idx" ON "BoardElement"("lineToId");

-- CreateIndex
CREATE INDEX "BoardElement_tenantId_idx" ON "BoardElement"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "SafetyPlan_projectId_key" ON "SafetyPlan"("projectId");

-- CreateIndex
CREATE INDEX "SafetyPlan_tenantId_idx" ON "SafetyPlan"("tenantId");

-- CreateIndex
CREATE INDEX "SafetyRisk_safetyPlanId_idx" ON "SafetyRisk"("safetyPlanId");

-- CreateIndex
CREATE INDEX "SafetyRisk_tenantId_idx" ON "SafetyRisk"("tenantId");

-- CreateIndex
CREATE INDEX "SafetyEquipment_safetyPlanId_idx" ON "SafetyEquipment"("safetyPlanId");

-- CreateIndex
CREATE INDEX "SafetyEquipment_tenantId_idx" ON "SafetyEquipment"("tenantId");

-- CreateIndex
CREATE INDEX "SafetyCertification_safetyPlanId_idx" ON "SafetyCertification"("safetyPlanId");

-- CreateIndex
CREATE INDEX "SafetyCertification_crewMemberId_idx" ON "SafetyCertification"("crewMemberId");

-- CreateIndex
CREATE INDEX "SafetyCertification_tenantId_idx" ON "SafetyCertification"("tenantId");

-- CreateIndex
CREATE INDEX "SafetyFile_safetyPlanId_idx" ON "SafetyFile"("safetyPlanId");

-- CreateIndex
CREATE INDEX "SafetyFile_tenantId_idx" ON "SafetyFile"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "TaskBoard_projectId_key" ON "TaskBoard"("projectId");

-- CreateIndex
CREATE INDEX "TaskBoard_tenantId_idx" ON "TaskBoard"("tenantId");

-- CreateIndex
CREATE INDEX "Task_boardId_status_idx" ON "Task"("boardId", "status");

-- CreateIndex
CREATE INDEX "Task_assigneeId_idx" ON "Task"("assigneeId");

-- CreateIndex
CREATE INDEX "Task_dueDate_idx" ON "Task"("dueDate");

-- CreateIndex
CREATE INDEX "Task_isCritical_idx" ON "Task"("isCritical");

-- CreateIndex
CREATE INDEX "Task_tenantId_idx" ON "Task"("tenantId");

-- CreateIndex
CREATE INDEX "TaskChecklistItem_taskId_idx" ON "TaskChecklistItem"("taskId");

-- CreateIndex
CREATE INDEX "TaskChecklistItem_tenantId_idx" ON "TaskChecklistItem"("tenantId");

-- CreateIndex
CREATE INDEX "TaskTemplate_tenantId_idx" ON "TaskTemplate"("tenantId");

-- CreateIndex
CREATE INDEX "TaskTemplateItem_templateId_idx" ON "TaskTemplateItem"("templateId");

-- CreateIndex
CREATE INDEX "TaskTemplateItem_tenantId_idx" ON "TaskTemplateItem"("tenantId");

-- CreateIndex
CREATE INDEX "CalendarFeed_tenantId_idx" ON "CalendarFeed"("tenantId");

-- CreateIndex
CREATE INDEX "CalendarFeedEvent_tenantId_idx" ON "CalendarFeedEvent"("tenantId");

-- CreateIndex
CREATE INDEX "CalendarFeedEvent_startAt_idx" ON "CalendarFeedEvent"("startAt");

-- CreateIndex
CREATE UNIQUE INDEX "CalendarFeedEvent_tenantId_feedId_uid_key" ON "CalendarFeedEvent"("tenantId", "feedId", "uid");

-- CreateIndex
CREATE INDEX "CalendarEvent_tenantId_idx" ON "CalendarEvent"("tenantId");

-- CreateIndex
CREATE INDEX "CalendarEvent_projectId_idx" ON "CalendarEvent"("projectId");

-- CreateIndex
CREATE INDEX "CalendarEvent_startAt_idx" ON "CalendarEvent"("startAt");

-- CreateIndex
CREATE INDEX "MediaDrive_projectId_idx" ON "MediaDrive"("projectId");

-- CreateIndex
CREATE INDEX "MediaDrive_scheduleDayId_idx" ON "MediaDrive"("scheduleDayId");

-- CreateIndex
CREATE INDEX "MediaDrive_tenantId_idx" ON "MediaDrive"("tenantId");

-- CreateIndex
CREATE INDEX "Deliverable_projectId_idx" ON "Deliverable"("projectId");

-- CreateIndex
CREATE INDEX "Deliverable_tenantId_idx" ON "Deliverable"("tenantId");

-- CreateIndex
CREATE INDEX "DeliverableReview_deliverableId_idx" ON "DeliverableReview"("deliverableId");

-- CreateIndex
CREATE INDEX "DeliverableReview_tenantId_idx" ON "DeliverableReview"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectFile_projectId_category_idx" ON "ProjectFile"("projectId", "category");

-- CreateIndex
CREATE INDEX "ProjectFile_tenantId_idx" ON "ProjectFile"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectFile_castMemberId_idx" ON "ProjectFile"("castMemberId");

-- CreateIndex
CREATE INDEX "TravelBooking_projectId_idx" ON "TravelBooking"("projectId");

-- CreateIndex
CREATE INDEX "TravelBooking_departAt_idx" ON "TravelBooking"("departAt");

-- CreateIndex
CREATE INDEX "TravelBooking_castMemberId_idx" ON "TravelBooking"("castMemberId");

-- CreateIndex
CREATE INDEX "TravelBooking_crewMemberId_idx" ON "TravelBooking"("crewMemberId");

-- CreateIndex
CREATE INDEX "TravelBooking_contactId_idx" ON "TravelBooking"("contactId");

-- CreateIndex
CREATE INDEX "TravelBooking_scheduleDayId_idx" ON "TravelBooking"("scheduleDayId");

-- CreateIndex
CREATE INDEX "TravelBooking_tenantId_idx" ON "TravelBooking"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "DailyProductionReport_callSheetId_key" ON "DailyProductionReport"("callSheetId");

-- CreateIndex
CREATE INDEX "DailyProductionReport_projectId_shootDate_idx" ON "DailyProductionReport"("projectId", "shootDate");

-- CreateIndex
CREATE INDEX "DailyProductionReport_status_idx" ON "DailyProductionReport"("status");

-- CreateIndex
CREATE INDEX "DailyProductionReport_wrappedByUserId_idx" ON "DailyProductionReport"("wrappedByUserId");

-- CreateIndex
CREATE INDEX "DailyProductionReport_tenantId_idx" ON "DailyProductionReport"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "DailyProductionReport_tenantId_projectId_shootDate_key" ON "DailyProductionReport"("tenantId", "projectId", "shootDate");

-- CreateIndex
CREATE INDEX "DPRSetup_dprId_idx" ON "DPRSetup"("dprId");

-- CreateIndex
CREATE INDEX "DPRSetup_tenantId_idx" ON "DPRSetup"("tenantId");

-- CreateIndex
CREATE INDEX "MealEvent_dprId_idx" ON "MealEvent"("dprId");

-- CreateIndex
CREATE INDEX "MealEvent_tenantId_idx" ON "MealEvent"("tenantId");

-- CreateIndex
CREATE INDEX "CompanyMove_dprId_idx" ON "CompanyMove"("dprId");

-- CreateIndex
CREATE INDEX "CompanyMove_tenantId_idx" ON "CompanyMove"("tenantId");

-- CreateIndex
CREATE INDEX "HotCostEntry_projectId_occurredAt_idx" ON "HotCostEntry"("projectId", "occurredAt");

-- CreateIndex
CREATE INDEX "HotCostEntry_dprId_idx" ON "HotCostEntry"("dprId");

-- CreateIndex
CREATE INDEX "HotCostEntry_category_idx" ON "HotCostEntry"("category");

-- CreateIndex
CREATE INDEX "HotCostEntry_approvedByUserId_idx" ON "HotCostEntry"("approvedByUserId");

-- CreateIndex
CREATE INDEX "HotCostEntry_tenantId_idx" ON "HotCostEntry"("tenantId");

-- CreateIndex
CREATE INDEX "HotCostSnapshot_projectId_capturedAt_idx" ON "HotCostSnapshot"("projectId", "capturedAt");

-- CreateIndex
CREATE INDEX "HotCostSnapshot_capturedByUserId_idx" ON "HotCostSnapshot"("capturedByUserId");

-- CreateIndex
CREATE INDEX "HotCostSnapshot_tenantId_idx" ON "HotCostSnapshot"("tenantId");

-- CreateIndex
CREATE INDEX "SetIssue_projectId_occurredAt_idx" ON "SetIssue"("projectId", "occurredAt");

-- CreateIndex
CREATE INDEX "SetIssue_severity_idx" ON "SetIssue"("severity");

-- CreateIndex
CREATE INDEX "SetIssue_dprId_idx" ON "SetIssue"("dprId");

-- CreateIndex
CREATE INDEX "SetIssue_resolvedByUserId_idx" ON "SetIssue"("resolvedByUserId");

-- CreateIndex
CREATE INDEX "SetIssue_tenantId_idx" ON "SetIssue"("tenantId");

-- CreateIndex
CREATE INDEX "WeatherEvent_projectId_occurredAt_idx" ON "WeatherEvent"("projectId", "occurredAt");

-- CreateIndex
CREATE INDEX "WeatherEvent_dprId_idx" ON "WeatherEvent"("dprId");

-- CreateIndex
CREATE INDEX "WeatherEvent_tenantId_idx" ON "WeatherEvent"("tenantId");

-- CreateIndex
CREATE INDEX "AssistantRun_projectId_createdAt_idx" ON "AssistantRun"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "AssistantRun_tenantId_idx" ON "AssistantRun"("tenantId");

-- CreateIndex
CREATE INDEX "AssistantMessage_projectId_createdAt_idx" ON "AssistantMessage"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "AssistantMessage_tenantId_idx" ON "AssistantMessage"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectAuditRun_projectId_generatedAt_idx" ON "ProjectAuditRun"("projectId", "generatedAt");

-- CreateIndex
CREATE INDEX "ProjectAuditRun_status_idx" ON "ProjectAuditRun"("status");

-- CreateIndex
CREATE INDEX "ProjectAuditRun_tenantId_idx" ON "ProjectAuditRun"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectReadinessSnapshot_projectId_generatedAt_idx" ON "ProjectReadinessSnapshot"("projectId", "generatedAt");

-- CreateIndex
CREATE INDEX "ProjectReadinessSnapshot_auditRunId_idx" ON "ProjectReadinessSnapshot"("auditRunId");

-- CreateIndex
CREATE INDEX "ProjectReadinessSnapshot_status_idx" ON "ProjectReadinessSnapshot"("status");

-- CreateIndex
CREATE INDEX "ProjectReadinessSnapshot_tenantId_idx" ON "ProjectReadinessSnapshot"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectRisk_projectId_generatedAt_idx" ON "ProjectRisk"("projectId", "generatedAt");

-- CreateIndex
CREATE INDEX "ProjectRisk_auditRunId_idx" ON "ProjectRisk"("auditRunId");

-- CreateIndex
CREATE INDEX "ProjectRisk_severity_idx" ON "ProjectRisk"("severity");

-- CreateIndex
CREATE INDEX "ProjectRisk_status_idx" ON "ProjectRisk"("status");

-- CreateIndex
CREATE INDEX "ProjectRisk_findingKey_idx" ON "ProjectRisk"("findingKey");

-- CreateIndex
CREATE INDEX "ProjectRisk_tenantId_idx" ON "ProjectRisk"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectBlocker_projectId_generatedAt_idx" ON "ProjectBlocker"("projectId", "generatedAt");

-- CreateIndex
CREATE INDEX "ProjectBlocker_auditRunId_idx" ON "ProjectBlocker"("auditRunId");

-- CreateIndex
CREATE INDEX "ProjectBlocker_severity_idx" ON "ProjectBlocker"("severity");

-- CreateIndex
CREATE INDEX "ProjectBlocker_status_idx" ON "ProjectBlocker"("status");

-- CreateIndex
CREATE INDEX "ProjectBlocker_findingKey_idx" ON "ProjectBlocker"("findingKey");

-- CreateIndex
CREATE INDEX "ProjectBlocker_tenantId_idx" ON "ProjectBlocker"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectDecision_projectId_generatedAt_idx" ON "ProjectDecision"("projectId", "generatedAt");

-- CreateIndex
CREATE INDEX "ProjectDecision_auditRunId_idx" ON "ProjectDecision"("auditRunId");

-- CreateIndex
CREATE INDEX "ProjectDecision_status_idx" ON "ProjectDecision"("status");

-- CreateIndex
CREATE INDEX "ProjectDecision_findingKey_idx" ON "ProjectDecision"("findingKey");

-- CreateIndex
CREATE INDEX "ProjectDecision_tenantId_idx" ON "ProjectDecision"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectDependencyChain_projectId_generatedAt_idx" ON "ProjectDependencyChain"("projectId", "generatedAt");

-- CreateIndex
CREATE INDEX "ProjectDependencyChain_auditRunId_idx" ON "ProjectDependencyChain"("auditRunId");

-- CreateIndex
CREATE INDEX "ProjectDependencyChain_scenario_idx" ON "ProjectDependencyChain"("scenario");

-- CreateIndex
CREATE INDEX "ProjectDependencyChain_chainStatus_idx" ON "ProjectDependencyChain"("chainStatus");

-- CreateIndex
CREATE INDEX "ProjectDependencyChain_findingKey_idx" ON "ProjectDependencyChain"("findingKey");

-- CreateIndex
CREATE INDEX "ProjectDependencyChain_tenantId_idx" ON "ProjectDependencyChain"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectAccuracyIssue_projectId_generatedAt_idx" ON "ProjectAccuracyIssue"("projectId", "generatedAt");

-- CreateIndex
CREATE INDEX "ProjectAccuracyIssue_auditRunId_idx" ON "ProjectAccuracyIssue"("auditRunId");

-- CreateIndex
CREATE INDEX "ProjectAccuracyIssue_severity_idx" ON "ProjectAccuracyIssue"("severity");

-- CreateIndex
CREATE INDEX "ProjectAccuracyIssue_category_idx" ON "ProjectAccuracyIssue"("category");

-- CreateIndex
CREATE INDEX "ProjectAccuracyIssue_status_idx" ON "ProjectAccuracyIssue"("status");

-- CreateIndex
CREATE INDEX "ProjectAccuracyIssue_findingKey_idx" ON "ProjectAccuracyIssue"("findingKey");

-- CreateIndex
CREATE INDEX "ProjectAccuracyIssue_tenantId_idx" ON "ProjectAccuracyIssue"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectAutomationDraft_projectId_generatedAt_idx" ON "ProjectAutomationDraft"("projectId", "generatedAt");

-- CreateIndex
CREATE INDEX "ProjectAutomationDraft_auditRunId_idx" ON "ProjectAutomationDraft"("auditRunId");

-- CreateIndex
CREATE INDEX "ProjectAutomationDraft_draftType_idx" ON "ProjectAutomationDraft"("draftType");

-- CreateIndex
CREATE INDEX "ProjectAutomationDraft_status_idx" ON "ProjectAutomationDraft"("status");

-- CreateIndex
CREATE INDEX "ProjectAutomationDraft_findingKey_idx" ON "ProjectAutomationDraft"("findingKey");

-- CreateIndex
CREATE INDEX "ProjectAutomationDraft_tenantId_idx" ON "ProjectAutomationDraft"("tenantId");

-- CreateIndex
CREATE INDEX "ProjectPhaseGateOverride_projectId_createdAt_idx" ON "ProjectPhaseGateOverride"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "ProjectPhaseGateOverride_toPhase_idx" ON "ProjectPhaseGateOverride"("toPhase");

-- CreateIndex
CREATE INDEX "ProjectPhaseGateOverride_userId_idx" ON "ProjectPhaseGateOverride"("userId");

-- CreateIndex
CREATE INDEX "ProjectPhaseGateOverride_tenantId_idx" ON "ProjectPhaseGateOverride"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "Project_shareToken_key" ON "Project"("shareToken");

-- CreateIndex
CREATE INDEX "Project_status_idx" ON "Project"("status");

-- CreateIndex
CREATE INDEX "Project_phase_idx" ON "Project"("phase");

-- CreateIndex
CREATE INDEX "Project_seasonId_idx" ON "Project"("seasonId");

-- CreateIndex
CREATE INDEX "Project_deletedAt_idx" ON "Project"("deletedAt");

-- CreateIndex
CREATE INDEX "Project_directorPersonId_idx" ON "Project"("directorPersonId");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_directorPersonId_fkey" FOREIGN KEY ("directorPersonId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Season" ADD CONSTRAINT "Season_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Season" ADD CONSTRAINT "Season_hostContactId_fkey" FOREIGN KEY ("hostContactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectCrew" ADD CONSTRAINT "ProjectCrew_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectCrew" ADD CONSTRAINT "ProjectCrew_crewMemberId_fkey" FOREIGN KEY ("crewMemberId") REFERENCES "CrewMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectCast" ADD CONSTRAINT "ProjectCast_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectCast" ADD CONSTRAINT "ProjectCast_castMemberId_fkey" FOREIGN KEY ("castMemberId") REFERENCES "CastMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectCast" ADD CONSTRAINT "ProjectCast_standingRateCardIdAtLock_fkey" FOREIGN KEY ("standingRateCardIdAtLock") REFERENCES "PersonRateCard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InfluencerDeliverable" ADD CONSTRAINT "InfluencerDeliverable_projectCastId_fkey" FOREIGN KEY ("projectCastId") REFERENCES "ProjectCast"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallSheet" ADD CONSTRAINT "CallSheet_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallSheet" ADD CONSTRAINT "CallSheet_scheduleDayId_fkey" FOREIGN KEY ("scheduleDayId") REFERENCES "ScheduleDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallSheetKeyContact" ADD CONSTRAINT "CallSheetKeyContact_callSheetId_fkey" FOREIGN KEY ("callSheetId") REFERENCES "CallSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallSheetCastCall" ADD CONSTRAINT "CallSheetCastCall_callSheetId_fkey" FOREIGN KEY ("callSheetId") REFERENCES "CallSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallSheetCastCall" ADD CONSTRAINT "CallSheetCastCall_castMemberId_fkey" FOREIGN KEY ("castMemberId") REFERENCES "CastMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallSheetEmergencyContact" ADD CONSTRAINT "CallSheetEmergencyContact_callSheetId_fkey" FOREIGN KEY ("callSheetId") REFERENCES "CallSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallSheetMeal" ADD CONSTRAINT "CallSheetMeal_callSheetId_fkey" FOREIGN KEY ("callSheetId") REFERENCES "CallSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallSheetVehicle" ADD CONSTRAINT "CallSheetVehicle_callSheetId_fkey" FOREIGN KEY ("callSheetId") REFERENCES "CallSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallSheetNote" ADD CONSTRAINT "CallSheetNote_callSheetId_fkey" FOREIGN KEY ("callSheetId") REFERENCES "CallSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallSheetRecipient" ADD CONSTRAINT "CallSheetRecipient_callSheetId_fkey" FOREIGN KEY ("callSheetId") REFERENCES "CallSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TalentCallSheet" ADD CONSTRAINT "TalentCallSheet_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TalentCallSheet" ADD CONSTRAINT "TalentCallSheet_scheduleDayId_fkey" FOREIGN KEY ("scheduleDayId") REFERENCES "ScheduleDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TalentCall" ADD CONSTRAINT "TalentCall_talentCallSheetId_fkey" FOREIGN KEY ("talentCallSheetId") REFERENCES "TalentCallSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TalentCall" ADD CONSTRAINT "TalentCall_castMemberId_fkey" FOREIGN KEY ("castMemberId") REFERENCES "CastMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TalentCallSheetRecipient" ADD CONSTRAINT "TalentCallSheetRecipient_talentCallSheetId_fkey" FOREIGN KEY ("talentCallSheetId") REFERENCES "TalentCallSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrewCall" ADD CONSTRAINT "CrewCall_callSheetId_fkey" FOREIGN KEY ("callSheetId") REFERENCES "CallSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrewCall" ADD CONSTRAINT "CrewCall_crewMemberId_fkey" FOREIGN KEY ("crewMemberId") REFERENCES "CrewMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShotList" ADD CONSTRAINT "ShotList_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShotList" ADD CONSTRAINT "ShotList_scheduleDayId_fkey" FOREIGN KEY ("scheduleDayId") REFERENCES "ScheduleDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shot" ADD CONSTRAINT "Shot_shotListId_fkey" FOREIGN KEY ("shotListId") REFERENCES "ShotList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleDay" ADD CONSTRAINT "ScheduleDay_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleCrewAssignment" ADD CONSTRAINT "ScheduleCrewAssignment_scheduleDayId_fkey" FOREIGN KEY ("scheduleDayId") REFERENCES "ScheduleDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleCrewAssignment" ADD CONSTRAINT "ScheduleCrewAssignment_crewMemberId_fkey" FOREIGN KEY ("crewMemberId") REFERENCES "CrewMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleEquipmentAssignment" ADD CONSTRAINT "ScheduleEquipmentAssignment_scheduleDayId_fkey" FOREIGN KEY ("scheduleDayId") REFERENCES "ScheduleDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootDaySchedule" ADD CONSTRAINT "ShootDaySchedule_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootDaySchedule" ADD CONSTRAINT "ShootDaySchedule_scheduleDayId_fkey" FOREIGN KEY ("scheduleDayId") REFERENCES "ScheduleDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootDaySchedule" ADD CONSTRAINT "ShootDaySchedule_callSheetId_fkey" FOREIGN KEY ("callSheetId") REFERENCES "CallSheet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShootDaySchedule" ADD CONSTRAINT "ShootDaySchedule_talentCallSheetId_fkey" FOREIGN KEY ("talentCallSheetId") REFERENCES "TalentCallSheet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleBlock" ADD CONSTRAINT "ScheduleBlock_shootDayScheduleId_fkey" FOREIGN KEY ("shootDayScheduleId") REFERENCES "ShootDaySchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleBlock" ADD CONSTRAINT "ScheduleBlock_shotId_fkey" FOREIGN KEY ("shotId") REFERENCES "Shot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShotCastAssignment" ADD CONSTRAINT "ShotCastAssignment_shotId_fkey" FOREIGN KEY ("shotId") REFERENCES "Shot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShotCastAssignment" ADD CONSTRAINT "ShotCastAssignment_projectCastId_fkey" FOREIGN KEY ("projectCastId") REFERENCES "ProjectCast"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShotCreativeRef" ADD CONSTRAINT "ShotCreativeRef_shotId_fkey" FOREIGN KEY ("shotId") REFERENCES "Shot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShotCreativeRef" ADD CONSTRAINT "ShotCreativeRef_referenceItemId_fkey" FOREIGN KEY ("referenceItemId") REFERENCES "ReferenceItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShotCreativeRef" ADD CONSTRAINT "ShotCreativeRef_treatmentFileId_fkey" FOREIGN KEY ("treatmentFileId") REFERENCES "TreatmentFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Treatment" ADD CONSTRAINT "Treatment_supersededByTreatmentId_fkey" FOREIGN KEY ("supersededByTreatmentId") REFERENCES "Treatment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreatmentFile" ADD CONSTRAINT "TreatmentFile_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreatmentSlide" ADD CONSTRAINT "TreatmentSlide_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Script" ADD CONSTRAINT "Script_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Script" ADD CONSTRAINT "Script_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "Brief"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScriptFile" ADD CONSTRAINT "ScriptFile_scriptId_fkey" FOREIGN KEY ("scriptId") REFERENCES "Script"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferenceItem" ADD CONSTRAINT "ReferenceItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Board" ADD CONSTRAINT "Board_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Board" ADD CONSTRAINT "Board_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardElement" ADD CONSTRAINT "BoardElement_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardElement" ADD CONSTRAINT "BoardElement_parentColumnId_fkey" FOREIGN KEY ("parentColumnId") REFERENCES "BoardElement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardElement" ADD CONSTRAINT "BoardElement_lineFromId_fkey" FOREIGN KEY ("lineFromId") REFERENCES "BoardElement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardElement" ADD CONSTRAINT "BoardElement_lineToId_fkey" FOREIGN KEY ("lineToId") REFERENCES "BoardElement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyPlan" ADD CONSTRAINT "SafetyPlan_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyRisk" ADD CONSTRAINT "SafetyRisk_safetyPlanId_fkey" FOREIGN KEY ("safetyPlanId") REFERENCES "SafetyPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyEquipment" ADD CONSTRAINT "SafetyEquipment_safetyPlanId_fkey" FOREIGN KEY ("safetyPlanId") REFERENCES "SafetyPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyCertification" ADD CONSTRAINT "SafetyCertification_safetyPlanId_fkey" FOREIGN KEY ("safetyPlanId") REFERENCES "SafetyPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyCertification" ADD CONSTRAINT "SafetyCertification_crewMemberId_fkey" FOREIGN KEY ("crewMemberId") REFERENCES "CrewMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyFile" ADD CONSTRAINT "SafetyFile_safetyPlanId_fkey" FOREIGN KEY ("safetyPlanId") REFERENCES "SafetyPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskBoard" ADD CONSTRAINT "TaskBoard_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "TaskBoard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskChecklistItem" ADD CONSTRAINT "TaskChecklistItem_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplateItem" ADD CONSTRAINT "TaskTemplateItem_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "TaskTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarFeedEvent" ADD CONSTRAINT "CalendarFeedEvent_feedId_fkey" FOREIGN KEY ("feedId") REFERENCES "CalendarFeed"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaDrive" ADD CONSTRAINT "MediaDrive_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaDrive" ADD CONSTRAINT "MediaDrive_scheduleDayId_fkey" FOREIGN KEY ("scheduleDayId") REFERENCES "ScheduleDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deliverable" ADD CONSTRAINT "Deliverable_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliverableReview" ADD CONSTRAINT "DeliverableReview_deliverableId_fkey" FOREIGN KEY ("deliverableId") REFERENCES "Deliverable"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectFile" ADD CONSTRAINT "ProjectFile_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectFile" ADD CONSTRAINT "ProjectFile_castMemberId_fkey" FOREIGN KEY ("castMemberId") REFERENCES "CastMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TravelBooking" ADD CONSTRAINT "TravelBooking_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TravelBooking" ADD CONSTRAINT "TravelBooking_crewMemberId_fkey" FOREIGN KEY ("crewMemberId") REFERENCES "CrewMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TravelBooking" ADD CONSTRAINT "TravelBooking_castMemberId_fkey" FOREIGN KEY ("castMemberId") REFERENCES "CastMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TravelBooking" ADD CONSTRAINT "TravelBooking_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TravelBooking" ADD CONSTRAINT "TravelBooking_scheduleDayId_fkey" FOREIGN KEY ("scheduleDayId") REFERENCES "ScheduleDay"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyProductionReport" ADD CONSTRAINT "DailyProductionReport_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyProductionReport" ADD CONSTRAINT "DailyProductionReport_callSheetId_fkey" FOREIGN KEY ("callSheetId") REFERENCES "CallSheet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DPRSetup" ADD CONSTRAINT "DPRSetup_dprId_fkey" FOREIGN KEY ("dprId") REFERENCES "DailyProductionReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MealEvent" ADD CONSTRAINT "MealEvent_dprId_fkey" FOREIGN KEY ("dprId") REFERENCES "DailyProductionReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyMove" ADD CONSTRAINT "CompanyMove_dprId_fkey" FOREIGN KEY ("dprId") REFERENCES "DailyProductionReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HotCostEntry" ADD CONSTRAINT "HotCostEntry_dprId_fkey" FOREIGN KEY ("dprId") REFERENCES "DailyProductionReport"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HotCostEntry" ADD CONSTRAINT "HotCostEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HotCostSnapshot" ADD CONSTRAINT "HotCostSnapshot_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SetIssue" ADD CONSTRAINT "SetIssue_dprId_fkey" FOREIGN KEY ("dprId") REFERENCES "DailyProductionReport"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SetIssue" ADD CONSTRAINT "SetIssue_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeatherEvent" ADD CONSTRAINT "WeatherEvent_dprId_fkey" FOREIGN KEY ("dprId") REFERENCES "DailyProductionReport"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeatherEvent" ADD CONSTRAINT "WeatherEvent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistantRun" ADD CONSTRAINT "AssistantRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistantMessage" ADD CONSTRAINT "AssistantMessage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectAuditRun" ADD CONSTRAINT "ProjectAuditRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectReadinessSnapshot" ADD CONSTRAINT "ProjectReadinessSnapshot_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectReadinessSnapshot" ADD CONSTRAINT "ProjectReadinessSnapshot_auditRunId_fkey" FOREIGN KEY ("auditRunId") REFERENCES "ProjectAuditRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectRisk" ADD CONSTRAINT "ProjectRisk_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectRisk" ADD CONSTRAINT "ProjectRisk_auditRunId_fkey" FOREIGN KEY ("auditRunId") REFERENCES "ProjectAuditRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectBlocker" ADD CONSTRAINT "ProjectBlocker_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectBlocker" ADD CONSTRAINT "ProjectBlocker_auditRunId_fkey" FOREIGN KEY ("auditRunId") REFERENCES "ProjectAuditRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDecision" ADD CONSTRAINT "ProjectDecision_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDecision" ADD CONSTRAINT "ProjectDecision_auditRunId_fkey" FOREIGN KEY ("auditRunId") REFERENCES "ProjectAuditRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDependencyChain" ADD CONSTRAINT "ProjectDependencyChain_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDependencyChain" ADD CONSTRAINT "ProjectDependencyChain_auditRunId_fkey" FOREIGN KEY ("auditRunId") REFERENCES "ProjectAuditRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectAccuracyIssue" ADD CONSTRAINT "ProjectAccuracyIssue_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectAccuracyIssue" ADD CONSTRAINT "ProjectAccuracyIssue_auditRunId_fkey" FOREIGN KEY ("auditRunId") REFERENCES "ProjectAuditRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectAutomationDraft" ADD CONSTRAINT "ProjectAutomationDraft_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectAutomationDraft" ADD CONSTRAINT "ProjectAutomationDraft_auditRunId_fkey" FOREIGN KEY ("auditRunId") REFERENCES "ProjectAuditRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectPhaseGateOverride" ADD CONSTRAINT "ProjectPhaseGateOverride_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;


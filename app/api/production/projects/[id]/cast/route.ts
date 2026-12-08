import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { BookingStatus, InfluencerTier, PaymentStructure, ReleaseFormStatus, RoleType, UnionStatus, W9Status } from "@prisma/client";
import { authorizeRequest, assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { requireTenant } from "@/lib/tenant-context";
import { syncProjectCastToBudgetLine } from "@/lib/project-sourcing-budget-sync";
import { projectCastFeeSchema, formatZodError } from "@/lib/validations";
import { dollarsToCents } from "@/lib/money-fields";
import {
  computeLockEventSnapshot,
  lockSnapshotFields,
  resolveCastMemberPersonId,
} from "@/lib/people/lock-event";

function withCastRateAliases<T extends { totalFeeCents?: number | null; dayRateCents?: number | null }>(
  row: T,
) {
  return {
    ...row,
    totalFee: row.totalFeeCents != null ? row.totalFeeCents / 100 : null,
    dayRate: row.dayRateCents != null ? row.dayRateCents / 100 : null,
  };
}

function stringField(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function firstText(...values: Array<string | null | undefined>) {
  return values.find((value) => value && value.trim().length > 0)?.trim() ?? null;
}

function normalizeUnionStatus(value: string | null | undefined): UnionStatus {
  const normalized = (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "_");
  if (normalized.includes("sag")) return UnionStatus.SAG_AFTRA;
  if (normalized.includes("fi_core")) return UnionStatus.FI_CORE;
  if (normalized.includes("eligible")) return UnionStatus.SAG_ELIGIBLE;
  return UnionStatus.NON_UNION;
}

function normalizeRoleType(value: unknown): RoleType {
  const normalized = stringField(value)?.toUpperCase().replace(/[\s-]+/g, "_");
  return normalized && Object.values(RoleType).includes(normalized as RoleType)
    ? (normalized as RoleType)
    : RoleType.PRINCIPAL;
}

function normalizeBookingStatus(value: unknown): BookingStatus {
  const normalized = stringField(value)?.toUpperCase().replace(/[\s-]+/g, "_");
  return normalized && Object.values(BookingStatus).includes(normalized as BookingStatus)
    ? (normalized as BookingStatus)
    : BookingStatus.SCOUTED;
}

function normalizePaymentStructure(value: unknown): PaymentStructure {
  const normalized = stringField(value)?.toUpperCase().replace(/[\s-]+/g, "_");
  return normalized && Object.values(PaymentStructure).includes(normalized as PaymentStructure)
    ? (normalized as PaymentStructure)
    : PaymentStructure.FLAT_FEE;
}

function inferInfluencerTier(talent: {
  talentBucket: string | null;
  primaryCategory: string | null;
  tier: string | null;
  audienceSignalTags: string | null;
}) {
  const text = [
    talent.talentBucket,
    talent.primaryCategory,
    talent.tier,
    talent.audienceSignalTags,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (!/\b(creator|influencer|social|audience)\b/.test(text)) return InfluencerTier.NOT_APPLICABLE;
  if (/\b(celebrity|macro|mega|i1|sports)\b/.test(text)) return InfluencerTier.MACRO;
  if (/\b(mid|i2|i3)\b/.test(text)) return InfluencerTier.MID_TIER;
  return InfluencerTier.MICRO;
}

async function promoteTalentToCastMember(talentId: string) {
  const talent = await prisma.talent.findFirst({
    where: { id: talentId, deletedAt: null },
    select: {
      id: true,
      personId: true,
      name: true,
      primaryMarket: true,
      region: true,
      unionStatus: true,
      agencyName: true,
      agencyPhone: true,
      agentContacts: true,
      bookingEmail: true,
      talentEmail: true,
      talentPhone: true,
      publicProfileUrl: true,
      officialWebsite: true,
      reelUrl: true,
      resumeUrl: true,
      headshotPrimaryUrl: true,
      specialSkills: true,
      productionFitTags: true,
      commercialFitTags: true,
      castingTypeTags: true,
      sessionTags: true,
      talentBucket: true,
      primaryCategory: true,
      tier: true,
      audienceSignalTags: true,
      qualityScore: true,
      priorityTier: true,
      commercialSessionFloorCents: true,
      rateNote: true,
      representationStatus: true,
      verificationStatus: true,
      notePath: true,
    },
  });

  if (!talent) return null;

  const email = firstText(talent.bookingEmail, talent.talentEmail);
  const existingMatches = [
    talent.personId ? { personId: talent.personId } : null,
    email ? { email } : null,
  ].filter(Boolean) as Array<{ personId?: string; email?: string }>;
  const existing =
    existingMatches.length > 0
      ? await prisma.castMember.findFirst({
          where: {
            deletedAt: null,
            OR: existingMatches,
          },
          orderBy: { updatedAt: "desc" },
        })
      : null;

  if (existing) return { castMember: existing, talent };

  const notes = [
    "Promoted from Talent roster by Producer Assist.",
    talent.representationStatus ? `Representation: ${talent.representationStatus}.` : null,
    talent.verificationStatus ? `Verification: ${talent.verificationStatus}.` : null,
    talent.rateNote ? `Rate note: ${talent.rateNote}.` : null,
    talent.notePath ? `Source: ${talent.notePath}.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  const tags = [
    talent.talentBucket,
    talent.primaryCategory,
    talent.tier,
    talent.priorityTier ? `priority:${talent.priorityTier}` : null,
    talent.productionFitTags,
    talent.commercialFitTags,
    talent.castingTypeTags,
    talent.sessionTags,
  ]
    .filter(Boolean)
    .join(" | ");

  const castMember = await prisma.castMember.create({
    data: {
      tenantId: requireTenant().tenantId,
      personId: talent.personId,
      name: talent.name,
      email,
      phone: talent.talentPhone,
      agentName: talent.agencyName,
      agentEmail: talent.bookingEmail,
      agentPhone: talent.agencyPhone,
      city: talent.primaryMarket,
      state: talent.region === "tx" ? "TX" : null,
      photoUrl: talent.headshotPrimaryUrl,
      unionStatus: normalizeUnionStatus(talent.unionStatus),
      website: firstText(talent.officialWebsite, talent.publicProfileUrl, talent.reelUrl),
      imdbUrl: null,
      previousBrandWork: talent.commercialFitTags,
      tags: tags || null,
      rating: talent.qualityScore != null ? Math.max(1, Math.min(5, Math.round(talent.qualityScore / 20))) : null,
      notes,
      contentNiche: talent.primaryCategory,
      contentStyle: talent.productionFitTags,
      preferredFormats: talent.sessionTags,
      mediaKitUrl: firstText(talent.resumeUrl, talent.reelUrl, talent.publicProfileUrl),
      influencerTier: inferInfluencerTier(talent),
    },
  });

  return { castMember, talent };
}

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const cast = await prisma.projectCast.findMany({
      where: { projectId: id },
      include: {
        castMember: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            photoUrl: true,
            instagramHandle: true,
            influencerTier: true,
            followerCount: true,
          },
        },
        _count: { select: { deliverables: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(cast.map(withCastRateAliases));
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/cast" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const { id } = await params;
    const ownershipError = await assertProjectTenant(id, user.tenantId);
    if (ownershipError) return ownershipError;
    const body = await request.json();
    const requestedCastMemberId = stringField(body.castMemberId);
    const requestedTalentId = stringField(body.talentId);

    if (!requestedCastMemberId && !requestedTalentId) {
      return NextResponse.json({ error: "castMemberId or talentId is required" }, { status: 400 });
    }
    if (requestedCastMemberId && requestedTalentId) {
      return NextResponse.json({ error: "Provide either castMemberId or talentId, not both" }, { status: 400 });
    }

    let castMemberId = requestedCastMemberId;
    let promotedTalent: { commercialSessionFloorCents: number | null } | null = null;

    if (requestedTalentId) {
      const promoted = await promoteTalentToCastMember(requestedTalentId);
      if (!promoted) {
        return NextResponse.json({ error: "Talent row not found" }, { status: 404 });
      }
      castMemberId = promoted.castMember.id;
      promotedTalent = promoted.talent;
    }

    const roleType = normalizeRoleType(body.roleType);
    const bookingStatus = normalizeBookingStatus(body.bookingStatus);
    const paymentStructure = normalizePaymentStructure(body.paymentStructure);
    const talentFloor =
      promotedTalent?.commercialSessionFloorCents != null
        ? promotedTalent.commercialSessionFloorCents / 100
        : null;
    const notes = [
      stringField(body.notes),
      promotedTalent ? "Promoted and added by Producer Assist from the talent roster." : null,
    ]
      .filter(Boolean)
      .join(" ");

    // Audit 2026-05-18 P0: bare Number(body.totalFee) accepted "$1,500"
    // (NaN) and -1500 (negative cents). Parse through a strict positive-
    // dollar Zod field that pre-cleans currency strings and rejects negative
    // / NaN / Infinity before the rounded cents ever reach Prisma.
    const feesParsed = projectCastFeeSchema.safeParse({
      totalFee: body.totalFee,
      dayRate: body.dayRate,
    });
    if (!feesParsed.success) {
      return NextResponse.json(
        { error: formatZodError(feesParsed.error) },
        { status: 400 },
      );
    }
    const totalFeeCents = dollarsToCents(feesParsed.data.totalFee ?? null);
    const dayRateCentsExplicit = dollarsToCents(feesParsed.data.dayRate ?? null);
    const lockedDayRateCents =
      dayRateCentsExplicit ??
      (talentFloor != null ? Math.round(talentFloor * 100) : null);

    // ProjectCast has carried the same three lock columns as Booking since the
    // model existed and this route never wrote any of them, so every cast
    // engagement outside the demo seed showed no variance at all. A cast row
    // that was never linked to a Person resolves to null and snapshots
    // nothing, which is the honest answer rather than a guess.
    const castPersonId = await resolveCastMemberPersonId(castMemberId as string);
    // No service label here on purpose. A cast row carries a character name
    // and a roleType enum, neither of which is the free-text service a rate
    // card is keyed on, so passing either would miss every card and silently
    // snapshot nothing. Falling back to the person's active card is the same
    // thing the booking path did before it had a role to pass.
    const lockSnapshot = castPersonId
      ? await computeLockEventSnapshot({ personId: castPersonId, lockedDayRateCents })
      : null;

    const projectCast = await prisma.projectCast.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId: id,
        castMemberId: castMemberId as string,
        roleType,
        bookingStatus,
        bookingSource: body.bookingSource ?? "DIRECT",
        characterName: body.characterName?.trim() || null,
        notes: notes || null,
        paymentStructure,
        totalFeeCents,
        dayRateCents: lockedDayRateCents,
        ...(lockSnapshot ? lockSnapshotFields(lockSnapshot) : {}),
        paymentNotes: body.paymentNotes?.trim() || null,
        w9Status: body.w9Status ?? W9Status.NOT_REQUESTED,
        contentBriefUrl: body.contentBriefUrl?.trim() || null,
        hasDeliverables: body.hasDeliverables ?? false,
        contentApprovalRequired: body.contentApprovalRequired ?? false,
        releaseFormStatus: body.releaseFormStatus ?? ReleaseFormStatus.NOT_SENT,
        ndaRequired: body.ndaRequired ?? false,
        travelRequired: body.travelRequired ?? false,
      },
      include: {
        castMember: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            photoUrl: true,
            instagramHandle: true,
            influencerTier: true,
            followerCount: true,
          },
        },
        _count: { select: { deliverables: true } },
      },
    });

    try {
      await syncProjectCastToBudgetLine(projectCast.id);
    } catch (syncErr) {
      logError({ route: "POST /api/production/projects/[id]/cast (budget sync)" }, syncErr);
    }

    try {
      // RM Phase 2: per-Person Activity so the cast booking shows up on
      // the cast member's contact card.
      await logActivity({
        type: "created",
        description: `Cast on project: ${projectCast.castMember?.name ?? "Cast"}`,
        projectId: id,
        castMemberId: projectCast.castMemberId,
        metadata: {
          action: "create_project_cast",
          projectCastId: projectCast.id,
          bookingStatus: projectCast.bookingStatus,
        },
      });
    } catch (actErr) {
      logError({ route: "POST /api/production/projects/[id]/cast (activity)" }, actErr);
    }

    return NextResponse.json(withCastRateAliases(projectCast), { status: 201 });
  } catch (error) {
    // Unique constraint: castMember already assigned to this project
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code: string }).code === "P2002"
    ) {
      return NextResponse.json(
        { error: "Cast member is already assigned to this project" },
        { status: 400 }
      );
    }
    logError({ route: "POST /api/production/projects/[id]/cast" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

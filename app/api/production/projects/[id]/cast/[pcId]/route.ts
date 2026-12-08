import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { requireTenant } from "@/lib/tenant-context";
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

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; pcId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id: projectId, pcId } = await params;
    const body = await request.json();

    const existing = await prisma.projectCast.findFirst({
      where: { id: pcId },
      include: { castMember: { select: { name: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.bookingStatus !== undefined) data.bookingStatus = body.bookingStatus;
    if (body.bookingSource !== undefined) data.bookingSource = body.bookingSource;
    if (body.roleType !== undefined) data.roleType = body.roleType;
    if (body.characterName !== undefined) data.characterName = body.characterName?.trim() || null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.paymentStructure !== undefined) data.paymentStructure = body.paymentStructure;
    // Audit 2026-05-18 P0: parse the fee fields through a strict positive-
    // dollar guard before they hit Prisma. Same fix as the POST route.
    if (body.totalFee !== undefined || body.dayRate !== undefined) {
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
      if (body.totalFee !== undefined) {
        data.totalFeeCents = dollarsToCents(feesParsed.data.totalFee ?? null);
      }
      if (body.dayRate !== undefined) {
        data.dayRateCents = dollarsToCents(feesParsed.data.dayRate ?? null);
        // A cast day rate is usually negotiated after the row exists, so this
        // is where the lock happens. Once only: re-snapshotting on a later
        // edit would measure the original variance against a standing card
        // that has since moved.
        if (data.dayRateCents != null && existing.standingRateCardIdAtLock == null) {
          const castPersonId = await resolveCastMemberPersonId(existing.castMemberId);
          if (castPersonId) {
            Object.assign(
              data,
              lockSnapshotFields(
                await computeLockEventSnapshot({
                  personId: castPersonId,
                  lockedDayRateCents: data.dayRateCents as number,
                }),
              ),
            );
          }
        }
      }
    }
    if (body.paymentNotes !== undefined) data.paymentNotes = body.paymentNotes?.trim() || null;
    if (body.w9Status !== undefined) data.w9Status = body.w9Status;
    if (body.contentBriefUrl !== undefined) data.contentBriefUrl = body.contentBriefUrl?.trim() || null;
    if (body.brandGuidelines !== undefined) data.brandGuidelines = body.brandGuidelines?.trim() || null;
    if (body.visualGuidelines !== undefined) data.visualGuidelines = body.visualGuidelines?.trim() || null;
    if (body.talkingPoints !== undefined) data.talkingPoints = body.talkingPoints?.trim() || null;
    if (body.prohibitedClaims !== undefined) data.prohibitedClaims = body.prohibitedClaims?.trim() || null;
    if (body.requiredHashtags !== undefined) data.requiredHashtags = body.requiredHashtags?.trim() || null;
    if (body.requiredTags !== undefined) data.requiredTags = body.requiredTags?.trim() || null;
    if (body.hasDeliverables !== undefined) data.hasDeliverables = body.hasDeliverables;
    if (body.contentApprovalRequired !== undefined) data.contentApprovalRequired = body.contentApprovalRequired;
    if (body.maxRevisionRounds !== undefined) data.maxRevisionRounds = Number(body.maxRevisionRounds);
    if (body.draftReviewSLA !== undefined) data.draftReviewSLA = body.draftReviewSLA?.trim() || null;
    if (body.usageTerritory !== undefined) data.usageTerritory = body.usageTerritory?.trim() || null;
    if (body.usageDuration !== undefined) data.usageDuration = body.usageDuration?.trim() || null;
    if (body.usageDurationStart !== undefined) data.usageDurationStart = body.usageDurationStart || null;
    if (body.organicSocialAllowed !== undefined) data.organicSocialAllowed = body.organicSocialAllowed;
    if (body.paidSocialAllowed !== undefined) data.paidSocialAllowed = body.paidSocialAllowed;
    if (body.whitelistingPermitted !== undefined) data.whitelistingPermitted = body.whitelistingPermitted;
    if (body.darkPostingPermitted !== undefined) data.darkPostingPermitted = body.darkPostingPermitted;
    if (body.brandWebsiteAllowed !== undefined) data.brandWebsiteAllowed = body.brandWebsiteAllowed;
    if (body.emailMarketingAllowed !== undefined) data.emailMarketingAllowed = body.emailMarketingAllowed;
    if (body.oohAllowed !== undefined) data.oohAllowed = body.oohAllowed;
    if (body.broadcastAllowed !== undefined) data.broadcastAllowed = body.broadcastAllowed;
    if (body.modificationRights !== undefined) data.modificationRights = body.modificationRights?.trim() || null;
    if (body.contentOwnership !== undefined) data.contentOwnership = body.contentOwnership;
    if (body.exclusivityType !== undefined) data.exclusivityType = body.exclusivityType;
    if (body.exclusivityCategory !== undefined) data.exclusivityCategory = body.exclusivityCategory?.trim() || null;
    if (body.exclusivityWindow !== undefined) data.exclusivityWindow = body.exclusivityWindow?.trim() || null;
    if (body.exclusivityPlatformScope !== undefined) data.exclusivityPlatformScope = body.exclusivityPlatformScope?.trim() || null;
    if (body.ftcDisclosureRequired !== undefined) data.ftcDisclosureRequired = body.ftcDisclosureRequired;
    if (body.releaseFormStatus !== undefined) data.releaseFormStatus = body.releaseFormStatus;
    if (body.ndaRequired !== undefined) data.ndaRequired = body.ndaRequired;
    if (body.ndaSigned !== undefined) data.ndaSigned = body.ndaSigned;
    if (body.moralityClause !== undefined) data.moralityClause = body.moralityClause;
    if (body.killFeeStructure !== undefined) data.killFeeStructure = body.killFeeStructure?.trim() || null;
    if (body.travelRequired !== undefined) data.travelRequired = body.travelRequired;
    if (body.lodgingDetails !== undefined) data.lodgingDetails = body.lodgingDetails?.trim() || null;

    const updated = await prisma.projectCast.update({
      where: { id: pcId },
      data,
      include: { castMember: { select: { name: true } } },
    });

    // RM Phase 2: per-Person Activity on bookingStatus changes.
    if (body.bookingStatus !== undefined && body.bookingStatus !== existing.bookingStatus) {
      try {
        await logActivity({
          type: "stage_change",
          description: `Cast status: ${existing.bookingStatus} → ${body.bookingStatus} (${updated.castMember.name})`,
          projectId,
          castMemberId: updated.castMemberId,
          metadata: {
            action: "cast_status_change",
            projectCastId: pcId,
            from: existing.bookingStatus,
            to: body.bookingStatus,
          },
        });
      } catch (actErr) {
        logError({ route: "PATCH /api/production/projects/[id]/cast/[pcId] (activity)" }, actErr);
      }
    }

    // Booking status automation: create tasks when status changes
    if (body.bookingStatus !== undefined && body.bookingStatus !== existing.bookingStatus) {
      const castMemberName = updated.castMember.name;

      // Find or create the project's task board
      let board = await prisma.taskBoard.findFirst({ where: { projectId } });
      if (!board) {
        board = await prisma.taskBoard.create({ data: { tenantId: requireTenant().tenantId, projectId } });
      }

      if (body.bookingStatus === "BOOKED") {
        const maxPos = await prisma.task.aggregate({
          where: { boardId: board.id, status: "To Do" },
          _max: { position: true },
        });
        const basePosition = (maxPos._max.position ?? -1) + 1;

        await prisma.task.create({
          data: {
            tenantId: requireTenant().tenantId,
            boardId: board.id,
            title: `Execute talent release form for ${castMemberName}`,
            status: "To Do",
            position: basePosition,
            priority: "high",
          },
        });

        await prisma.task.create({
          data: {
            tenantId: requireTenant().tenantId,
            boardId: board.id,
            title: `Request W-9 from ${castMemberName}`,
            status: "To Do",
            position: basePosition + 1,
            priority: "high",
          },
        });
      } else if (body.bookingStatus === "CONFIRMED") {
        const maxPos = await prisma.task.aggregate({
          where: { boardId: board.id, status: "To Do" },
          _max: { position: true },
        });
        const position = (maxPos._max.position ?? -1) + 1;

        await prisma.task.create({
          data: {
            tenantId: requireTenant().tenantId,
            boardId: board.id,
            title: `Coordinate wardrobe and HMU for ${castMemberName}`,
            status: "To Do",
            position,
            priority: "medium",
          },
        });
      }
    }

    return NextResponse.json(withCastRateAliases(updated));
  } catch (error) {
    logError({ route: "PATCH /api/production/projects/[id]/cast/[pcId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; pcId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id: projectId, pcId } = await params;

    const existing = await prisma.projectCast.findFirst({
      where: { id: pcId },
      include: { castMember: { select: { name: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.projectCast.delete({ where: { id: pcId } });

    try {
      await logActivity({
        type: "updated",
        description: `Cast removed from project: ${existing.castMember.name}`,
        projectId,
        castMemberId: existing.castMemberId,
        metadata: { action: "delete_project_cast", projectCastId: pcId },
      });
    } catch (actErr) {
      logError({ route: "DELETE /api/production/projects/[id]/cast/[pcId] (activity)" }, actErr);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/cast/[pcId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);

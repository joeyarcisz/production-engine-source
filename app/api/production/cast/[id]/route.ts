import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { getCurrentTenantId } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { suggestTierFromFollowers } from "@/lib/cast-types";

function withProjectCastRateAliases<
  T extends {
    projectCasts: Array<{ totalFeeCents?: number | null; dayRateCents?: number | null }>;
  },
>(castMember: T) {
  return {
    ...castMember,
    projectCasts: castMember.projectCasts.map((projectCast) => ({
      ...projectCast,
      // PE seam: donor Project.title is Project.name here (module 3).
      project:
        "project" in projectCast && projectCast.project
          ? {
              ...(projectCast.project as { name: string }),
              title: (projectCast.project as { name: string }).name,
            }
          : undefined,
      totalFee:
        projectCast.totalFeeCents != null ? projectCast.totalFeeCents / 100 : null,
      dayRate:
        projectCast.dayRateCents != null ? projectCast.dayRateCents / 100 : null,
    })),
  };
}

async function GET_inner(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await context.params;

    const castMember = await prisma.castMember.findFirst({
      where: { id },
      include: {
        projectCasts: {
          include: {
            // PE seam: donor Project.title is Project.name here (module 3);
            // re-keyed to the donor shape in withProjectCastRateAliases.
            project: { select: { name: true, status: true, deletedAt: true } },
            _count: { select: { deliverables: true } },
          },
        },
        contact: { select: { id: true, name: true } },
      },
    });

    if (!castMember) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json(withProjectCastRateAliases(castMember));
  } catch (error) {
    logError({ route: "GET /api/production/cast/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await context.params;
    const body = await request.json();

    const existing = await prisma.castMember.findFirst({
      where: { id },
      include: { _count: { select: { projectCasts: true } } },
    });

    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};

    if ("name" in body) {
      const trimmedName = body.name?.trim();
      if (!trimmedName) return NextResponse.json({ error: "Name is required" }, { status: 400 });
      data.name = trimmedName;
    }
    if (body.email !== undefined) data.email = body.email?.trim() || null;
    if (body.phone !== undefined) data.phone = body.phone?.trim() || null;
    if (body.agentName !== undefined) data.agentName = body.agentName?.trim() || null;
    if (body.agentEmail !== undefined) data.agentEmail = body.agentEmail?.trim() || null;
    if (body.agentPhone !== undefined) data.agentPhone = body.agentPhone?.trim() || null;
    if (body.managerName !== undefined) data.managerName = body.managerName?.trim() || null;
    if (body.managerEmail !== undefined) data.managerEmail = body.managerEmail?.trim() || null;
    if (body.managerPhone !== undefined) data.managerPhone = body.managerPhone?.trim() || null;
    if (body.emergencyContactName !== undefined) data.emergencyContactName = body.emergencyContactName?.trim() || null;
    if (body.emergencyContactPhone !== undefined) data.emergencyContactPhone = body.emergencyContactPhone?.trim() || null;
    if (body.city !== undefined) data.city = body.city?.trim() || null;
    if (body.state !== undefined) data.state = body.state?.trim() || null;
    if (body.photoUrl !== undefined) data.photoUrl = body.photoUrl?.trim() || null;
    if (body.height !== undefined) data.height = body.height?.trim() || null;
    if (body.weight !== undefined) data.weight = body.weight?.trim() || null;
    if (body.shirtSize !== undefined) data.shirtSize = body.shirtSize?.trim() || null;
    if (body.pantSize !== undefined) data.pantSize = body.pantSize?.trim() || null;
    if (body.shoeSize !== undefined) data.shoeSize = body.shoeSize?.trim() || null;
    if (body.dressSize !== undefined) data.dressSize = body.dressSize?.trim() || null;
    if (body.unionStatus !== undefined) data.unionStatus = body.unionStatus;
    if (body.website !== undefined) data.website = body.website?.trim() || null;
    if (body.imdbUrl !== undefined) data.imdbUrl = body.imdbUrl?.trim() || null;
    if (body.dietaryRestrictions !== undefined) data.dietaryRestrictions = body.dietaryRestrictions?.trim() || null;
    if (body.allergies !== undefined) data.allergies = body.allergies?.trim() || null;
    if (body.previousBrandWork !== undefined) data.previousBrandWork = body.previousBrandWork?.trim() || null;
    if (body.tags !== undefined) data.tags = body.tags?.trim() || null;
    if (body.rating !== undefined) data.rating = body.rating != null ? Number(body.rating) : null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.instagramHandle !== undefined) data.instagramHandle = body.instagramHandle?.trim() || null;
    if (body.tiktokHandle !== undefined) data.tiktokHandle = body.tiktokHandle?.trim() || null;
    if (body.youtubeHandle !== undefined) data.youtubeHandle = body.youtubeHandle?.trim() || null;
    if (body.xHandle !== undefined) data.xHandle = body.xHandle?.trim() || null;
    if (body.primaryPlatform !== undefined) data.primaryPlatform = body.primaryPlatform || null;
    if (body.engagementRate !== undefined) data.engagementRate = body.engagementRate != null ? Number(body.engagementRate) : null;
    if (body.contentNiche !== undefined) data.contentNiche = body.contentNiche?.trim() || null;
    if (body.audienceDemoSummary !== undefined) data.audienceDemoSummary = body.audienceDemoSummary?.trim() || null;
    if (body.contentStyle !== undefined) data.contentStyle = body.contentStyle?.trim() || null;
    if (body.preferredFormats !== undefined) data.preferredFormats = body.preferredFormats?.trim() || null;
    if (body.mediaKitUrl !== undefined) data.mediaKitUrl = body.mediaKitUrl?.trim() || null;
    if (body.hasOwnCrew !== undefined) data.hasOwnCrew = body.hasOwnCrew;
    if (body.contactId !== undefined) data.contactId = body.contactId || null;
    // Phase 2 directory split: tenants can publish their own cast to the
    // network (isShared=true) or keep them private. Verify ownership
    // the Prisma extension lets unique-key updates through unscoped, so
    // we must defend cross-tenant edits manually.
    if (body.isShared !== undefined) {
      const currentTenantId = getCurrentTenantId();
      if (currentTenantId && existing.tenantId !== currentTenantId) {
        return NextResponse.json(
          { error: "Cannot modify another tenant's cast member" },
          { status: 403 },
        );
      }
      data.isShared = Boolean(body.isShared);
    }

    if (body.followerCount !== undefined) {
      const followerCount = body.followerCount != null ? Number(body.followerCount) : null;
      data.followerCount = followerCount;
      // Re-suggest tier if followerCount changed, unless explicitly provided
      if (body.influencerTier !== undefined) {
        data.influencerTier = body.influencerTier;
      } else {
        data.influencerTier = suggestTierFromFollowers(followerCount);
      }
    } else if (body.influencerTier !== undefined) {
      data.influencerTier = body.influencerTier;
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.contact, body.contactId || null);
    if (deniedRelation) return deniedRelation;

    const castMember = await prisma.castMember.update({
      where: { id },
      data,
    });

    try {
      await logActivity({
        type: "updated",
        description: "Updated cast member",
        castMemberId: id,
      });
    } catch (activityError) {
      logError({ route: "PATCH /api/production/cast/[id] (activity)" }, activityError);
    }

    return NextResponse.json(castMember);
  } catch (error) {
    logError({ route: "PATCH /api/production/cast/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await context.params;

    const existing = await prisma.castMember.findFirst({
      where: { id },
      select: { id: true },
    });

    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Always soft-delete. Convergence on the canonical deletedAt pattern.
    await prisma.castMember.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    try {
      await logActivity({
        type: "updated",
        description: "Removed cast member",
        castMemberId: id,
        metadata: { action: "delete" },
      });
    } catch (activityError) {
      logError({ route: "DELETE /api/production/cast/[id] (activity)" }, activityError);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/cast/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);

import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import {
  getCurrentTenantId,
  getCurrentAccessibleProjectIds,
  requireTenant,
} from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { suggestTierFromFollowers } from "@/lib/cast-types";

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const tier = searchParams.get("tier");
    const platform = searchParams.get("platform");
    const unionStatus = searchParams.get("unionStatus");
    const archived = searchParams.get("archived");
    const scopeParam = searchParams.get("scope");

    const tenantId = getCurrentTenantId();
    const accessibleProjectIds = getCurrentAccessibleProjectIds();
    const isFieldProducer = accessibleProjectIds !== null;

    // Field producers only see their own tenant: network discovery is
    // an admin-tier capability. Force "mine" regardless of the URL param.
    const scope: "mine" | "network" =
      isFieldProducer
        ? "mine"
        : scopeParam === "network"
          ? "network"
          : "mine";

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const where: Record<string, any> = {};

    if (archived === "true") {
      where.deletedAt = { not: null };
    } else {
      where.deletedAt = null;
    }

    if (tier) where.influencerTier = tier;
    if (platform) where.primaryPlatform = platform;
    if (unionStatus) where.unionStatus = unionStatus;

    if (scope === "network" && tenantId) {
      // Network: only OTHER tenants' published cast.
      where.isShared = true;
      where.tenantId = { not: tenantId };
    } else if (tenantId) {
      // Mine: only this tenant's cast (the Prisma extension would also
      // include other tenants' isShared rows by default; pinning tenantId
      // narrows to just this tenant).
      where.tenantId = tenantId;
    }

    const castMembers = await prisma.castMember.findMany({
      where,
      include: {
        _count: { select: { projectCasts: true } },
      },
      orderBy: { updatedAt: "desc" },
    });

    return NextResponse.json(castMembers);
  } catch (error) {
    logError({ route: "GET /api/production/cast" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const body = await request.json();

    if (!body.name || typeof body.name !== "string" || !body.name.trim()) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach `data:` (the scoping extension never validates FKs there).
    const deniedContact = await assertRelationTenant(prisma.contact, body.contactId);
    if (deniedContact) return deniedContact;

    const followerCount = body.followerCount != null ? Number(body.followerCount) : null;
    const influencerTier = body.influencerTier ?? suggestTierFromFollowers(followerCount);

    const castMember = await prisma.castMember.create({
      data: {
        tenantId: requireTenant().tenantId,
        name: body.name.trim(),
        email: body.email?.trim() || null,
        phone: body.phone?.trim() || null,
        agentName: body.agentName?.trim() || null,
        agentEmail: body.agentEmail?.trim() || null,
        agentPhone: body.agentPhone?.trim() || null,
        managerName: body.managerName?.trim() || null,
        managerEmail: body.managerEmail?.trim() || null,
        managerPhone: body.managerPhone?.trim() || null,
        emergencyContactName: body.emergencyContactName?.trim() || null,
        emergencyContactPhone: body.emergencyContactPhone?.trim() || null,
        city: body.city?.trim() || null,
        state: body.state?.trim() || null,
        photoUrl: body.photoUrl?.trim() || null,
        height: body.height?.trim() || null,
        weight: body.weight?.trim() || null,
        shirtSize: body.shirtSize?.trim() || null,
        pantSize: body.pantSize?.trim() || null,
        shoeSize: body.shoeSize?.trim() || null,
        dressSize: body.dressSize?.trim() || null,
        unionStatus: body.unionStatus || "NON_UNION",
        website: body.website?.trim() || null,
        imdbUrl: body.imdbUrl?.trim() || null,
        dietaryRestrictions: body.dietaryRestrictions?.trim() || null,
        allergies: body.allergies?.trim() || null,
        previousBrandWork: body.previousBrandWork?.trim() || null,
        tags: body.tags?.trim() || null,
        rating: body.rating != null ? Number(body.rating) : null,
        notes: body.notes?.trim() || null,
        instagramHandle: body.instagramHandle?.trim() || null,
        tiktokHandle: body.tiktokHandle?.trim() || null,
        youtubeHandle: body.youtubeHandle?.trim() || null,
        xHandle: body.xHandle?.trim() || null,
        primaryPlatform: body.primaryPlatform || null,
        followerCount,
        engagementRate: body.engagementRate != null ? Number(body.engagementRate) : null,
        contentNiche: body.contentNiche?.trim() || null,
        audienceDemoSummary: body.audienceDemoSummary?.trim() || null,
        contentStyle: body.contentStyle?.trim() || null,
        preferredFormats: body.preferredFormats?.trim() || null,
        mediaKitUrl: body.mediaKitUrl?.trim() || null,
        hasOwnCrew: body.hasOwnCrew ?? false,
        influencerTier,
        contactId: body.contactId || null,
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Added cast member "${castMember.name}"`,
        castMemberId: castMember.id,
      });
    } catch (activityError) {
      logError({ route: "POST /api/production/cast (activity)" }, activityError);
    }

    return NextResponse.json(castMember, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/cast" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

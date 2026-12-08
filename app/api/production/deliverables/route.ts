import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const projectId = searchParams.get("projectId");
    const status = searchParams.get("status");
    const platform = searchParams.get("platform");
    const castMemberId = searchParams.get("castMemberId");

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const where: Record<string, any> = {};

    if (status) where.status = status;
    if (platform) where.platform = platform;

    // Nested filters through projectCast relation
    if (projectId || castMemberId) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const projectCastWhere: Record<string, any> = {};
      if (projectId) projectCastWhere.projectId = projectId;
      if (castMemberId) projectCastWhere.castMemberId = castMemberId;
      where.projectCast = projectCastWhere;
    }

    const deliverables = await prisma.influencerDeliverable.findMany({
      where,
      include: {
        projectCast: {
          include: {
            castMember: {
              select: {
                id: true,
                name: true,
                instagramHandle: true,
                influencerTier: true,
              },
            },
            project: {
              select: {
                id: true,
                // PE seam: donor Project.title is Project.name here (module 3).
                name: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    // PE seam: donor Project.title re-exposed at the boundary.
    return NextResponse.json(
      deliverables.map((d) => ({
        ...d,
        projectCast: {
          ...d.projectCast,
          project: { id: d.projectCast.project.id, title: d.projectCast.project.name },
        },
      })),
    );
  } catch (error) {
    logError({ route: "GET /api/production/deliverables" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const body = await request.json();

    if (!body.projectCastId || typeof body.projectCastId !== "string") {
      return NextResponse.json({ error: "projectCastId is required" }, { status: 400 });
    }
    if (!body.platform || typeof body.platform !== "string") {
      return NextResponse.json({ error: "platform is required" }, { status: 400 });
    }
    if (!body.format || typeof body.format !== "string") {
      return NextResponse.json({ error: "format is required" }, { status: 400 });
    }

    // Load parent ProjectCast for content brief cascade
    const projectCast = await prisma.projectCast.findFirst({
      where: { id: body.projectCastId },
    });

    if (!projectCast) {
      return NextResponse.json({ error: "ProjectCast not found" }, { status: 400 });
    }

    // Content brief cascade: use request body value if provided, otherwise fall back to ProjectCast
    const talkingPoints =
      body.talkingPoints !== undefined ? body.talkingPoints : projectCast.talkingPoints;
    const prohibitedClaims =
      body.prohibitedClaims !== undefined ? body.prohibitedClaims : projectCast.prohibitedClaims;
    const requiredHashtags =
      body.requiredHashtags !== undefined ? body.requiredHashtags : projectCast.requiredHashtags;
    const requiredTags =
      body.requiredTags !== undefined ? body.requiredTags : projectCast.requiredTags;

    const deliverable = await prisma.influencerDeliverable.create({
      data: {
        tenantId: projectCast.tenantId,
        projectCastId: body.projectCastId,
        platform: body.platform,
        format: body.format,
        description: body.description?.trim() || null,
        durationSpec: body.durationSpec?.trim() || null,
        aspectRatio: body.aspectRatio?.trim() || null,
        talkingPoints: talkingPoints ?? null,
        prohibitedClaims: prohibitedClaims ?? null,
        requiredHashtags: requiredHashtags ?? null,
        requiredTags: requiredTags ?? null,
        requiredDisclosure: body.requiredDisclosure?.trim() || null,
        ctaText: body.ctaText?.trim() || null,
        promoCode: body.promoCode?.trim() || null,
        utmLink: body.utmLink?.trim() || null,
        draftDueDate: body.draftDueDate ? new Date(body.draftDueDate) : null,
        goLiveDate: body.goLiveDate ? new Date(body.goLiveDate) : null,
        embargoDate: body.embargoDate ? new Date(body.embargoDate) : null,
        notes: body.notes?.trim() || null,
      },
      include: {
        projectCast: {
          include: {
            castMember: {
              select: {
                id: true,
                name: true,
                instagramHandle: true,
                influencerTier: true,
              },
            },
            project: {
              select: {
                id: true,
                // PE seam: donor Project.title is Project.name here (module 3).
                name: true,
              },
            },
          },
        },
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Created deliverable "${deliverable.platform} ${deliverable.format}"`,
        projectId: projectCast.projectId,
      });
    } catch (activityError) {
      logError({ route: "POST /api/production/deliverables (activity)" }, activityError);
    }

    // PE seam: donor Project.title re-exposed at the boundary.
    return NextResponse.json(
      {
        ...deliverable,
        projectCast: {
          ...deliverable.projectCast,
          project: {
            id: deliverable.projectCast.project.id,
            title: deliverable.projectCast.project.name,
          },
        },
      },
      { status: 201 },
    );
  } catch (error) {
    logError({ route: "POST /api/production/deliverables" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

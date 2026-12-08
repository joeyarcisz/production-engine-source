import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";

async function GET_inner(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await context.params;

    const deliverable = await prisma.influencerDeliverable.findFirst({
      where: { id },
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

    if (!deliverable) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // PE seam: donor Project.title re-exposed at the boundary.
    return NextResponse.json({
      ...deliverable,
      projectCast: {
        ...deliverable.projectCast,
        project: {
          id: deliverable.projectCast.project.id,
          title: deliverable.projectCast.project.name,
        },
      },
    });
  } catch (error) {
    logError({ route: "GET /api/production/deliverables/[id]" }, error);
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

    const existing = await prisma.influencerDeliverable.findFirst({
      where: { id },
      include: { projectCast: { select: { projectId: true } } },
    });

    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: Record<string, any> = {};

    // Accept any field updates
    const scalarFields = [
      "platform",
      "format",
      "description",
      "durationSpec",
      "aspectRatio",
      "talkingPoints",
      "prohibitedClaims",
      "requiredHashtags",
      "requiredTags",
      "requiredDisclosure",
      "ctaText",
      "promoCode",
      "utmLink",
      "revisionNotes",
      "draftUrl",
      "captionDraft",
      "captionApproved",
      "captionApprovedBy",
      "contentApprovedBy",
      "postUrl",
      "complianceScreenshotUrl",
      "metricsScreenshotUrl",
      "notes",
    ];

    for (const field of scalarFields) {
      if (body[field] !== undefined) {
        data[field] = body[field];
      }
    }

    // Numeric fields: coerce to correct types to avoid Prisma type errors
    const intFields = [
      "reach",
      "impressions",
      "likes",
      "comments",
      "shares",
      "saves",
      "videoViews",
      "linkClicks",
      "promoCodeUses",
      "currentVersion",
      "revisionCount",
    ];
    const floatFields = ["videoCompletionRate"];

    for (const field of intFields) {
      if (field in body) data[field] = body[field] != null ? Number(body[field]) : null;
    }
    for (const field of floatFields) {
      if (field in body) data[field] = body[field] != null ? Number(body[field]) : null;
    }

    // Date fields
    const dateFields = [
      "draftDueDate",
      "goLiveDate",
      "embargoDate",
      "captionApprovedAt",
      "contentApprovedAt",
    ];
    for (const field of dateFields) {
      if (body[field] !== undefined) {
        data[field] = body[field] ? new Date(body[field]) : null;
      }
    }

    // postedAt: parse before status logic (needed for auto metrics)
    if (body.postedAt !== undefined) {
      data.postedAt = body.postedAt ? new Date(body.postedAt) : null;
    }

    // status with auto-logic
    if (body.status !== undefined) {
      data.status = body.status;

      // Auto metrics due date: when setting status to POSTED with a postedAt value
      if (body.status === "POSTED") {
        const postedAt = data.postedAt ?? existing.postedAt;
        if (postedAt) {
          if (body.metricsDueDate !== undefined) {
            // Explicit override wins
            data.metricsDueDate = body.metricsDueDate ? new Date(body.metricsDueDate) : null;
          } else {
            // Auto-calculate: postedAt + 14 days
            const auto = new Date(postedAt);
            auto.setDate(auto.getDate() + 14);
            data.metricsDueDate = auto;
          }
        } else if (body.metricsDueDate !== undefined) {
          data.metricsDueDate = body.metricsDueDate ? new Date(body.metricsDueDate) : null;
        }
      } else if (body.metricsDueDate !== undefined) {
        data.metricsDueDate = body.metricsDueDate ? new Date(body.metricsDueDate) : null;
      }

      // Version bump: when status changes to REVISED
      if (body.status === "REVISED") {
        data.currentVersion = existing.currentVersion + 1;
        data.revisionCount = existing.revisionCount + 1;
      }
    } else if (body.metricsDueDate !== undefined) {
      data.metricsDueDate = body.metricsDueDate ? new Date(body.metricsDueDate) : null;
    }

    const deliverable = await prisma.influencerDeliverable.update({
      where: { id },
      data,
    });

    try {
      await logActivity({
        type: "updated",
        description: "Updated deliverable",
        projectId: existing.projectCast.projectId,
      });
    } catch (activityError) {
      logError({ route: "PATCH /api/production/deliverables/[id] (activity)" }, activityError);
    }

    return NextResponse.json(deliverable);
  } catch (error) {
    logError({ route: "PATCH /api/production/deliverables/[id]" }, error);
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

    const existing = await prisma.influencerDeliverable.findFirst({
      where: { id },
      include: { projectCast: { select: { projectId: true } } },
    });

    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.influencerDeliverable.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: "Deleted deliverable",
        projectId: existing.projectCast.projectId,
        metadata: { action: "delete" },
      });
    } catch (activityError) {
      logError({ route: "DELETE /api/production/deliverables/[id] (activity)" }, activityError);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/deliverables/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);

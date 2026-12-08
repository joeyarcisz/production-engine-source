import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import type { DeliverableReviewSummary } from "@/lib/deliverable-attention";
import { reviewLinkState } from "@/lib/review-space";
import { createDeliverable } from "@/lib/services/deliverables";
import { ServiceError } from "@/lib/services/common";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    const deliverables = await prisma.deliverable.findMany({
      where: { projectId: id },
      orderBy: { sortOrder: "asc" },
      include: {
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: {
            versionNumber: true,
            decision: true,
            createdAt: true,
            _count: { select: { notes: { where: { parentId: null, resolvedAt: null } } } },
          },
        },
        reviewLinks: { select: { publishedAt: true, expiresAt: true, revokedAt: true } },
      },
    });

    // Fold each deliverable's review room down to the summary the list needs.
    const withReview = deliverables.map(({ versions, reviewLinks, ...rest }) => {
      const v = versions[0];
      const review: DeliverableReviewSummary = {
        latestVersion: v?.versionNumber ?? null,
        latestDecision: v?.decision ?? null,
        latestUploadedAt: v?.createdAt.toISOString() ?? null,
        openNotes: v?._count.notes ?? 0,
        hasLiveLink: reviewLinks.some((l) => reviewLinkState(l) === "live"),
        inPortal: rest.clientVisible,
      };
      return { ...rest, review };
    });

    return NextResponse.json(withReview);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/deliverables" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    // The shared write path (lib/services/deliverables.ts): a live project,
    // then the body, then the row at the end of the list.
    const deliverable = await createDeliverable({
      projectId: id,
      buildData: async () => {
        const body = await request.json();

        if (!body.title?.trim()) {
          throw new ServiceError("invalid", 400, "title is required");
        }

        return {
          title: body.title.trim(),
          description: body.description?.trim() || null,
          format: body.format?.trim() || null,
          duration: body.duration?.trim() || null,
          platform: body.platform?.trim() || null,
          status: body.status || "NOT_STARTED",
          deliverySpecs: body.deliverySpecs || null,
          dueDate: body.dueDate ? new Date(body.dueDate) : null,
          deliveredAt: body.deliveredAt ? new Date(body.deliveredAt) : null,
          notes: body.notes?.trim() || null,
          externalUrl: body.externalUrl?.trim() || null,
          clientVisible: body.clientVisible === true,
          // Null or absent: appended to the end of the list.
          sortOrder: body.sortOrder,
        };
      },
    });

    return NextResponse.json(deliverable, { status: 201 });
  } catch (error) {
    if (error instanceof ServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    logError({ route: "POST /api/production/projects/[id]/deliverables" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

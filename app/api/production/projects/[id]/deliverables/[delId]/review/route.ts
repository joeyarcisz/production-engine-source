// Review space: load a deliverable's versions, notes, and review links for
// the team surface. Mirrors the canonical GET shape in
// app/api/production/projects/[id]/crew/availability/route.ts.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, assertProjectTenant, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { loadReview, ReviewSpaceError } from "@/lib/review-space-server";
import { reviewLinkState } from "@/lib/review-space";
import { logError } from "@/lib/logger";

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; delId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const adminUser = await getSessionUserFromRequest();
  if (!adminUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id, delId: deliverableId } = await params;

    const ownershipError = await assertProjectTenant(id, adminUser.tenantId);
    if (ownershipError) return ownershipError;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: deliverableId, projectId: id },
      select: { id: true },
    });
    if (!deliverable) {
      return NextResponse.json({ error: "Deliverable not found" }, { status: 404 });
    }

    const review = await loadReview(deliverableId, { includeInternal: true });

    const linkRows = await prisma.reviewLink.findMany({
      where: { deliverableId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        tenantId: true,
        deliverableId: true,
        token: true,
        label: true,
        allowComments: true,
        allowDownload: true,
        publishedAt: true,
        expiresAt: true,
        revokedAt: true,
        viewCount: true,
        lastViewedAt: true,
        createdByUserId: true,
        createdAt: true,
        passphraseHash: true,
      },
    });

    const links = linkRows.map(({ passphraseHash, ...link }) => ({
      ...link,
      hasPassphrase: Boolean(passphraseHash),
      state: reviewLinkState(link),
    }));

    return NextResponse.json(
      { ...review, links },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    if (error instanceof ReviewSpaceError) {
      if (error.code === "not_found") {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
    }
    logError({ route: "GET /api/production/projects/[id]/deliverables/[delId]/review" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);

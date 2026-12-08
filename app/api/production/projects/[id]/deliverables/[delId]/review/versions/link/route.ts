// Review space: add a cut that lives on Vimeo, YouTube or another https page.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, assertProjectTenant, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { createLinkVersion, ReviewSpaceError } from "@/lib/review-space-server";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; delId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const user = await getSessionUserFromRequest();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id, delId: deliverableId } = await params;

    const ownershipError = await assertProjectTenant(id, user.tenantId);
    if (ownershipError) return ownershipError;

    const closedRefusal = await refuseIfProjectClosed(id, "add a cut");
    if (closedRefusal) return closedRefusal;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: deliverableId, projectId: id },
      select: { id: true },
    });
    if (!deliverable) {
      return NextResponse.json({ error: "Deliverable not found" }, { status: 404 });
    }

    const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
    const url = body?.url;
    if (typeof url !== "string" || !url.trim()) {
      return NextResponse.json({ error: "Paste an https link to the cut." }, { status: 400 });
    }

    const version = await createLinkVersion({
      deliverableId,
      url,
      uploadedByUserId: user.id,
      uploadedByName: user.name || "Producer",
    });

    return NextResponse.json({ id: version.id, versionNumber: version.versionNumber }, { status: 201 });
  } catch (error) {
    if (error instanceof ReviewSpaceError && error.code === "bad_link") {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    logError(
      { route: "POST /api/production/projects/[id]/deliverables/[delId]/review/versions/link" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);

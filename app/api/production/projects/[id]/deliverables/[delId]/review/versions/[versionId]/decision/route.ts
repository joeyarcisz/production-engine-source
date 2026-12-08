// Review space: approve or send back the newest version.
import { releaseMilestonesForDeliverable } from "@/lib/billing-milestone-release";
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, assertProjectTenant, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { decideVersion, ReviewSpaceError } from "@/lib/review-space-server";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const DECISIONS = ["APPROVED", "REVISION_REQUESTED"] as const;
type Decision = (typeof DECISIONS)[number];

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; delId: string; versionId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const user = await getSessionUserFromRequest();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id, delId: deliverableId, versionId } = await params;

    const ownershipError = await assertProjectTenant(id, user.tenantId);
    if (ownershipError) return ownershipError;

    const closedRefusal = await refuseIfProjectClosed(id, "record a decision");
    if (closedRefusal) return closedRefusal;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: deliverableId, projectId: id },
      select: { id: true },
    });
    if (!deliverable) {
      return NextResponse.json({ error: "Deliverable not found" }, { status: 404 });
    }

    const version = await prisma.deliverableVersion.findFirst({
      where: { id: versionId, deliverableId },
      select: { id: true },
    });
    if (!version) {
      return NextResponse.json({ error: "Version not found" }, { status: 404 });
    }

    const body = (await request.json().catch(() => null)) as { decision?: unknown } | null;
    const decision = body?.decision;
    if (typeof decision !== "string" || !(DECISIONS as readonly string[]).includes(decision)) {
      return NextResponse.json(
        { error: "decision must be APPROVED or REVISION_REQUESTED." },
        { status: 400 },
      );
    }

    const decided = await decideVersion(versionId, decision as Decision, user.name || "Producer");
    // An approval can complete a billing milestone: draft only, never throws.
    const released =
      decision === "APPROVED"
        ? await releaseMilestonesForDeliverable(deliverableId, user.name || "Producer")
        : [];
    return NextResponse.json({ ...decided, released });
  } catch (error) {
    if (error instanceof ReviewSpaceError) {
      if (error.code === "not_found") {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
      if (error.code === "stale_version") {
        return NextResponse.json(
          { error: "Only the newest version can be approved or sent back." },
          { status: 409 },
        );
      }
    }
    logError(
      { route: "POST /api/production/projects/[id]/deliverables/[delId]/review/versions/[versionId]/decision" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);

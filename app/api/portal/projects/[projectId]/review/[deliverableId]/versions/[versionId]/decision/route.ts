/**
 * A portal client's approve / request-changes call on a version. 409 if the
 * version is no longer the newest one, same rule decideVersion enforces for
 * the team and public routes. An approval can complete a billing milestone;
 * that never reaches the client's response, only the producer's notification.
 */
import { NextResponse } from "next/server";
import { withPortalRoute } from "@/lib/portal-route";
import { openPortalReview, findPortalVersion } from "@/lib/portal-review";
import { decideVersion, ReviewSpaceError } from "@/lib/review-space-server";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { releaseMilestonesForDeliverable } from "@/lib/billing-milestone-release";
import { requireTenant } from "@/lib/tenant-context";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

const DECISIONS = ["APPROVED", "REVISION_REQUESTED"] as const;

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string; deliverableId: string; versionId: string }> },
) {
  const { projectId, deliverableId, versionId } = await params;
  const gate = await openPortalReview(projectId, deliverableId);
  if (!gate.ok) return gate.response;

  const version = await findPortalVersion(deliverableId, versionId);
  if (!version) {
    return NextResponse.json({ error: "Version not found" }, { status: 404 });
  }

  const closedRefusal = await refuseIfProjectClosed(projectId, "decide on a cut");
  if (closedRefusal) return closedRefusal;

  const body = await request.json().catch(() => ({}));
  const decision = (body as { decision?: unknown })?.decision;
  if (!DECISIONS.includes(decision as (typeof DECISIONS)[number])) {
    return NextResponse.json({ error: "Send a valid decision." }, { status: 400 });
  }

  try {
    await decideVersion(version.id, decision as "APPROVED" | "REVISION_REQUESTED", gate.clientName);

    // An approval can complete a billing milestone: draft only, never throws,
    // and nothing about it is returned to the client.
    if (decision === "APPROVED") await releaseMilestonesForDeliverable(deliverableId, gate.clientName);

    await prisma.portalNotification.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId,
        type: decision === "APPROVED" ? "review_approved" : "revision_requested",
        message:
          decision === "APPROVED"
            ? `${gate.clientName} approved ${gate.deliverable.title}`
            : `${gate.clientName} requested revision on ${gate.deliverable.title}`,
        forAdmin: true,
      },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ReviewSpaceError) {
      if (error.code === "stale_version") {
        return NextResponse.json(
          { error: "Only the newest version can be approved or sent back." },
          { status: 409 },
        );
      }
      if (error.code === "not_found") {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
    }
    logError(
      { route: "POST /api/portal/projects/[projectId]/review/[deliverableId]/versions/[versionId]/decision" },
      error,
    );
    return NextResponse.json(
      { error: "Something went wrong on our end. Please try again." },
      { status: 500 },
    );
  }
}

export const POST = withPortalRoute(POST_inner);

/**
 * A portal client's note on a version. Stamped CLIENT with the name from the
 * client's own session, and it can never be marked internal
 * (parseReviewNoteInput's allowInternal: false already enforces that).
 * Refused once the project is wrap-closed.
 */
import { NextResponse } from "next/server";
import { withPortalRoute } from "@/lib/portal-route";
import { openPortalReview, findPortalVersion } from "@/lib/portal-review";
import { addNote, ReviewSpaceError } from "@/lib/review-space-server";
import { parseReviewNoteInput } from "@/lib/review-space";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";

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

  const closedRefusal = await refuseIfProjectClosed(projectId, "add a review note");
  if (closedRefusal) return closedRefusal;

  const body = await request.json().catch(() => ({}));
  const parsed = parseReviewNoteInput(body, { durationMs: version.durationMs, allowInternal: false });
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const note = await addNote(version.id, parsed.note, { kind: "CLIENT", name: gate.clientName });
    // The producer hears about it the same way the screening route tells them.
    await prisma.portalNotification.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId,
        type: "review_feedback",
        message: `${gate.clientName} left feedback on ${gate.deliverable.title}`,
        forAdmin: true,
      },
    });
    return NextResponse.json(note, { status: 201 });
  } catch (error) {
    if (error instanceof ReviewSpaceError && error.code === "bad_parent") {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    logError(
      { route: "POST /api/portal/projects/[projectId]/review/[deliverableId]/versions/[versionId]/notes" },
      error,
    );
    return NextResponse.json(
      { error: "Something went wrong on our end. Please try again." },
      { status: 500 },
    );
  }
}

export const POST = withPortalRoute(POST_inner);

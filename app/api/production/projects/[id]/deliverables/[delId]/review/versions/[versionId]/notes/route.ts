// Review space: add a team note (top-level or reply) to a version.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, assertProjectTenant, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { addNote, ReviewSpaceError } from "@/lib/review-space-server";
import { parseReviewNoteInput } from "@/lib/review-space";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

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

    const closedRefusal = await refuseIfProjectClosed(id, "add a review note");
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
      select: { id: true, durationMs: true },
    });
    if (!version) {
      return NextResponse.json({ error: "Version not found" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const parsed = parseReviewNoteInput(body, { durationMs: version.durationMs, allowInternal: true });
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const note = await addNote(versionId, parsed.note, {
      kind: "TEAM",
      name: user.name || "Producer",
      userId: user.id,
    });

    return NextResponse.json(note, { status: 201 });
  } catch (error) {
    if (error instanceof ReviewSpaceError) {
      if (error.code === "not_found") {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
      if (error.code === "bad_parent") {
        return NextResponse.json({ error: "That note cannot be replied to." }, { status: 400 });
      }
    }
    logError(
      { route: "POST /api/production/projects/[id]/deliverables/[delId]/review/versions/[versionId]/notes" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);

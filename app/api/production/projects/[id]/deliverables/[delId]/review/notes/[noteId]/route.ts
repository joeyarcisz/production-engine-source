// Review space: resolve/unresolve or edit a note's body (PATCH), or delete it
// (DELETE, cascading its replies).
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, assertProjectTenant, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { setNoteResolved, ReviewSpaceError } from "@/lib/review-space-server";
import { REVIEW_NOTE_MAX_LENGTH } from "@/lib/review-space";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function loadNoteInDeliverable(deliverableId: string, noteId: string) {
  const note = await prisma.reviewNote.findFirst({
    where: { id: noteId, deliverableVersion: { deliverableId } },
    select: { id: true, authorUserId: true },
  });
  return note;
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; delId: string; noteId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const user = await getSessionUserFromRequest();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id, delId: deliverableId, noteId } = await params;

    const ownershipError = await assertProjectTenant(id, user.tenantId);
    if (ownershipError) return ownershipError;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: deliverableId, projectId: id },
      select: { id: true },
    });
    if (!deliverable) {
      return NextResponse.json({ error: "Deliverable not found" }, { status: 404 });
    }

    const note = await loadNoteInDeliverable(deliverableId, noteId);
    if (!note) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(id, "edit a review note");
    if (closedRefusal) return closedRefusal;

    const body = (await request.json().catch(() => null)) as { resolved?: unknown; body?: unknown } | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Send the update as JSON." }, { status: 400 });
    }

    if (typeof body.resolved === "boolean") {
      const updated = await setNoteResolved(noteId, body.resolved, user.name || "Producer");
      return NextResponse.json(updated);
    }

    if (typeof body.body === "string") {
      const text = body.body.trim();
      if (!text || text.length > REVIEW_NOTE_MAX_LENGTH) {
        return NextResponse.json(
          { error: `Keep a note under ${REVIEW_NOTE_MAX_LENGTH} characters.` },
          { status: 400 },
        );
      }
      if (note.authorUserId !== user.id) {
        return NextResponse.json({ error: "Only the author can edit this note." }, { status: 403 });
      }
      const updated = await prisma.reviewNote.update({ where: { id: noteId }, data: { body: text } });
      return NextResponse.json(updated);
    }

    return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  } catch (error) {
    if (error instanceof ReviewSpaceError) {
      if (error.code === "not_found") {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
      if (error.code === "bad_parent") {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
    }
    logError(
      { route: "PATCH /api/production/projects/[id]/deliverables/[delId]/review/notes/[noteId]" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; delId: string; noteId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const user = await getSessionUserFromRequest();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id, delId: deliverableId, noteId } = await params;

    const ownershipError = await assertProjectTenant(id, user.tenantId);
    if (ownershipError) return ownershipError;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: deliverableId, projectId: id },
      select: { id: true },
    });
    if (!deliverable) {
      return NextResponse.json({ error: "Deliverable not found" }, { status: 404 });
    }

    const note = await loadNoteInDeliverable(deliverableId, noteId);
    if (!note) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(id, "delete a review note");
    if (closedRefusal) return closedRefusal;

    // Replies carry a FK back to their parent; the schema cascades on delete,
    // same as a top-level note dropping its thread.
    await prisma.reviewNote.delete({ where: { id: noteId } });

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError(
      { route: "DELETE /api/production/projects/[id]/deliverables/[delId]/review/notes/[noteId]" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);

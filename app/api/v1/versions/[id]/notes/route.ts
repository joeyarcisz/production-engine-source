import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { DEFAULT_LIMIT, LIST_ORDER, afterCursor, page } from "@/lib/api-v1/pagination";
import { reviewNoteSelect, serializeReviewNote } from "@/lib/api-v1/serialize";
import { requireVersionId, requireWritableVersion } from "@/lib/api-v1/lookups";
import { ApiV1Error, invalidParameter } from "@/lib/api-v1/errors";
import { addNote, ReviewSpaceError } from "@/lib/review-space-server";
import { parseReviewNoteInput } from "@/lib/review-space";
import { logActorActivity } from "@/lib/services/common";

export const dynamic = "force-dynamic";

/** GET /api/v1/versions/{id}/notes: internal team notes, and replies to them, are never returned. */
export const GET = apiV1Route("listVersionNotes", async ({ params, query }) => {
  const parentId = await requireVersionId(params.id);
  const limit = query.limit ?? DEFAULT_LIMIT;
  const rows = await prisma.reviewNote.findMany({
    where: { deliverableVersionId: parentId, internal: false, ...afterCursor(query.cursor ?? null) },
    orderBy: LIST_ORDER,
    take: limit + 1,
    select: reviewNoteSelect,
  });
  return page(rows, limit, serializeReviewNote);
});

/**
 * POST /api/v1/versions/{id}/notes: a review note through addNote, the code
 * behind the review room. Never internal: the body cannot ask for it, and a
 * reply can only go to a top-level, client-visible note on the same version.
 */
export const POST = apiV1Route("createVersionNote", async ({ params, body, actor }) => {
  const version = await requireWritableVersion(params.id);
  const parentId = body.parent_id ?? null;
  if (parentId) {
    const parent = await prisma.reviewNote.findFirst({
      where: { id: parentId, deliverableVersionId: version.id, internal: false },
      select: { parentId: true },
    });
    if (!parent) throw new ApiV1Error("not_found", "not_found", 404, "No note with that parent_id on this version.", "parent_id");
    if (parent.parentId) throw invalidParameter("parent_id", "Reply to the top-level note; a reply cannot have replies.");
  }
  const parsed = parseReviewNoteInput(
    { body: body.body, timeMs: body.time_ms ?? null, endTimeMs: body.end_time_ms ?? null, parentId },
    { durationMs: version.durationMs, allowInternal: false },
  );
  if (!parsed.ok) throw invalidParameter(/range|timecode/i.test(parsed.error) ? "time_ms" : "body", parsed.error);
  let note;
  try {
    note = await addNote(version.id, parsed.note, { kind: body.author_kind, name: body.author_name });
  } catch (error) {
    if (error instanceof ReviewSpaceError && error.code === "bad_parent") throw invalidParameter("parent_id", error.message);
    throw error;
  }
  await logActorActivity(actor!, {
    type: "created",
    description: parentId ? `Replied to a review note as ${body.author_name}` : `Added a review note as ${body.author_name}`,
    projectId: version.projectId,
    metadata: { action: "review_note_created", deliverableId: version.deliverableId, versionId: version.id, noteId: note.id },
  });
  return serializeReviewNote(await prisma.reviewNote.findFirstOrThrow({ where: { id: note.id }, select: reviewNoteSelect }));
});

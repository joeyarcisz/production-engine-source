/**
 * A public reviewer's note on a version. 403 unless the link allows comments;
 * the note is stamped CLIENT, carries the reviewer's typed name, and cannot
 * be marked internal (parseReviewNoteInput's allowInternal: false already
 * enforces that; passing it here keeps the public route explicit about it).
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { addNote, ReviewSpaceError } from "@/lib/review-space-server";
import { parseReviewNoteInput } from "@/lib/review-space";
import { openReviewLink } from "@/lib/review-public";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string; versionId: string }> },
) {
  const { token, versionId } = await params;
  const gate = await openReviewLink(token, request);
  if (!gate.ok) return gate.response;
  const { link } = gate;

  if (!link.allowComments) {
    return NextResponse.json({ error: "Notes are not allowed on this link." }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const authorName = typeof body?.authorName === "string" ? body.authorName.trim() : "";
  if (!authorName || authorName.length > 80) {
    return NextResponse.json({ error: "Enter your name (1 to 80 characters)." }, { status: 400 });
  }

  return withTenant({ tenantId: link.tenantId }, async () => {
    const version = await prisma.deliverableVersion.findFirst({
      where: { id: versionId, deliverableId: link.deliverableId },
      select: { id: true, durationMs: true },
    });
    if (!version) {
      return NextResponse.json({ error: "Version not found" }, { status: 404 });
    }

    const parsed = parseReviewNoteInput(body, { durationMs: version.durationMs, allowInternal: false });
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    try {
      const note = await addNote(version.id, parsed.note, {
        kind: "CLIENT",
        name: authorName,
        reviewLinkId: link.id,
      });
      return NextResponse.json(note, { status: 201 });
    } catch (err) {
      if (err instanceof ReviewSpaceError && err.code === "bad_parent") {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      throw err;
    }
  });
}

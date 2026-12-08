/**
 * A public reviewer's approve / request-changes call on a version. 403 unless
 * the link allows comments (the same permission that gates leaving a note),
 * and 409 if the version is no longer the newest one, same rule decideVersion
 * enforces for the team route.
 */
import { releaseMilestonesForDeliverable } from "@/lib/billing-milestone-release";
import { NextResponse } from "next/server";
import { withTenant } from "@/lib/tenant-context";
import { decideVersion, ReviewSpaceError } from "@/lib/review-space-server";
import { openReviewLink } from "@/lib/review-public";

const DECISIONS = ["APPROVED", "REVISION_REQUESTED"] as const;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string; versionId: string }> },
) {
  const { token, versionId } = await params;
  const gate = await openReviewLink(token, request);
  if (!gate.ok) return gate.response;
  const { link } = gate;

  if (!link.allowComments) {
    return NextResponse.json({ error: "Decisions are not allowed on this link." }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const decision = body?.decision;
  const authorName = typeof body?.authorName === "string" ? body.authorName.trim() : "";
  if (!DECISIONS.includes(decision)) {
    return NextResponse.json({ error: "Send a valid decision." }, { status: 400 });
  }
  if (!authorName || authorName.length > 80) {
    return NextResponse.json({ error: "Enter your name (1 to 80 characters)." }, { status: 400 });
  }

  return withTenant({ tenantId: link.tenantId }, async () => {
    try {
      const decided = await decideVersion(versionId, decision, authorName);
      // An approval can complete a billing milestone. That only ever drafts an
      // invoice for the producer, it never throws, and the reviewer is told
      // nothing about it: this response carries the decision and no more.
      if (decision === "APPROVED") await releaseMilestonesForDeliverable(decided.deliverableId, authorName);
      return NextResponse.json(decided);
    } catch (err) {
      if (err instanceof ReviewSpaceError) {
        if (err.code === "stale_version") {
          return NextResponse.json(
            { error: "Only the newest version can be approved or sent back." },
            { status: 409 },
          );
        }
        if (err.code === "not_found") {
          return NextResponse.json({ error: err.message }, { status: 404 });
        }
      }
      throw err;
    }
  });
}

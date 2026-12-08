/**
 * A portal client's read of a deliverable's review room: every version, its
 * decision, and the notes visible to a client (never the internal ones).
 * Mirrors the team and public review rooms, minus the internal note filter
 * those two leave to their own callers.
 */
import { NextResponse } from "next/server";
import { withPortalRoute } from "@/lib/portal-route";
import { openPortalReview } from "@/lib/portal-review";
import { loadReview } from "@/lib/review-space-server";

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ projectId: string; deliverableId: string }> },
) {
  const { projectId, deliverableId } = await params;
  const gate = await openPortalReview(projectId, deliverableId);
  if (!gate.ok) return gate.response;

  return NextResponse.json({ review: await loadReview(deliverableId, { includeInternal: false }) });
}

export const GET = withPortalRoute(GET_inner);

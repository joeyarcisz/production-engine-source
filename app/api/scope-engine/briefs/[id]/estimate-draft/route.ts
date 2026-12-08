/**
 * Blocking scope packet plus estimate for one brief.
 *
 * POST /api/scope-engine/briefs/[id]/estimate-draft
 *
 * Awaits the whole run and returns the result. The intake chain no longer uses
 * this: it posts to ./start instead, so the producer lands on the brief
 * workspace rather than waiting out two model calls. Kept for a caller that
 * genuinely wants the answer in the response.
 */
export const maxDuration = 300;

import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { creditExhaustionResponse } from "@/lib/ai-stream-error";
import {
  resetBriefAfterFailedEstimateDraft,
  runEstimateDraft,
  ScopePacketScenarioMissingError,
} from "@/lib/project-engine/estimate-draft-run";
import { refuseIfBriefProjectClosed } from "@/lib/wrap-access";

const ROUTE = "POST /api/scope-engine/briefs/[id]/estimate-draft";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;
  const { id: briefId } = await params;

  // Before the try: its catch resets the brief after a failed run, a write.
  const closedRefusal = await refuseIfBriefProjectClosed(briefId, "draft an estimate");
  if (closedRefusal) return closedRefusal;

  try {
    return NextResponse.json(await runEstimateDraft({ briefId, user }));
  } catch (error) {
    if (error instanceof ScopePacketScenarioMissingError) {
      await resetBriefAfterFailedEstimateDraft(briefId, ROUTE);
      return NextResponse.json({ error: error.message }, { status: 502 });
    }

    logError({ route: ROUTE }, error);
    await resetBriefAfterFailedEstimateDraft(briefId, ROUTE);

    const notFound =
      error instanceof Error && error.name === "BriefNotFoundError";
    // PE seam: an exhausted gateway credit is its own answer, not a generic
    // 500. Kept from PE's inline version, which the donor module replaces.
    if (!notFound) {
      const creditResponse = creditExhaustionResponse(error, "operator");
      if (creditResponse) return creditResponse;
    }
    return NextResponse.json(
      {
        error: notFound
          ? "Brief not found"
          : "The estimate draft could not be built. Try again in a moment.",
      },
      { status: notFound ? 404 : 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

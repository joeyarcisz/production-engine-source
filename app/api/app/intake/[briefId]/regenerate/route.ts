/**
 * Regenerate a brief's scope read (Phase 5 wire). Appends snapshot version
 * N+1 and supersedes the prior one (stale marker: SUPERSEDED + forward FK);
 * history is never overwritten. Session seam, write-gated.
 */
export const maxDuration = 300;

import { withAppTenant, NoSessionError } from "@/lib/app-auth";
import { requireSection } from "@/lib/section-access";
import { TenantNotWritableError } from "@/lib/billing/enforcement";
import { regenerateScope } from "@/lib/intake/pipeline";
import { logError } from "@/lib/logger";
import { creditExhaustionResponse } from "@/lib/ai-stream-error";
import { refuseIfBriefProjectClosed } from "@/lib/wrap-access";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ briefId: string }> }
) {
  // This route enters the tenant scope through withAppTenant, not the
  // withTenantRoute wrapper that derives the section from the URL, so it
  // declares the section itself. scripts/check-section-permissions.ts
  // fails the build if a route in a gated tree has neither, and if the
  // section named here disagrees with the one the URL resolves to.
  //
  // `estimates`, same as POST /api/app/intake: regeneration re-runs the same
  // priced generation and appends the next snapshot version.
  const denied = await requireSection("estimates");
  if (denied) return denied;
  try {
    const { briefId } = await params;
    if (!briefId) return Response.json({ error: "Brief id is required" }, { status: 400 });

    return await withAppTenant(async () => {
      const closedRefusal = await refuseIfBriefProjectClosed(briefId, "regenerate its scope");
      if (closedRefusal) return closedRefusal;

      const result = await regenerateScope(briefId);
      return Response.json(result, { status: 201 });
    }, { write: true });
  } catch (error) {
    if (error instanceof NoSessionError) {
      return Response.json({ error: error.message }, { status: error.httpStatus });
    }
    if (error instanceof TenantNotWritableError) {
      return Response.json({ error: error.message }, { status: error.httpStatus });
    }
    if (error instanceof Error && /not found in this workspace/.test(error.message)) {
      return Response.json({ error: error.message }, { status: 404 });
    }
    const creditResponse = creditExhaustionResponse(error, "tenant");
    if (creditResponse) return creditResponse;
    logError({ route: "POST /api/app/intake/[briefId]/regenerate" }, error);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}

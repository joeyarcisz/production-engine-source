import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Brief intake parser endpoint.
 *
 * POST /api/scope-engine/briefs/[id]/parse
 *
 * Runs the AI parser over the brief's rawText, persists the structured
 * output to Brief.parsedBrief, and auto-populates scalar columns where
 * they were null. Manual edits always win, the auto-populate logic
 * skips any field with a current value.
 *
 * Wired by the intake form's "Create + Parse Brief" action. Also
 * available as a standalone re-parse from the brief detail surface
 * (Phase 2.5 / 3 once the review screen needs it).
 */
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { creditExhaustionResponse } from "@/lib/ai-stream-error";
import { parseBriefIntake } from "@/lib/parse-brief";
import { refuseIfBriefProjectClosed } from "@/lib/wrap-access";

// AI Gateway round-trip + Prisma writes typically land in 5-15s.
// 5-min ceiling is generous but matches the assistant chat route.
export const maxDuration = 300;

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const closedRefusal = await refuseIfBriefProjectClosed(id, "re-read its brief");
    if (closedRefusal) return closedRefusal;

    const result = await parseBriefIntake(id);
    return NextResponse.json({
      ok: true,
      appliedFields: result.appliedFields,
      parsed: result.parsed,
      stats: {
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
        latencyMs: result.latencyMs,
      },
    });
  } catch (error) {
    logError({ route: "POST /api/scope-engine/briefs/[id]/parse" }, error);
    const creditResponse = creditExhaustionResponse(error, "operator");
    if (creditResponse) return creditResponse;
    return NextResponse.json(
      { error: "The brief could not be parsed. Try again in a moment." },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

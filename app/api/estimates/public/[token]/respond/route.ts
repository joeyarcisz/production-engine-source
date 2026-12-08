import { NextResponse } from "next/server";

import { PlanLimitError } from "@/lib/billing/plan-tiers";

import {
  EstimateResponseError,
  respondToEstimateOption,
} from "@/lib/estimate-response";
import { emitEstimateResponseEffects } from "@/lib/estimate-response-effects";
import { logError } from "@/lib/logger";
import { resolveEstimatePortalToken } from "@/lib/public-tokens";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { withTenant } from "@/lib/tenant-context";

function responseError(error: EstimateResponseError) {
  if (error.code === "NOT_FOUND" || error.code === "EXPIRED") {
    return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
  }
  if (error.code === "CONFLICT" || error.code === "INCOMPLETE_DECISION") {
    return NextResponse.json(
      {
        error: error.message,
        projectId: error.projectId,
        winningEstimateId: error.winningEstimateId,
      },
      { status: 409 },
    );
  }
  return NextResponse.json({ error: error.message }, { status: 400 });
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const guard = await rateLimitGuard(RATE_LIMITS.estimatePortalRespond);
  if (guard.blocked) return guard.response;

  try {
    const { token } = await params;
    const body = await request.json().catch(() => ({}));
    const action = body?.action;
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    if (action !== "approve" && action !== "revise") {
      return NextResponse.json({ error: "Invalid action" }, { status: 400 });
    }
    if (action === "revise" && !message) {
      return NextResponse.json(
        { error: "Please tell us what you'd like to change" },
        { status: 400 },
      );
    }

    const result = await respondToEstimateOption({
      token,
      action,
      message,
      ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
      userAgent: request.headers.get("user-agent") ?? undefined,
    });

    await emitEstimateResponseEffects(result, token);

    return NextResponse.json({
      success: true,
      status: result.status,
      projectId: result.projectId,
      winningEstimateId: result.winningEstimateId,
      scenarioKey: result.scenarioKey,
      idempotent: result.idempotent,
    });
  } catch (error) {
    if (error instanceof EstimateResponseError) return responseError(error);
    /* The workspace is at its active-production limit, so the project this
       approval converts into cannot be created. This must not fall through to
       the generic branch below: that text asks the client to try again, and a
       retry can only fail the same way until the producer closes a production
       or changes plans. Say so once, and point at the only person who can
       actually clear it.

       The plan name and the limit stay out of the response. PlanLimitError's
       own message names both ("Producer supports 5 active productions"), and
       that is the studio's billing, not something to print for their client. */
    if (error instanceof PlanLimitError) {
      logError(
        { route: "POST /api/estimates/public/[token]/respond", reason: "plan-limit" },
        error,
      );
      return NextResponse.json(
        {
          error:
            "We could not complete this approval. Please contact the studio directly so they can finish it on their end.",
        },
        { status: 409 },
      );
    }
    logError({ route: "POST /api/estimates/public/[token]/respond" }, error);
    return NextResponse.json(
      {
        error:
          "We could not record your response. Please try again, or reply to the email this estimate came from.",
      },
      { status: 500 },
    );
  }
}

/** Exact viewToken resolution is the only canonical client-decision seam. */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ token: string }> },
) {
  const { token } = await ctx.params;
  const resolved = await resolveEstimatePortalToken(token);
  if (!resolved || resolved.matched !== "viewToken") {
    return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
  }
  return withTenant({ tenantId: resolved.tenantId }, () => POST_inner(request, ctx));
}

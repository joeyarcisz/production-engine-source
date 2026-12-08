import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Scope Engine -> AI Estimator bridge.
 *
 * Takes a BidScenario, generates a line-item Estimate by calling Claude via
 * Vercel AI Gateway with the `generate_estimate` tool (forced), saves the
 * Estimate + EstimateLineItems atomically, and links the Estimate back to
 * the BidScenario via `estimateId` + `total`.
 *
 * This closes the Phase 1 plan's explicitly-deferred gap: "BidScenario total
 * stays 0 until Phase 5 wires real estimate generation per scenario."
 */
export const maxDuration = 300;

import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { generateEstimateForScenario } from "@/lib/scope-estimate-generation";
import { logError } from "@/lib/logger";
import { creditExhaustionResponse } from "@/lib/ai-stream-error";
import { refuseIfBriefProjectClosed } from "@/lib/wrap-access";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; scenarioId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  const { id: briefId, scenarioId } = await params;

  try {
    const closedRefusal = await refuseIfBriefProjectClosed(briefId, "generate an estimate");
    if (closedRefusal) return closedRefusal;

    const estimate = await generateEstimateForScenario({
      briefId,
      scenarioId,
      user,
    });

    return NextResponse.json(estimate);
  } catch (error) {
    if (error instanceof Error && error.name === "ScenarioNotFoundError") {
      return NextResponse.json({ error: "Scenario not found" }, { status: 404 });
    }
    if (error instanceof Error && error.name === "ScopeSnapshotMissingError") {
      return NextResponse.json(
        { error: "No active scope snapshot. Generate a scope packet first." },
        { status: 409 },
      );
    }
    const creditResponse = creditExhaustionResponse(error, "operator");
    if (creditResponse) return creditResponse;
    logError(
      {
        route:
          "POST /api/scope-engine/briefs/[briefId]/scenarios/[scenarioId]/generate-estimate",
      },
      error,
    );
    return NextResponse.json(
      { error: "Failed to generate estimate" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

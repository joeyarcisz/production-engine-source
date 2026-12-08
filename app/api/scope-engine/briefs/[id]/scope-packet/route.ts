import { JevGateRefusal } from "@/lib/ai/jev-scope-review";
import { withTenantRoute } from "@/lib/route-tenant";
export const maxDuration = 300;

import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { creditExhaustionResponse } from "@/lib/ai-stream-error";
import { generateAndPersistScopePacket } from "@/lib/scope-packet-generation";
import { refuseIfBriefProjectClosed } from "@/lib/wrap-access";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id: briefId } = await params;

  // Before the try: its catch resets the brief to `draft`, a write.
  const closedRefusal = await refuseIfBriefProjectClosed(briefId, "regenerate its scope");
  if (closedRefusal) return closedRefusal;

  try {
    const { snapshotId, scopeIntelligence } =
      await generateAndPersistScopePacket(briefId);
    return NextResponse.json({
      ok: true,
      snapshotId,
      scopeIntelligenceV2: scopeIntelligence.diagnostics,
      scopeIntelligenceV2HandoffUsed: Boolean(scopeIntelligence.handoff),
    });
  } catch (error) {
    logError({ route: "POST /api/scope-engine/briefs/[id]/scope-packet" }, error);
    try {
      await prisma.brief.update({
        where: { id: briefId },
        data: { status: "draft" },
      });
    } catch (resetError) {
      logError(
        { route: "POST /api/scope-engine/briefs/[id]/scope-packet (reset)" },
        resetError,
      );
    }

    if (error instanceof JevGateRefusal) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const notFound =
      error instanceof Error && error.name === "BriefNotFoundError";
    if (!notFound) {
      const creditResponse = creditExhaustionResponse(error, "operator");
      if (creditResponse) return creditResponse;
    }
    return NextResponse.json(
      {
        error: notFound
          ? "Brief not found"
          : "The scope packet could not be built. Try again in a moment.",
      },
      { status: notFound ? 404 : 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

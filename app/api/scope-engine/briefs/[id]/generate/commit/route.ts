import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { isScopePacketToolInput } from "@/lib/scope-engine-types";
import {
  persistScopePacket,
  ScopePacketWithoutScenariosError,
} from "@/lib/scope-engine-persistence";
import { buildScopeIntelligenceProductionDiagnostics } from "@/lib/scope-intelligence-production";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfBriefProjectClosed } from "@/lib/wrap-access";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  const { id } = await params;

  try {
    const closedRefusal = await refuseIfBriefProjectClosed(id, "save a scope packet");
    if (closedRefusal) return closedRefusal;

    const body = await request.json();
    if (!isScopePacketToolInput(body?.packet)) {
      return NextResponse.json({ error: "Invalid packet" }, { status: 400 });
    }
    const scopeIntelligence = buildScopeIntelligenceProductionDiagnostics(
      body.packet,
    );
    const snapshot = await persistScopePacket({
      briefId: id,
      packet: body.packet,
      model: "anthropic/claude-sonnet-4.6",
      scopeIntelligenceV2: scopeIntelligence.normalized,
    });

    // Transition brief out of `analyzing`, which the generate route set on entry.
    // Without this, the status sticks forever and the header keeps reading
    // "Brief · analyzing" long after the packet is committed.
    try {
      await prisma.brief.update({
        where: { id },
        data: { status: "ready" },
      });
    } catch (statusErr) {
      logError(
        { route: "POST /api/scope-engine/briefs/[id]/generate/commit (status)" },
        statusErr,
      );
    }

    let opportunityId: string | undefined;
    try {
      const brief = await prisma.brief.findFirst({
        where: { id },
        select: { opportunityId: true },
      });
      opportunityId = brief?.opportunityId ?? undefined;
    } catch {
      // non-fatal
    }

    try {
      await logActivity({
        type: "updated",
        description: `Generated scope packet`,
        opportunityId,
      });
    } catch (actErr) {
      logError({ route: "POST /api/scope-engine/briefs/[id]/generate/commit (activity)" }, actErr);
    }

    return NextResponse.json(
      {
        snapshotId: snapshot.id,
        scopeIntelligenceV2: scopeIntelligence.diagnostics,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ScopePacketWithoutScenariosError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    logError({ route: "POST /api/scope-engine/briefs/[id]/generate/commit" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

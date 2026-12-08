import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Revoke a treatment's public client link. Mirrors audit-cluster-I's
 * estimate revoke pattern in app/api/estimates/[id]/view-token (DELETE).
 *
 * Nulls both viewToken and viewTokenExpiresAt so the public /treatment/[token]
 * route 404s immediately. Admin builder still shows the row and history.
 *
 * Re-minting after revoke is a separate POST on the send endpoint, so the
 * builder ShareControls explicitly transitions through this state.
 *
 * Open on a closed job, like the revoke of every share link built by
 * lib/share-route-handler.ts: cutting a client off after close is the safety
 * action. Minting is what a closed job refuses, and the send endpoint does.
 */
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; treatmentId: string }> },
) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;

  try {
    const { id, treatmentId } = await params;

    const existing = await prisma.treatment.findFirst({
      where: { id: treatmentId, projectId: id },
      select: { id: true, version: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.treatment.update({
      where: { id: treatmentId },
      data: { viewToken: null, viewTokenExpiresAt: null },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Revoked treatment client link (v${existing.version})`,
        projectId: id,
        metadata: { treatmentId, action: "revoke-share" },
      });
    } catch (logErr) {
      logError(
        {
          route:
            "DELETE /api/production/projects/[id]/treatment/[treatmentId]/view-token logActivity",
        },
        logErr,
      );
    }

    return NextResponse.json({ revoked: true });
  } catch (error) {
    logError(
      {
        route:
          "DELETE /api/production/projects/[id]/treatment/[treatmentId]/view-token",
      },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const DELETE = withTenantRoute(DELETE_inner);

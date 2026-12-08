import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Ensure an estimate has a viewToken and return it.
 *
 * Idempotent: if the estimate already has a token, returns it unchanged.
 * Used by the admin builder when opening the public portal preview.
 *
 * DELETE revokes the live token so the public portal URL 404s. Closes
 * audit-swarm/pdf-share.md P1-3 (admins had no way to kill a shared link).
 *
 * A closed job: minting a token refuses with the same 409 as a new share link,
 * and DELETE stays open, because cutting a client off after close is the
 * safety action (lib/share-route-handler.ts). A bid outlives a job moved to
 * Deleted, so only a job closed through Wrap refuses. An estimate that already
 * has a token gets it back, since returning it issues nothing.
 */
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { generateViewToken, viewTokenDefaultExpiry } from "@/lib/estimate-portal";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { refuseIfLinkedProjectClosed } from "@/lib/wrap-access";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest({ adminOnly: true });
  if (denied) return denied;

  try {
    const { id } = await params;
    const estimate = await prisma.estimate.findFirst({
      where: { id },
      select: { id: true, viewToken: true, projectId: true },
    });
    if (!estimate) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    let viewToken = estimate.viewToken;
    if (!viewToken) {
      const closedError = await refuseIfLinkedProjectClosed(
        estimate.projectId,
        "issue a new share link",
        { outlivesDeletedJob: true },
      );
      if (closedError) return closedError;
      viewToken = generateViewToken();
      await prisma.estimate.update({
        where: { id },
        data: { viewToken, viewTokenExpiresAt: viewTokenDefaultExpiry() },
      });
    }

    return NextResponse.json({ viewToken });
  } catch (error) {
    logError({ route: "POST /api/estimates/[id]/view-token" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest({ adminOnly: true });
  if (denied) return denied;

  try {
    const { id } = await params;
    // Tenant pre-flight: findFirst respects the tenant-scoping extension and
    // returns null if the estimate is not in the caller's tenant.
    const estimate = await prisma.estimate.findFirst({
      where: { id },
      select: { id: true, opportunityId: true, contactId: true, estimateNumber: true },
    });
    if (!estimate) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    // No closed-job refusal, on purpose: revoking stays open (file header).

    await prisma.estimate.update({
      where: { id },
      data: { viewToken: null, viewTokenExpiresAt: null },
    });

    await logActivity({
      type: "updated",
      description: `Revoked estimate client link (${estimate.estimateNumber})`,
      opportunityId: estimate.opportunityId ?? undefined,
      contactId: estimate.contactId ?? undefined,
    });

    return NextResponse.json({ revoked: true }, { status: 200 });
  } catch (error) {
    logError({ route: "DELETE /api/estimates/[id]/view-token" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
export const DELETE = withTenantRoute(DELETE_inner);

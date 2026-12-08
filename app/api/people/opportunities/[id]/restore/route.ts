import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;
    // findFirst (not findUnique) so the tenant extension scopes by tenantId.
    const existing = await prisma.opportunity.findFirst({
      where: { id },
      select: { id: true, title: true, contactId: true, deletedAt: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (!existing.deletedAt) {
      return NextResponse.json({ error: "Opportunity is not deleted" }, { status: 409 });
    }
    await prisma.opportunity.update({
      where: { id },
      data: { deletedAt: null },
    });
    try {
      await logActivity({
        type: "updated",
        description: `Restored opportunity: ${existing.title}`,
        opportunityId: id,
        contactId: existing.contactId ?? undefined,
        metadata: { action: "restore" },
      });
    } catch (activityError) {
      logError(
        { route: "POST /api/people/opportunities/[id]/restore (activity)" },
        activityError,
      );
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "POST /api/people/opportunities/[id]/restore" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

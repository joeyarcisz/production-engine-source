import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;

    const estimate = await prisma.estimate.findFirst({
      where: { id },
      select: { opportunityId: true },
    });

    await prisma.estimate.update({
      where: { id },
      data: { responseAcknowledged: true },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Acknowledged estimate response`,
        opportunityId: estimate?.opportunityId ?? undefined,
      });
    } catch (actErr) {
      logError({ route: "POST /api/app/estimates/[id]/acknowledge-response (activity)" }, actErr);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "POST /api/app/estimates/[id]/acknowledge-response" }, error);
    return NextResponse.json({ error: "Failed to acknowledge" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string; clientId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { projectId, clientId } = await params;

    await prisma.clientProjectAccess.deleteMany({
      where: { clientUserId: clientId, projectId },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/admin/portal/[projectId]/clients/[clientId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const DELETE = withTenantRoute(DELETE_inner);

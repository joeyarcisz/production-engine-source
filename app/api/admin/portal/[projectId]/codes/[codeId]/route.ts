import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string; codeId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { codeId } = await params;
    // Tenant ownership guard: delete-by-id is NOT auto-scoped by the tenant
    // extension. findFirst IS (scoped via project.tenantId), so a
    // cross-tenant codeId returns null and 404s before the delete.
    const owned = await prisma.clientAccessCode.findFirst({
      where: { id: codeId },
      select: { id: true },
    });
    if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
    await prisma.clientAccessCode.delete({ where: { id: codeId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/admin/portal/[projectId]/codes/[codeId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const DELETE = withTenantRoute(DELETE_inner);

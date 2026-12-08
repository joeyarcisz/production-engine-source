// GLM Admin clone (module 3, wave 4B): donor safety/files/[fileId] route
// verbatim behind the withTenantRoute seam.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; fileId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, fileId } = await params;

    const item = await prisma.safetyFile.findFirst({
      where: { id: fileId },
      include: { safetyPlan: { select: { projectId: true } } },
    });
    if (!item || item.safetyPlan.projectId !== id) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.safetyFile.delete({ where: { id: fileId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/safety/files/[fileId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const DELETE = withTenantRoute(DELETE_inner);

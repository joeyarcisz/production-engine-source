import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; treatmentId: string; fileId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, treatmentId, fileId } = await params;

    const file = await prisma.treatmentFile.findFirst({
      where: {
        id: fileId,
        treatmentId,
        treatment: { projectId: id },
      },
    });
    if (!file) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.treatmentFile.delete({ where: { id: fileId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/treatments/[treatmentId]/files/[fileId]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const DELETE = withTenantRoute(DELETE_inner);

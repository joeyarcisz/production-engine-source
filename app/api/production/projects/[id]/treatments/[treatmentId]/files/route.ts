import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; treatmentId: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, treatmentId } = await params;

    const treatment = await prisma.treatment.findFirst({
      where: { id: treatmentId, projectId: id },
    });
    if (!treatment) {
      return NextResponse.json({ error: "Treatment not found" }, { status: 404 });
    }

    const body = await request.json();

    if (!body.fileName || !body.fileUrl || !body.fileType || body.fileSize === undefined) {
      return NextResponse.json(
        { error: "fileName, fileUrl, fileType, and fileSize are required" },
        { status: 400 }
      );
    }

    const file = await prisma.treatmentFile.create({
      data: {
        // PE seam: explicit tenant stamp for the typed create (module 3).
        tenantId: treatment.tenantId,
        treatmentId,
        fileName: body.fileName,
        fileUrl: body.fileUrl,
        fileType: body.fileType,
        fileSize: body.fileSize,
      },
    });

    return NextResponse.json(file, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/treatments/[treatmentId]/files" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

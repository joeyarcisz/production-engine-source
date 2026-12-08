import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

interface RouteContext {
  params: Promise<{ id: string; scriptId: string }>;
}

async function POST_inner(request: Request, { params }: RouteContext) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, scriptId } = await params;
    const script = await prisma.script.findFirst({
      where: { id: scriptId, projectId: id },
    });
    if (!script) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const body = await request.json();
    if (
      !body.fileName?.trim() ||
      !body.fileUrl?.trim() ||
      !body.fileType?.trim() ||
      typeof body.fileSize !== "number"
    ) {
      return NextResponse.json(
        { error: "fileName, fileUrl, fileType, fileSize are required" },
        { status: 400 },
      );
    }

    const file = await prisma.scriptFile.create({
      data: {
        // PE seam: explicit tenant stamp for the typed create (module 3).
        tenantId: script.tenantId,
        scriptId,
        fileName: body.fileName.trim(),
        fileUrl: body.fileUrl.trim(),
        fileType: body.fileType.trim(),
        fileSize: body.fileSize,
      },
    });

    return NextResponse.json(file, { status: 201 });
  } catch (error) {
    logError(
      { route: "POST /api/production/projects/[id]/scripts/[scriptId]/files" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

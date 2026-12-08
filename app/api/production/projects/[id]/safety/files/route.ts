// GLM Admin clone (module 3, wave 4B): donor safety/files route verbatim
// behind the withTenantRoute seam. The row stores the already-uploaded
// fileUrl (client uploads via the project files/upload surface).
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();

    if (!body.category || !body.fileName || !body.fileUrl || !body.fileType) {
      return NextResponse.json(
        { error: "category, fileName, fileUrl, and fileType are required" },
        { status: 400 }
      );
    }

    const plan = await prisma.safetyPlan.findFirst({ where: { projectId: id } });
    if (!plan) {
      return NextResponse.json({ error: "Safety plan not found" }, { status: 404 });
    }

    const file = await prisma.safetyFile.create({
      data: {
        // tenantId stamped from the scoped parent row (PE seam).
        tenantId: plan.tenantId,
        safetyPlanId: plan.id,
        category: body.category,
        fileName: body.fileName,
        fileUrl: body.fileUrl,
        fileType: body.fileType,
        notes: body.notes?.trim() || null,
      },
    });

    return NextResponse.json(file, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/safety/files" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);

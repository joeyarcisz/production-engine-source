import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";
import { withTenantRoute } from "@/lib/route-tenant";

const UpsertSchema = z.object({
  projectId: z.string().min(1),
  whatWorked: z.string().nullable().optional(),
  whatFailed: z.string().nullable().optional(),
  hiddenMultiplier: z.string().nullable().optional(),
  pricingAssumptionWrong: z.string().nullable().optional(),
  whatChangesNextTime: z.string().nullable().optional(),
});

async function POSTInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const session = await getSessionUserFromRequest();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = UpsertSchema.parse(await request.json());

    const project = await prisma.project.findFirst({
      where: { id: body.projectId },
      select: { id: true, status: true, deletedAt: true },
    });
    if (!project || project.deletedAt !== null) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const tenantId = requireTenant().tenantId;
    const record = await prisma.learningCapture.upsert({
      where: { tenantId_projectId: { tenantId, projectId: body.projectId } },
      create: {
        tenantId,
        project: { connect: { id: body.projectId } },
        whatWorked: body.whatWorked ?? null,
        whatFailed: body.whatFailed ?? null,
        hiddenMultiplier: body.hiddenMultiplier ?? null,
        pricingAssumptionWrong: body.pricingAssumptionWrong ?? null,
        whatChangesNextTime: body.whatChangesNextTime ?? null,
        capturedByUserId: session.id,
      },
      update: {
        ...(body.whatWorked !== undefined
          ? { whatWorked: body.whatWorked }
          : {}),
        ...(body.whatFailed !== undefined
          ? { whatFailed: body.whatFailed }
          : {}),
        ...(body.hiddenMultiplier !== undefined
          ? { hiddenMultiplier: body.hiddenMultiplier }
          : {}),
        ...(body.pricingAssumptionWrong !== undefined
          ? { pricingAssumptionWrong: body.pricingAssumptionWrong }
          : {}),
        ...(body.whatChangesNextTime !== undefined
          ? { whatChangesNextTime: body.whatChangesNextTime }
          : {}),
        capturedByUserId: session.id,
      },
      include: {
        project: { select: { id: true, name: true } },
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: "Saved learning capture",
        projectId: body.projectId,
        metadata: {
          action: "upsert_learning_capture",
          captureId: record.id,
        },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/wrap/learning-capture (activity)" },
        actErr,
      );
    }

    return NextResponse.json(record);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/wrap/learning-capture" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GETInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;

  if (!projectId) {
    return NextResponse.json(
      { error: "projectId query param is required" },
      { status: 400 },
    );
  }

  try {
    const record = await prisma.learningCapture.findFirst({
      where: { projectId },
      include: {
        project: { select: { id: true, name: true } },
      },
    });
    return NextResponse.json(record);
  } catch (error) {
    logError({ route: "GET /api/wrap/learning-capture" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);

import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import type { Prisma } from "@prisma/client";
import { formatZodError } from "@/lib/validations";
import { requireTenant } from "@/lib/tenant-context";
import { withTenantRoute } from "@/lib/route-tenant";

const UpdateSchema = z.object({
  whatWorked: z.string().nullable().optional(),
  whatFailed: z.string().nullable().optional(),
  hiddenMultiplier: z.string().nullable().optional(),
  pricingAssumptionWrong: z.string().nullable().optional(),
  whatChangesNextTime: z.string().nullable().optional(),
});

/**
 * LearningCapture is one-per-project (unique on projectId). The dynamic
 * route param is `projectId` rather than the usual `id` so the URL matches
 * the unique-key semantic.
 */
async function GETInner(
  _: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { projectId } = await params;

  try {
    const record = await prisma.learningCapture.findFirst({
      where: { projectId },
      include: {
        project: { select: { id: true, name: true } },
      },
    });
    if (!record) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(record);
  } catch (error) {
    logError(
      { route: "GET /api/wrap/learning-capture/[projectId]" },
      error,
    );
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const session = await getSessionUserFromRequest();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { projectId } = await params;

  try {
    const existing = await prisma.learningCapture.findFirst({
      where: { projectId },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const body = UpdateSchema.parse(await request.json());

    const data: Prisma.LearningCaptureUpdateInput = {};
    if (body.whatWorked !== undefined) data.whatWorked = body.whatWorked;
    if (body.whatFailed !== undefined) data.whatFailed = body.whatFailed;
    if (body.hiddenMultiplier !== undefined) {
      data.hiddenMultiplier = body.hiddenMultiplier;
    }
    if (body.pricingAssumptionWrong !== undefined) {
      data.pricingAssumptionWrong = body.pricingAssumptionWrong;
    }
    if (body.whatChangesNextTime !== undefined) {
      data.whatChangesNextTime = body.whatChangesNextTime;
    }
    data.capturedByUserId = session.id;

    const tenantId = requireTenant().tenantId;
    const updated = await prisma.learningCapture.update({
      where: { tenantId_projectId: { tenantId, projectId } },
      data,
      include: {
        project: { select: { id: true, name: true } },
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: "Updated learning capture",
        projectId,
        metadata: {
          action: "update_learning_capture",
          captureId: existing.id,
        },
      });
    } catch (actErr) {
      logError(
        {
          route: "PATCH /api/wrap/learning-capture/[projectId] (activity)",
        },
        actErr,
      );
    }

    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError(
      { route: "PATCH /api/wrap/learning-capture/[projectId]" },
      error,
    );
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);

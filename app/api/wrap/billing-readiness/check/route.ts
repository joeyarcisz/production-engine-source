import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { computeBillingReadiness } from "@/lib/billing-readiness";
import { persistActualizationSummary } from "@/lib/actualization-summary";
import type { Prisma } from "@prisma/client";
import { formatZodError } from "@/lib/validations";

const CheckSchema = z.object({
  projectId: z.string().min(1),
});

async function POSTInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const session = await getSessionUserFromRequest();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = CheckSchema.parse(await request.json());

    const project = await prisma.project.findFirst({
      where: { id: body.projectId },
      select: { id: true, status: true, deletedAt: true },
    });
    if (!project || project.deletedAt !== null) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    // Self-heal: ensure an ActualizationSummary row exists before computing
    // readiness. Without this, gate #7 (actualization) would permanently
    // flag "No summary computed yet" because nothing else in the pipeline
    // writes that row.
    await persistActualizationSummary(body.projectId);

    const result = await computeBillingReadiness(body.projectId);

    const snapshot = await prisma.billingReadinessSnapshot.create({
      data: {
        tenantId: requireTenant().tenantId,
        project: { connect: { id: body.projectId } },
        ready: result.ready,
        // The checks array is structurally JSON-compatible.
        checksJson: result.checks as unknown as Prisma.InputJsonValue,
        runByUserId: session.id,
      },
      include: {
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Ran billing readiness check: ${result.ready ? "green" : `needs attention (${result.blockingCount})`}`,
        projectId: body.projectId,
        metadata: {
          action: "billing_readiness_check",
          ready: result.ready,
          blockingCount: result.blockingCount,
          snapshotId: snapshot.id,
        },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/wrap/billing-readiness/check (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ...result, snapshotId: snapshot.id });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/wrap/billing-readiness/check" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);

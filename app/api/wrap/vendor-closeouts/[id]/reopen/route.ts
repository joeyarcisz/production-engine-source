import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { canTransitionVendorCloseout } from "@/lib/wrap-status";
import { formatZodError } from "@/lib/validations";
import { requireTenant } from "@/lib/tenant-context";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const ReopenSchema = z.object({
  reason: z.string().min(1),
});

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;

  const { id } = await params;

  try {
    const body = ReopenSchema.parse(await request.json());

    const existing = await prisma.vendorCloseout.findFirst({
      where: { id, tenantId: requireTenant().tenantId },
      include: {
        vendorCommitment: {
          select: {
            projectId: true,
            description: true,
          },
        },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Reopening a CLOSEOUT is not the way back out of a closed PROJECT;
    // reopening the project is, and the banner on every wrap page carries that
    // action. Until then this is a write to a finished job.
    const closed = await refuseIfProjectClosed(
      existing.vendorCommitment.projectId,
      "reopen a vendor closeout",
    );
    if (closed) return closed;

    if (existing.state !== "closed") {
      return NextResponse.json(
        {
          error: `Cannot reopen from "${existing.state}"; closeout must be in "closed" state.`,
        },
        { status: 409 },
      );
    }

    if (!canTransitionVendorCloseout(existing.state, "reopened")) {
      return NextResponse.json(
        { error: "State transition not permitted" },
        { status: 409 },
      );
    }

    const updated = await prisma.vendorCloseout.update({
      where: { id },
      data: {
        state: "reopened",
        reopenedAt: new Date(),
        reopenReason: body.reason,
      },
      include: {
        vendorCommitment: {
          include: {
            project: { select: { id: true, name: true, status: true } },
          },
        },
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Reopened vendor closeout: ${body.reason}`,
        projectId: existing.vendorCommitment.projectId,
        metadata: {
          action: "reopen_vendor_closeout",
          closeoutId: id,
          reason: body.reason,
          vendorDescription: existing.vendorCommitment.description,
        },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/wrap/vendor-closeouts/[id]/reopen (activity)" },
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
    logError({ route: "POST /api/wrap/vendor-closeouts/[id]/reopen" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);

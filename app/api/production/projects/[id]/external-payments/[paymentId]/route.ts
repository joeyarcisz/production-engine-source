import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { voidExternalPayment } from "@/lib/external-payment";

/**
 * Void an external payment (both its invoiced and paid ledger rows). Soft-void
 * rather than delete, matching the rest of the ledger: a mistyped amount
 * should leave a trail.
 */
async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; paymentId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id, paymentId } = await params;

    const project = await prisma.project.findFirst({
      where: { id },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const { count } = await voidExternalPayment(id, paymentId);
    if (count === 0) {
      return NextResponse.json({ error: "Payment not found" }, { status: 404 });
    }

    try {
      await logActivity({
        type: "updated",
        description:
          "Removed a payment recorded as collected outside Production Engine",
        projectId: id,
        metadata: { action: "void_external_payment", paymentId },
      });
    } catch (actErr) {
      logError(
        {
          route:
            "DELETE /api/production/projects/[id]/external-payments/[paymentId] (activity)",
        },
        actErr,
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError(
      {
        route:
          "DELETE /api/production/projects/[id]/external-payments/[paymentId]",
      },
      error,
    );
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const DELETE = withTenantRoute(DELETE_inner);

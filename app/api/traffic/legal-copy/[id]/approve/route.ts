import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function POSTInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  try {
    const existing = await prisma.legalCopyVariant.findFirst({
      where: { id },
      include: {
        versionVariant: {
          select: { id: true, projectId: true, label: true },
        },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    if (existing.approvedAt !== null) {
      return NextResponse.json(
        { error: "Already approved" },
        { status: 409 },
      );
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.versionVariant.projectId,
      "approve legal copy",
    );
    if (closedRefusal) return closedRefusal;

    const updated = await prisma.legalCopyVariant.update({
      where: { id },
      data: {
        approvedByUserId: auth.id,
        approvedAt: new Date(),
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Approved legal copy "${existing.label}" on ${existing.versionVariant.label}`,
        projectId: existing.versionVariant.projectId,
        metadata: {
          action: "approve_legal_copy",
          legalCopyId: id,
          approvedByUserId: auth.id,
        },
      });
    } catch (activityError) {
      logError(
        { route: "POST /api/traffic/legal-copy/[id]/approve (activity)" },
        activityError,
      );
    }

    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "POST /api/traffic/legal-copy/[id]/approve" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);

import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";

/**
 * Mark an archive record as verified. This is intentionally idempotent, a
 * producer may re-verify after fixing a backup, and each re-verification
 * updates `verifiedAt` and `verifiedByUser` with the new values so the most
 * recent check is always reflected.
 */
async function POSTInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;
  const session = await getSessionUserFromRequest();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  try {
    const existing = await prisma.archiveRecord.findFirst({
      where: { id },
      select: { id: true, projectId: true, label: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const updated = await prisma.archiveRecord.update({
      where: { id },
      data: {
        verifiedAt: new Date(),
        verifiedByUserId: session.id,
      },
      include: {
        project: { select: { id: true, name: true } },
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Verified archive record: ${existing.label}`,
        projectId: existing.projectId,
        metadata: {
          action: "verify_archive_record",
          recordId: id,
          verifiedByUserId: session.id,
        },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/wrap/archive-records/[id]/verify (activity)" },
        actErr,
      );
    }

    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "POST /api/wrap/archive-records/[id]/verify" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);

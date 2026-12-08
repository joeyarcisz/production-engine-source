import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";

// Two-stage trash gate: a project must already be soft-deleted before it
// can be permanently removed. Forces the workflow through the Deleted view
// and ensures every hard delete is a deliberate second action.
async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    // PE seam: donor Project.title is Project.name here (module 3).
    const existing = await prisma.project.findFirst({
      where: { id },
      select: {
        id: true,
        name: true,
        clientName: true,
        agency: true,
        createdAt: true,
        deletedAt: true,
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (!existing.deletedAt) {
      return NextResponse.json(
        { error: "Soft-delete first." },
        { status: 409 },
      );
    }

    // Schema cascade (mix of onDelete Cascade and SetNull across 60+ child
    // models) runs on this call. Activity.project is SetNull so audit rows
    // survive with projectId nulled out, leaving the metadata snapshot as
    // the only post-delete forensic record.
    await prisma.project.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: `Permanently deleted project: ${existing.name}`,
        metadata: {
          action: "permanent_delete",
          deletedBy: auth.id,
          snapshot: {
            id: existing.id,
            title: existing.name,
            clientName: existing.clientName,
            agency: existing.agency,
            createdAt: existing.createdAt.toISOString(),
            deletedAt: existing.deletedAt.toISOString(),
          },
        },
      });
    } catch (activityError) {
      logError(
        { route: "DELETE /api/production/projects/[id]/permanent (activity)" },
        activityError,
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/permanent" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const DELETE = withTenantRoute(DELETE_inner);

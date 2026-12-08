/**
 * DELETE /api/production/projects/[id]/members/[memberId]
 *
 * Remove a project member. The user's account row is untouched, only the
 * membership tag is deleted. If they were a field_producer with this as
 * their only access, they'll see no projects after the next session refresh.
 *
 * PE seam: ProjectMember stores plain user-id columns; the donor's `user`
 * include shape is resolved from AuthUser after the query.
 */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; memberId: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  try {
    const { id: projectId, memberId } = await params;

    // Verify the membership belongs to this tenant + project before delete.
    const membership = await prisma.projectMember.findFirst({
      where: { id: memberId },
      select: {
        id: true,
        tenantId: true,
        projectId: true,
        userId: true,
      },
    });
    if (
      !membership ||
      membership.tenantId !== auth.tenantId ||
      membership.projectId !== projectId
    ) {
      return NextResponse.json({ error: "Membership not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(projectId, "remove a project member");
    if (closedRefusal) return closedRefusal;

    // PE seam: donor read membership.user (AdminUser relation); resolve the
    // display fields from AuthUser for the audit line.
    const user = await prisma.authUser.findUnique({
      where: { id: membership.userId },
      select: { id: true, name: true, email: true },
    });

    await prisma.projectMember.delete({ where: { id: memberId } });

    try {
      await logActivity({
        type: "updated",
        description: `Removed ${user?.name ?? user?.email ?? membership.userId} (${user?.email ?? "unknown"}) from project members`,
        projectId,
        tenantId: auth.tenantId,
      });
    } catch (e) {
      logError(
        { route: "DELETE /api/production/projects/[id]/members/[memberId] (activity)" },
        e,
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/members/[memberId]" }, error);
    return NextResponse.json(
      { error: "Failed to remove member" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const DELETE = withTenantRoute(DELETE_inner);

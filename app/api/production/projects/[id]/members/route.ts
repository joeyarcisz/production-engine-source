/**
 * GET  /api/production/projects/[id]/members: list members of a project
 * POST /api/production/projects/[id]/members: add a user as a member
 *
 * Phase 2.F of the multi-tenant pivot. Project members get auto-scoped
 * access to this single project via the Prisma extension when their
 * user role is `field_producer`.
 *
 * Auth: only admins can manage memberships (route enforces adminOnly).
 * Tenant scoping is automatic via the Prisma extension.
 *
 * PE seam: the donor's AdminUser directory is PE's Membership (tenant) +
 * AuthUser (platform) pair; ProjectMember stores plain user-id columns, so
 * the donor's `user` / `addedBy` include shapes are resolved after the query.
 */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";

/** PE seam: resolve donor `user: { id, email, name, role }` shapes for a set
 * of user ids from the Membership (role/email) + AuthUser (name) pair. */
async function resolveUserShapes(tenantId: string, userIds: string[]) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return new Map<string, { id: string; email: string; name: string; role: string }>();
  const [memberships, users] = await Promise.all([
    prisma.membership.findMany({
      where: { tenantId, clerkUserId: { in: ids } },
      select: { clerkUserId: true, email: true, role: true },
    }),
    prisma.authUser.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, email: true },
    }),
  ]);
  const membershipById = new Map(memberships.map((m) => [m.clerkUserId, m]));
  const map = new Map<string, { id: string; email: string; name: string; role: string }>();
  for (const u of users) {
    const m = membershipById.get(u.id);
    map.set(u.id, {
      id: u.id,
      email: m?.email ?? u.email,
      name: u.name ?? u.email.split("@")[0],
      // Donor vocabulary preserved at the PE identity seam.
      role:
        m?.role === "OWNER" || m?.role === "ADMIN"
          ? "admin"
          : m?.role === "FIELD_PRODUCER"
            ? "field_producer"
            : "producer",
    });
  }
  return map;
}

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id: projectId } = await params;

    // Verify project exists in this tenant. findUnique bypasses the auto-
    // scoping but we tenant-check via project.tenantId after the fetch.
    // Filter archived rows so soft-deleted projects don't expose member lists.
    const project = await prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true, tenantId: true },
    });
    if (!project || project.tenantId !== auth.tenantId) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const members = await prisma.projectMember.findMany({
      where: { projectId },
      orderBy: { addedAt: "asc" },
      select: {
        id: true,
        addedAt: true,
        userId: true,
        addedById: true,
      },
    });

    // PE seam: donor `user` / `addedBy` AdminUser includes resolved here.
    const shapes = await resolveUserShapes(auth.tenantId, [
      ...members.map((m) => m.userId),
      ...members.map((m) => m.addedById).filter((v): v is string => Boolean(v)),
    ]);

    return NextResponse.json(
      members.map((m) => ({
        id: m.id,
        addedAt: m.addedAt,
        user: shapes.get(m.userId) ?? null,
        addedBy: m.addedById ? (shapes.get(m.addedById) ?? null) : null,
      })),
    );
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/members" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  try {
    const { id: projectId } = await params;
    const body = await request.json();

    // Caller can specify the user by id or by email. Email is the friendly
    // path (you tell the system "add a teammate by their address").
    const userIdRaw = typeof body.adminUserId === "string" ? body.adminUserId.trim() : "";
    const emailRaw =
      typeof body.email === "string" ? body.email.toLowerCase().trim() : "";
    if (!userIdRaw && !emailRaw) {
      return NextResponse.json(
        { error: "adminUserId or email is required" },
        { status: 400 },
      );
    }

    // Find the target user. PE seam: the donor AdminUser directory is the
    // tenant's Membership ledger; we check tenantId explicitly to prevent
    // cross-tenant invites.
    const targetMembership = await prisma.membership.findFirst({
      where: {
        tenantId: auth.tenantId,
        ...(userIdRaw ? { clerkUserId: userIdRaw } : { email: emailRaw }),
      },
      select: { clerkUserId: true, email: true, role: true },
    });
    if (!targetMembership) {
      return NextResponse.json(
        { error: "User not found in this tenant" },
        { status: 404 },
      );
    }
    const targetAuthUser = await prisma.authUser.findUnique({
      where: { id: targetMembership.clerkUserId },
      select: { id: true, name: true },
    });
    const targetUser = {
      id: targetMembership.clerkUserId,
      email: targetMembership.email,
      name: targetAuthUser?.name ?? targetMembership.email.split("@")[0],
      role:
        targetMembership.role === "OWNER" || targetMembership.role === "ADMIN"
          ? "admin"
          : targetMembership.role === "FIELD_PRODUCER"
            ? "field_producer"
            : "producer",
    };

    // Verify project exists in this tenant. Block POST writes when the
    // project is archived so we never quietly add members to a closed
    // project.
    const project = await prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true, tenantId: true, name: true },
    });
    if (!project || project.tenantId !== auth.tenantId) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const member = await prisma.projectMember.create({
      data: {
        tenantId: auth.tenantId,
        projectId: project.id,
        userId: targetUser.id,
        addedById: auth.id,
      },
      select: {
        id: true,
        addedAt: true,
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Added ${targetUser.name} (${targetUser.email}) to project members`,
        projectId: project.id,
        tenantId: auth.tenantId,
      });
    } catch (e) {
      logError({ route: "POST /api/production/projects/[id]/members (activity)" }, e);
    }

    return NextResponse.json({ ...member, user: targetUser }, { status: 201 });
  } catch (error) {
    // Unique constraint violation = user already a member. Return 409.
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "User is already a member of this project" },
        { status: 409 },
      );
    }
    logError({ route: "POST /api/production/projects/[id]/members" }, error);
    return NextResponse.json(
      { error: "Failed to add member" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

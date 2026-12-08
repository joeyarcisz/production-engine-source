import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function refuseIfInvalidTaskAssignee(
  assigneeId: unknown,
): Promise<NextResponse | null> {
  if (assigneeId === undefined || assigneeId === null || assigneeId === "") return null;
  if (typeof assigneeId === "string") {
    const membership = await prisma.membership.findFirst({
      where: { clerkUserId: assigneeId, status: "ACTIVE" },
      select: { id: true },
    });
    if (membership) return null;
  }
  return NextResponse.json({ error: "Assignee not found" }, { status: 404 });
}

/**
 * PE seam (GLM Admin clone, module 3): donor Task.assignee is an AdminUser
 * relation; the twin stores a plain assigneeId user-id column (users are
 * platform-level AuthUser rows). Resolve the donor `assignee: { id, name }`
 * include shape after the query so donor route bodies and UI stay verbatim.
 */
export async function attachTaskAssignees<T extends { assigneeId: string | null }>(
  tasks: T[],
): Promise<Array<T & { assignee: { id: string; name: string } | null }>> {
  const ids = [
    ...new Set(tasks.map((t) => t.assigneeId).filter((id): id is string => Boolean(id))),
  ];
  // Historical workspace members remain readable, but an unchecked stored id
  // must never expand the lookup to another workspace's global identity.
  const memberships =
    ids.length > 0
      ? await prisma.membership.findMany({
          where: { clerkUserId: { in: ids } },
          select: { clerkUserId: true },
        })
      : [];
  const users =
    memberships.length > 0
      ? await prisma.authUser.findMany({
          where: { id: { in: memberships.map((membership) => membership.clerkUserId) } },
          select: { id: true, name: true },
        })
      : [];
  const byId = new Map(users.map((u) => [u.id, { id: u.id, name: u.name ?? "" }]));
  return tasks.map((t) => ({
    ...t,
    assignee: t.assigneeId ? (byId.get(t.assigneeId) ?? null) : null,
  }));
}

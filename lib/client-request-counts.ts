import { prisma } from "@/lib/prisma";
import {
  decidePathAccess,
  type MembershipAuthority,
} from "@/lib/section-permissions";

/**
 * Open client requests per project: the rows /app/portal/requests lists
 * (assigned to the producer, not done), counted by project for the badge on
 * the project list.
 *
 * Null when this membership cannot open that list. A count is data, and a
 * count hidden only in the component would still be served to a member who
 * could not read the rows behind it.
 */
export async function openClientRequestCounts(
  authority: MembershipAuthority,
): Promise<Map<string, number> | null> {
  if (!decidePathAccess("/app/portal/requests", authority).allow) return null;
  const rows = await prisma.portalTask.groupBy({
    by: ["projectId"],
    where: { assignedTo: "producer", status: { not: "done" } },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [row.projectId, row._count._all]));
}

import { prisma } from "@/lib/prisma";

/**
 * The Owner on a wrap collection note, a wrap issue and a traffic version
 * variant: a person on this workspace who is accountable for the row.
 *
 * WHAT WAS WRONG. `ownerUserId` was free text. The forms asked a producer to
 * type an "Owner user ID", which nobody knows, and the tables then printed
 * `User ${ownerUserId.slice(0, 8)}`, a truncation that only makes sense over
 * an opaque cuid, while nothing in the product ever put a cuid there. The
 * guided example seeded the string "example-producer", so every new workspace
 * was taught that typing a name into a field labelled "user ID" was the point,
 * and then read the result back as "User example-".
 *
 * WHAT IT MEANS NOW. The column holds an AuthUser id: the same value
 * Membership.clerkUserId carries and the same one a session travels under
 * (session.uid). The forms pick from the workspace's active members, the write
 * routes refuse anything else, and the tables resolve the id to that person's
 * name.
 *
 * WHY IT IS STILL A BARE COLUMN, not a relation. AuthUser is a PLATFORM model
 * and every owner-bearing model here is tenant-SCOPED, so no user-id column in
 * this schema is a relation: Task.assigneeId, ProjectMember.userId and
 * MembershipInvite.invitedByUserId are all plain strings resolved after the
 * query. lib/task-assignees.ts is the same seam for tasks, and
 * tests/platform/wrap-owner-assignment.integration.test.ts pins the column
 * shape after `ownerUser: { connect }` 500'd in production.
 */

/**
 * True when `userId` is an ACTIVE member of the caller's workspace.
 *
 * Call inside a tenant scope: the scoped client stamps tenantId, so this asks
 * about THIS workspace's roster and no other. That is what makes "Owner is
 * someone here" true at the API rather than only in the picker.
 */
export async function isWorkspaceMember(userId: string): Promise<boolean> {
  const membership = await prisma.membership.findFirst({
    where: { clerkUserId: userId, status: "ACTIVE" },
    select: { id: true },
  });
  return membership !== null;
}

/**
 * Display names for a set of owner ids, keyed by id. Ids that name nobody are
 * absent from the map rather than present with a placeholder, so the caller
 * decides what an unresolved value should read as (see `ownerLabel`).
 *
 * Resolved against AuthUser, NOT against Membership. Removing someone from a
 * workspace DELETES their Membership row, so a Membership join would make the
 * notes they still own snap back to printing a raw id the moment they left.
 * AuthUser outlives the membership, so their name keeps showing. This is the
 * same read hot-costs and lib/task-assignees.ts already do.
 */
export async function resolveOwnerNames(
  ownerUserIds: ReadonlyArray<string | null>,
): Promise<Map<string, string>> {
  const ids = [
    ...new Set(ownerUserIds.filter((id): id is string => Boolean(id))),
  ];
  if (ids.length === 0) return new Map();
  const users = await prisma.authUser.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, email: true },
  });
  // Email is the fallback an AuthUser with no name gets everywhere else it is
  // shown, including /api/app/users, which fills this same picker.
  return new Map(users.map((user) => [user.id, user.name || user.email]));
}

/**
 * What a table prints in the Owner cell for a row that HAS an owner. The null
 * case stays with the caller, because the two wrap tables word it differently
 * ("Unassigned" on issues, "--" on collections).
 *
 * An id that resolves to nobody prints as stored, whole. Those are the legacy
 * free-text values, a name somebody typed before this was a picker, and
 * showing them as typed is the only honest reading. Truncating them was the
 * original defect: eight characters of "example-producer" is "example-", and
 * "User example-" tells a producer nothing at all.
 */
export function ownerLabel(
  ownerUserId: string,
  names: ReadonlyMap<string, string>,
): string {
  return names.get(ownerUserId) ?? ownerUserId;
}

/**
 * Deterministic, tenant-scoped cast suggestions for a project: the cast this
 * workspace books most often (excluding the project's own roster), backfilled
 * with the tenant's most recently booked cast members. No LLM call; every
 * number here traces to a ProjectCast or CastMember row.
 */
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";

export interface CastSuggestion {
  castMemberId: string;
  name: string;
  photoUrl: string | null;
  instagramHandle: string | null;
  followerCount: number | null;
  projectCount: number;
  lastBooked: string | null;
  reason: string;
}

export interface ProjectCastSuggestions {
  items: CastSuggestion[];
}

export async function projectCastSuggestions(projectId: string): Promise<ProjectCastSuggestions> {
  const { tenantId } = requireTenant();

  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId, deletedAt: null },
    select: { id: true },
  });
  if (!project) {
    throw new Error("Project not found");
  }

  const roster = await prisma.projectCast.findMany({
    where: { projectId },
    select: { castMemberId: true },
  });
  const rosterCastMemberIds = new Set(roster.map((row) => row.castMemberId));

  const grouped = await prisma.projectCast.groupBy({
    by: ["castMemberId"],
    where: {
      tenantId,
      projectId: { not: projectId },
      project: { deletedAt: null },
    },
    _count: { _all: true },
    orderBy: { _count: { castMemberId: "desc" } },
    take: 40,
  });

  const frequencyIds = grouped
    .map((row) => row.castMemberId)
    .filter((id) => !rosterCastMemberIds.has(id));
  const countByCastMemberId = new Map(grouped.map((row) => [row.castMemberId, row._count._all]));

  const backfillCandidates = await prisma.castMember.findMany({
    where: { tenantId, deletedAt: null },
    select: {
      id: true,
      name: true,
      photoUrl: true,
      instagramHandle: true,
      followerCount: true,
      lastBooked: true,
    },
    orderBy: [{ lastBooked: { sort: "desc", nulls: "last" } }, { name: "asc" }],
    take: 40,
  });
  const backfillById = new Map(backfillCandidates.map((cm) => [cm.id, cm]));

  const frequencyDetails = frequencyIds.length
    ? await prisma.castMember.findMany({
        where: { id: { in: frequencyIds }, tenantId, deletedAt: null },
        select: {
          id: true,
          name: true,
          photoUrl: true,
          instagramHandle: true,
          followerCount: true,
        },
      })
    : [];
  const frequencyDetailById = new Map(frequencyDetails.map((cm) => [cm.id, cm]));

  const items: CastSuggestion[] = [];
  const seen = new Set<string>();

  const frequencyOrdered = frequencyIds
    .map((id) => frequencyDetailById.get(id))
    .filter((cm): cm is NonNullable<typeof cm> => Boolean(cm))
    .sort((a, b) => {
      const countDelta = (countByCastMemberId.get(b.id) ?? 0) - (countByCastMemberId.get(a.id) ?? 0);
      if (countDelta !== 0) return countDelta;
      return a.name.localeCompare(b.name);
    });

  for (const cm of frequencyOrdered) {
    if (items.length >= 8) break;
    if (seen.has(cm.id)) continue;
    seen.add(cm.id);
    const count = countByCastMemberId.get(cm.id) ?? 0;
    items.push({
      castMemberId: cm.id,
      name: cm.name,
      photoUrl: cm.photoUrl,
      instagramHandle: cm.instagramHandle,
      followerCount: cm.followerCount,
      projectCount: count,
      lastBooked: backfillById.get(cm.id)?.lastBooked?.toISOString() ?? null,
      reason: `Cast on ${count} project${count === 1 ? "" : "s"}`,
    });
  }

  for (const cm of backfillCandidates) {
    if (items.length >= 8) break;
    if (seen.has(cm.id) || rosterCastMemberIds.has(cm.id)) continue;
    seen.add(cm.id);
    const reason = cm.lastBooked
      ? `Booked ${cm.lastBooked.toLocaleDateString("en-US", { month: "short", year: "numeric" })}`
      : "In your cast list";
    items.push({
      castMemberId: cm.id,
      name: cm.name,
      photoUrl: cm.photoUrl,
      instagramHandle: cm.instagramHandle,
      followerCount: cm.followerCount,
      projectCount: countByCastMemberId.get(cm.id) ?? 0,
      lastBooked: cm.lastBooked?.toISOString() ?? null,
      reason,
    });
  }

  return { items };
}

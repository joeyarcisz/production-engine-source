/**
 * Deterministic, tenant-scoped crew suggestions for a project: the crew this
 * workspace books most often (excluding the project's own roster), and the
 * positions the roster still lacks for its project type. No LLM call; every
 * number here traces to a ProjectCrew row.
 */
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { crewRoleMatches } from "@/lib/crew-role-match";

export interface CrewSuggestion {
  crewMemberId: string;
  name: string;
  role: string;
  dayRate: number | null;
  kitFee: number | null;
  projectCount: number;
  fillsPosition: string | null;
}

export interface ProjectCrewSuggestions {
  positions: string[];
  frequent: CrewSuggestion[];
}

/**
 * Short realistic crew lists per project type, drawn only from CREW_ROLES.
 * "other" is the fallback for an unknown or missing project type.
 */
export const CREW_POSITIONS_BY_PROJECT_TYPE: Record<string, readonly string[]> = {
  commercial: [
    "Director",
    "Director of Photography",
    "AC / 1st AC",
    "Gaffer",
    "Key Grip",
    "Sound Mixer",
    "Producer",
    "Production Assistant",
  ],
  "brand-film": [
    "Director",
    "Director of Photography",
    "AC / 1st AC",
    "Gaffer",
    "Sound Mixer",
    "Producer",
    "Editor",
  ],
  "social-media": [
    "Director",
    "Camera Operator",
    "Sound Mixer",
    "Producer",
    "Editor",
  ],
  corporate: [
    "Director",
    "Camera Operator",
    "Sound Mixer",
    "Producer",
    "Production Assistant",
  ],
  documentary: [
    "Director",
    "Director of Photography",
    "Sound Mixer",
    "Producer",
    "Editor",
    "Boom Operator",
  ],
  event: [
    "Camera Operator",
    "Sound Mixer",
    "Producer",
    "Production Assistant",
    "Editor",
  ],
  "product-demo": [
    "Director",
    "Camera Operator",
    "Gaffer",
    "Sound Mixer",
    "Producer",
  ],
  "music-video": [
    "Director",
    "Director of Photography",
    "AC / 1st AC",
    "Gaffer",
    "Key Grip",
    "Sound Mixer",
    "Producer",
    "Wardrobe Stylist",
    "Colorist",
  ],
  testimonial: [
    "Director",
    "Camera Operator",
    "Sound Mixer",
    "Production Assistant",
  ],
  training: [
    "Director",
    "Camera Operator",
    "Sound Mixer",
    "Producer",
  ],
  narrative: [
    "Director",
    "Director of Photography",
    "1st AD",
    "AC / 1st AC",
    "Gaffer",
    "Key Grip",
    "Sound Mixer",
    "Producer",
    "Script Supervisor",
  ],
  other: [
    "Director",
    "Camera Operator",
    "Sound Mixer",
    "Producer",
  ],
};

/**
 * Positions this project type expects that no roster row already fills, in
 * the order they appear in CREW_POSITIONS_BY_PROJECT_TYPE.
 */
export function missingPositions(
  projectType: string | null | undefined,
  roster: { role: string }[],
): string[] {
  const key = projectType && CREW_POSITIONS_BY_PROJECT_TYPE[projectType] ? projectType : "other";
  const positions = CREW_POSITIONS_BY_PROJECT_TYPE[key];
  return positions.filter(
    (position) => !roster.some((row) => crewRoleMatches(row.role, null, position)),
  );
}

export class ProjectCrewSuggestionsError extends Error {}

export async function projectCrewSuggestions(projectId: string): Promise<ProjectCrewSuggestions> {
  const { tenantId } = requireTenant();

  const project = await prisma.project.findFirst({
    where: { id: projectId, tenantId, deletedAt: null },
    select: { id: true, projectType: true },
  });
  if (!project) {
    throw new ProjectCrewSuggestionsError("Project not found");
  }

  const roster = await prisma.projectCrew.findMany({
    where: { projectId },
    select: { role: true, crewMemberId: true },
  });
  const rosterCrewMemberIds = new Set(
    roster.map((row) => row.crewMemberId).filter((id): id is string => Boolean(id)),
  );

  const positions = missingPositions(project.projectType, roster).slice(0, 8);

  const grouped = await prisma.projectCrew.groupBy({
    by: ["crewMemberId"],
    where: {
      tenantId,
      crewMemberId: { not: null },
      projectId: { not: projectId },
      project: { deletedAt: null },
    },
    _count: { _all: true },
    orderBy: { _count: { crewMemberId: "desc" } },
    take: 40,
  });

  const candidateIds = grouped
    .map((row) => row.crewMemberId)
    .filter((id): id is string => Boolean(id) && !rosterCrewMemberIds.has(id as string));

  const crewMembers = candidateIds.length
    ? await prisma.crewMember.findMany({
        where: { id: { in: candidateIds }, deletedAt: null },
        select: {
          id: true,
          name: true,
          role: true,
          headlinePosition: true,
          dayRateCents: true,
          kitFeeCents: true,
        },
      })
    : [];
  const crewMemberById = new Map(crewMembers.map((cm) => [cm.id, cm]));
  const countByCrewMemberId = new Map(
    grouped.map((row) => [row.crewMemberId as string, row._count._all]),
  );

  const frequent: CrewSuggestion[] = candidateIds
    .map((id) => crewMemberById.get(id))
    .filter((cm): cm is NonNullable<typeof cm> => Boolean(cm))
    .map((cm) => {
      const fillsPosition =
        positions.find((position) => crewRoleMatches(cm.role, cm.headlinePosition, position)) ?? null;
      return {
        crewMemberId: cm.id,
        name: cm.name,
        role: cm.role,
        dayRate: cm.dayRateCents != null ? cm.dayRateCents / 100 : null,
        kitFee: cm.kitFeeCents != null ? cm.kitFeeCents / 100 : null,
        projectCount: countByCrewMemberId.get(cm.id) ?? 0,
        fillsPosition,
      };
    })
    .sort((a, b) => {
      if (Boolean(a.fillsPosition) !== Boolean(b.fillsPosition)) {
        return a.fillsPosition ? -1 : 1;
      }
      if (b.projectCount !== a.projectCount) return b.projectCount - a.projectCount;
      return a.name.localeCompare(b.name);
    })
    .slice(0, 8);

  return { positions, frequent };
}

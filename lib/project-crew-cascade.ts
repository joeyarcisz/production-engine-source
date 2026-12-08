import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";

/**
 * Dedupe key for a crew row across the project roster, a call sheet, and a
 * schedule day. Prefers the linked CrewMember id; falls back to a lowercased
 * name+role pair so manually-typed crew (no CrewMember linkage) still match.
 * Mirrors crewDedupeKey in lib/shoot-day.ts.
 */
function crewDedupeKey(row: {
  crewMemberId: string | null;
  name: string;
  role: string;
}): string {
  return row.crewMemberId
    ? `id:${row.crewMemberId}`
    : `nm:${row.name.trim().toLowerCase()}|${row.role.trim().toLowerCase()}`;
}

export interface ImportProjectCrewResult {
  /** Crew calls created on this call sheet. */
  imported: number;
  /** Roster rows not imported because they were already on the sheet or a duplicate. */
  skipped: number;
  /** Total project roster size considered. */
  total: number;
}

/**
 * Copy a project's crew roster onto one call sheet as CrewCall rows.
 *
 * Names and roles only. CrewCall has no rate column by design, so no pay
 * information can reach the (everyone-sees) call sheet. Manually-typed roster
 * crew (crewMemberId === null) ARE included; duplicates already on the sheet,
 * or repeated within the roster, are skipped via the shared name+role dedupe
 * key. Additive only: never deletes or overwrites existing crew calls.
 *
 * Shared by the per-sheet Import Project Crew route and the project-level
 * Sync Roster route so the two can never diverge.
 */
export async function importProjectCrewToCallSheet(callSheet: {
  id: string;
  projectId: string;
  scheduleDayId: string | null;
}): Promise<ImportProjectCrewResult> {
  const projectCrew = await prisma.projectCrew.findMany({
    where: { projectId: callSheet.projectId },
  });

  const existingCalls = await prisma.crewCall.findMany({
    where: { callSheetId: callSheet.id },
    select: { crewMemberId: true, name: true, role: true },
  });
  const existingKeys = new Set(existingCalls.map(crewDedupeKey));

  const seenKeys = new Set<string>();
  const newCrew = projectCrew.filter((pc) => {
    const key = crewDedupeKey(pc);
    if (existingKeys.has(key) || seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });

  if (newCrew.length === 0) {
    return { imported: 0, skipped: projectCrew.length, total: projectCrew.length };
  }

  let defaultCallTime = "";
  if (callSheet.scheduleDayId) {
    const scheduleDay = await prisma.scheduleDay.findFirst({
      where: { id: callSheet.scheduleDayId },
      select: { startTime: true },
    });
    if (scheduleDay && scheduleDay.startTime) {
      defaultCallTime = scheduleDay.startTime;
    }
  }

  await prisma.crewCall.createMany({
    data: newCrew.map((pc) => ({
      tenantId: requireTenant().tenantId,
      callSheetId: callSheet.id,
      crewMemberId: pc.crewMemberId,
      name: pc.name,
      role: pc.role,
      callTime: defaultCallTime,
    })),
  });

  return {
    imported: newCrew.length,
    skipped: projectCrew.length - newCrew.length,
    total: projectCrew.length,
  };
}

import { unionCrewRows, type CallSheetCrewRow } from "./call-sheet-key-contacts";
import type { CrewCallEntry } from "./production-types";

type InheritedCrewSource = {
  id: string;
  crewMemberId: string | null;
  name: string;
  role: string;
  callTime?: string | null;
  crewMember?: { phone: string | null; email: string | null } | null;
};

/** Safe fields only: project/day notes can contain private deal terms. */
export const INHERITED_CALL_SHEET_CREW_SELECT = {
  id: true,
  crewMemberId: true,
  name: true,
  role: true,
  crewMember: { select: { phone: true, email: true } },
} as const;

export function inheritedCallSheetCrew(source: {
  scheduleDay?: { crewAssignments: InheritedCrewSource[] } | null;
  project: { projectCrew: InheritedCrewSource[] };
}): CallSheetCrewRow[] {
  const row = (crew: InheritedCrewSource, prefix: "sca" | "pc"): CallSheetCrewRow => ({
    id: `${prefix}:${crew.id}`,
    crewMemberId: crew.crewMemberId,
    name: crew.name,
    role: crew.role,
    callTime: prefix === "sca" ? (crew.callTime ?? null) : null,
    phone: crew.crewMember?.phone ?? null,
    email: crew.crewMember?.email ?? null,
    notes: null,
  });
  return [
    ...(source.scheduleDay?.crewAssignments ?? []).map((crew) => row(crew, "sca")),
    ...source.project.projectCrew.map((crew) => row(crew, "pc")),
  ];
}

/** Identity must remain identical to unionCrewRows, including manual-name rules. */
export function crewIdentity(row: Pick<CallSheetCrewRow, "crewMemberId" | "name" | "role">): string {
  return row.crewMemberId
    ? `m:${row.crewMemberId}`
    : `nr:${row.name.trim().toLowerCase()}::${row.role.trim().toLowerCase()}`;
}

/** Document crew, separate from persisted CrewCall writes and send recipients. */
export function resolveCallSheetCrew(source: {
  crewCalls: CrewCallEntry[];
  inheritedCrew?: CallSheetCrewRow[];
}): CallSheetCrewRow[] {
  return unionCrewRows([
    source.crewCalls.map((crew) => ({
      id: `cc:${crew.id}`,
      crewMemberId: crew.crewMemberId,
      name: crew.name,
      role: crew.role,
      callTime: crew.callTime,
      notes: crew.notes ?? null,
      phone: crew.phone ?? null,
      email: crew.email ?? null,
    })),
    source.inheritedCrew ?? [],
  ]);
}

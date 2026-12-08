/**
 * Key contacts for a call sheet, derived from the crew.
 *
 * Shared by the printed sheet (lib/call-sheet-print.tsx), which falls back
 * to this scan when the producer has not written CallSheetKeyContact rows,
 * and by the key-contacts route's "Sync from crew", which writes those rows
 * from the same scan so the editor and the printed sheet name the same
 * people.
 */

export type CallSheetCrewRow = {
  id: string;
  crewMemberId: string | null;
  name: string;
  role: string;
  callTime: string | null;
  phone: string | null;
  email: string | null;
  /**
   * The note the producer typed beside this person on the call sheet itself.
   * Only CrewCall.notes fills this. ScheduleCrewAssignment and ProjectCrew
   * also have a notes column, and both are deliberately left null by callers.
   */
  notes: string | null;
};

/**
 * One row per person across the call sheet's own crew calls, the shoot day's
 * assignments and the project roster. Earlier sources win; later ones only
 * fill blanks.
 */
export function unionCrewRows(sources: CallSheetCrewRow[][]): CallSheetCrewRow[] {
  const seen = new Map<string, CallSheetCrewRow>();
  for (const source of sources) {
    for (const row of source) {
      const key = row.crewMemberId
        ? `m:${row.crewMemberId}`
        : `nr:${row.name.trim().toLowerCase()}::${row.role.trim().toLowerCase()}`;
      const existing = seen.get(key);
      if (!existing) {
        seen.set(key, row);
      } else {
        seen.set(key, {
          ...existing,
          callTime: existing.callTime ?? row.callTime,
          phone: existing.phone ?? row.phone,
          email: existing.email ?? row.email,
          notes: existing.notes ?? row.notes,
        });
      }
    }
  }
  return [...seen.values()];
}

export const KEY_CONTACT_ROLES: { label: string; match: RegExp; exclude?: RegExp }[] =
  [
    {
      label: "Director",
      match: /\bdirector\b/i,
      exclude:
        /\b(director of photography|art director|asst director|assistant director|set decorator)\b/i,
    },
    { label: "Producer", match: /\bproducer\b/i },
    { label: "DP", match: /\b(dp|director of photography|cinematographer)\b/i },
    { label: "1st AD", match: /\b1st\s+ad|first\s+ad\b/i },
    { label: "Production Coordinator", match: /\bproduction\s+coordinator\b/i },
  ];

export type PickedKeyContact = {
  role: string;
  name: string | null;
  phone: string | null;
  email: string | null;
};

export function pickKeyContacts(
  crew: CallSheetCrewRow[],
  fallback: { director: string | null; producer: string | null },
): PickedKeyContact[] {
  return KEY_CONTACT_ROLES.map(({ label, match, exclude }) => {
    const found = crew.find(
      (r) => match.test(r.role) && (!exclude || !exclude.test(r.role)),
    );
    let name = found?.name ?? null;
    if (!name && label === "Director") name = fallback.director;
    if (!name && label === "Producer") name = fallback.producer;
    return {
      role: label,
      name,
      phone: found?.phone ?? null,
      email: found?.email ?? null,
    };
  }).filter((c) => c.name || c.phone || c.email);
}

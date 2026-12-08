/**
 * One reading of a project location's status, shared by the create and update
 * routes.
 *
 * Both routes had their own copy that fell back to SCOUTING for anything it did
 * not recognize. That fallback is what hid the real bug: the type had been
 * given LocationStatus's vocabulary, so the Locations tab's "Needs Permit" and
 * "Needs attention" options were unrecognized, and picking either returned 200
 * and stored Scouting. The producer saw their choice revert with no error.
 *
 * A caller who sends nothing still gets the default. A caller who names a
 * status this type cannot hold is now told so, because silently storing a
 * different one is the failure that took a schema fix to find.
 */
import { ProjectLocationStatus } from "@prisma/client";

export const DEFAULT_PROJECT_LOCATION_STATUS = ProjectLocationStatus.SCOUTING;

const VALUES = new Set<string>(Object.values(ProjectLocationStatus));

export type ProjectLocationStatusParse =
  /** `status` is null when the caller sent no value and wants the default. */
  | { ok: true; status: ProjectLocationStatus | null }
  | { ok: false; allowed: string[] };

export function parseProjectLocationStatus(
  value: unknown,
): ProjectLocationStatusParse {
  if (value === null || value === undefined) return { ok: true, status: null };
  if (typeof value !== "string") return { ok: false, allowed: [...VALUES] };
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, status: null };
  // "needs permit" and "needs-permit" are the same choice as NEEDS_PERMIT.
  const normalized = trimmed.toUpperCase().replace(/[\s-]+/g, "_");
  return VALUES.has(normalized)
    ? { ok: true, status: normalized as ProjectLocationStatus }
    : { ok: false, allowed: [...VALUES] };
}

/** The 400 body both routes answer with, so the message cannot drift. */
export function projectLocationStatusError(allowed: string[]) {
  return { error: `Status must be one of: ${allowed.join(", ")}` };
}

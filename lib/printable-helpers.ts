/**
 * Shared helpers for browser-print Printable* components in
 * components/admin/production/. Extracted so formatting, department
 * grouping, and column-balancing logic stay consistent across
 * PrintableCallSheet, PrintableTalentCallSheet, PrintableScheduleDay,
 * and PrintableShotList.
 *
 * The visual CSS lives inline in each Printable (scoped class names with
 * @media print rules so browser-print captures them), this lib only
 * exports data-shaping logic.
 */

import type { ScheduleBlockType } from "@prisma/client";

export const DEPARTMENTS = [
  "Production",
  "Camera",
  "Grip & Electric",
  "Sound",
  "Art",
  "Wardrobe",
  "Hair & Makeup",
  "Transport",
  "Other",
] as const;

export type Department = (typeof DEPARTMENTS)[number];

/**
 * Assigns a department based on the crew member's role string. Used to
 * group the crew list on call sheets. Must stay in sync with the regex
 * used in the server-side PDF renderers (components/documents/pdf/
 * CallSheetRenderer.tsx) so browser-print and PDF output group identically.
 */
function getDepartment(role: string): Department {
  const r = role.toLowerCase();
  if (
    /\b(director|producer|1st ad|2nd ad|ad\b|coordinator|supervisor|pa\b|production assistant)/i.test(
      r,
    )
  )
    return "Production";
  if (
    /\b(dp|camera|cinematographer|1st ac|2nd ac|ac\b|dit|b-cam|steadicam|gimbal|drone|operator|focus)/i.test(
      r,
    )
  )
    return "Camera";
  if (/\b(gaffer|grip|electric|bbe|bbg|best boy|dolly|rigg)/i.test(r))
    return "Grip & Electric";
  if (/\b(sound|boom|mixer|audio|utility)/i.test(r)) return "Sound";
  if (/\b(design|art|dresser|props|scenic)/i.test(r)) return "Art";
  if (/\b(wardrobe|stylist|costume)/i.test(r)) return "Wardrobe";
  if (/\b(hmu|makeup|hair|grooming|mua)/i.test(r)) return "Hair & Makeup";
  if (/\b(transport|driver|captain)/i.test(r)) return "Transport";
  return "Other";
}

/**
 * Groups a flat crew-call list by department, preserving the canonical
 * department ordering and omitting any empty departments.
 */
export function groupCrewByDepartment<T extends { role: string }>(
  crew: T[],
): Array<{ department: Department; members: T[] }> {
  const grouped: Record<Department, T[]> = {
    Production: [],
    Camera: [],
    "Grip & Electric": [],
    Sound: [],
    Art: [],
    Wardrobe: [],
    "Hair & Makeup": [],
    Transport: [],
    Other: [],
  };
  for (const member of crew) {
    const dept = getDepartment(member.role);
    grouped[dept].push(member);
  }
  return DEPARTMENTS.filter((d) => grouped[d].length > 0).map((dept) => ({
    department: dept,
    members: grouped[dept],
  }));
}

/**
 * Formats "07:30" → "7:30 AM". Returns the raw input if unparseable, and
 * null, not "", when there is no time to render.
 *
 * Callers depend on that null. The print files chain fallbacks through `??`
 * (call-sheet-print falls back from the call sheet's own lunchTime to the
 * producer's meal row) and feed PrintMetaGrid, whose cells are `string | null`
 * and drop on falsiness. An empty string satisfies `??` and would silently
 * swallow the fallback. Render sites that need a string use `?? ""`.
 */
export function formatTime(time: string | null | undefined): string | null {
  if (!time) return null;
  const [h, m] = time.split(":").map(Number);
  if (isNaN(h) || isNaN(m)) return time;
  const period = h >= 12 ? "PM" : "AM";
  const hour = h % 12 || 12;
  return `${hour}:${m.toString().padStart(2, "0")} ${period}`;
}

/**
 * Formats "2026-04-15T12:00:00.000Z" → "Wednesday, April 15, 2026".
 *
 * These render inside CLIENT components (browser print), which cannot read the
 * tenant scope, so the workspace's zone is passed in as an argument. The "UTC"
 * default is the honest fallback for a caller that has not threaded one yet:
 * it is not a claim that UTC is correct. Shoot dates are stored at NOON UTC, so
 * a UTC render is already tomorrow for a workspace far enough east and a crew
 * member reads the wrong day off a printed page.
 */
export function formatDateLong(
  iso: string | Date | null | undefined,
  timeZone = "UTC",
): string {
  if (!iso) return "TBD";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return d.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone,
  });
}

/**
 * Short date: "Apr 15, 2026". Same timezone contract as formatDateLong.
 */
export function formatDateShort(
  iso: string | Date | null | undefined,
  timeZone = "UTC",
): string {
  if (!iso) return "TBD";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone,
  });
}

/**
 * Canonical schedule-block labels shared between server-rendered PDFs and
 * browser-print components so naming stays identical.
 */
/**
 * The shot a schedule block covers, in one line: "1A (WS) 50mm Dolly".
 *
 * The producer's schedule editor and the shared copy at /sds/[token] both draw
 * this, and they were hand-written twins with only one of them written. The
 * editor showed number, size, lens and movement on every block; the shared
 * schedule selected no shot at all, so a 1st AD holding the copy that was
 * actually sent could not tell which shot a block was for, or match it against
 * the shot list sent with it.
 */
export function shotSummary(
  shot:
    | {
        shotNumber: string;
        size?: string | null;
        lens?: string | null;
        movement?: string | null;
      }
    | null
    | undefined,
): string | null {
  if (!shot) return null;
  return [
    shot.shotNumber,
    shot.size ? `(${shot.size})` : null,
    shot.lens,
    shot.movement,
  ]
    .filter(Boolean)
    .join(" ");
}

export const BLOCK_LABELS: Record<ScheduleBlockType, string> = {
  CREW_CALL: "Crew Call",
  LOAD_IN: "Load In",
  SAFETY_MEETING: "Safety Meeting",
  TALENT_ARRIVAL: "Talent Arrival",
  HMU: "Hair & Makeup",
  WARDROBE: "Wardrobe",
  BLOCKING_REHEARSAL: "Blocking / Rehearsal",
  SHOT: "Shot",
  SETUP_RESET: "Setup / Reset",
  MEAL_BREAK: "Meal",
  COMPANY_MOVE: "Company Move",
  CLIENT_REVIEW: "Client Review",
  WRAP_LOAD_OUT: "Wrap / Load Out",
  CUSTOM: "Custom",
};

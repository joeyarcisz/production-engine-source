/**
 * One ordered list of a project's shoot days, shared by every surface that
 * needs to say "Day 2 of 3".
 *
 * A shoot day is a ScheduleDay. A call sheet is a document ABOUT a shoot day,
 * so counting call sheets to get the day index is wrong: on a three-day job
 * with one call sheet built, that sheet rendered "Day 1 of 1" and the Advance
 * Schedule block claimed there was no next day. Crew read that on set. Both
 * now derive from ScheduleDay.
 *
 * Orphan call sheets (scheduleDayId null) count as their own day unless a day
 * schedule explicitly attaches them on that same calendar day. Projects that
 * never built a schedule keep working; see the CallSheet dup-field note in
 * prisma/schema.prisma for why orphans exist.
 *
 * PE seams vs the donor:
 *  - Tenancy: every read here is a `findMany`, which the lib/tenant-scope
 *    Prisma extension rewrites with the ambient tenant. Callers must already
 *    be inside a tenant scope (the print body enters one via `withTenant`
 *    before calling in, so the public /cs/[token] view is covered too).
 *  - Dates: shoot dates are written at noon UTC by every writer
 *    (`new Date(body.shootDate + "T12:00:00Z")`). Calendar-day identity and
 *    ordering therefore go through `shootDayKey`, which uses
 *    `formatAdminDateIso` (the tenant's wall-clock zone) rather than
 *    `toISOString().slice(0, 10)`.
 */
import { prisma } from "@/lib/prisma";
import { formatAdminDateIso } from "@/lib/dates";

export interface ProjectShootDay {
  /** Stable React key: the schedule day id, or the orphan call sheet id. */
  key: string;
  /** 1-based position in the project's shoot, ordered by date. */
  dayNumber: number;
  /** Shoot date, stored noon-UTC by every writer. */
  date: Date;
  /** Calendar day in the tenant's wall-clock zone, YYYY-MM-DD. */
  dateKey: string;
  scheduleDayId: string | null;
  callSheetId: string | null;
  /** Call sheet's call time when a sheet exists, else the shoot day's start. */
  callTime: string | null;
  wrapTime: string | null;
  locationName: string | null;
  locationAddress: string | null;
  locationId: string | null;
  /** Call sheet status, or null when the day has no call sheet yet. */
  callSheetStatus: string | null;
}

export type ShootDayInput = Omit<ProjectShootDay, "dayNumber" | "dateKey">;

/**
 * The calendar day a shoot date belongs to, in the producer's wall-clock zone.
 * Never `toISOString().slice(0, 10)`: that renders a UTC day, which is not the
 * day the crew was on set.
 */
export function shootDayKey(date: Date): string {
  return formatAdminDateIso(date);
}

/**
 * Order the merged rows and stamp 1-based day numbers. Pure so the ordering
 * and labelling rules can be tested without a database.
 */
export function buildShootDays(rows: ShootDayInput[]): ProjectShootDay[] {
  // Date first, then key, so two days on the same date keep a stable order
  // across renders instead of flipping with Postgres row order.
  const sorted = [...rows].sort((a, b) => {
    const diff = a.date.getTime() - b.date.getTime();
    return diff !== 0 ? diff : a.key.localeCompare(b.key);
  });
  return sorted.map((d, i) => ({
    ...d,
    dayNumber: i + 1,
    dateKey: shootDayKey(d.date),
  }));
}

/** Position of one call sheet in the project's shoot, or null when unknown. */
export function findShootDayForCallSheet(
  days: ProjectShootDay[],
  callSheetId: string,
): ProjectShootDay | null {
  return days.find((d) => d.callSheetId === callSheetId) ?? null;
}

/**
 * "N of M" for the printed Day cell and the editor's Day of Shoot field, or
 * null when the project's shoot span genuinely cannot be determined.
 *
 * Returning null is deliberate. A call sheet is a document a crew member acts
 * on; an omitted Day cell is honest, "Day 1 of 1" on a three-day shoot is not.
 */
export function shootDayLabel(
  days: ProjectShootDay[],
  callSheetId: string,
): string | null {
  const day = findShootDayForCallSheet(days, callSheetId);
  if (!day) return null;
  return `${day.dayNumber} of ${days.length}`;
}

export interface LodgingStay {
  hotelName: string;
  address: string | null;
  checkInAt: Date | null;
  checkOutAt: Date | null;
}

export interface CallSheetHotel {
  propertyName: string;
  address: string | null;
}

/**
 * The hotels a call sheet's Hotel block should print, deduped by property.
 *
 * Pure and separate from the print body because this decides whether a SAFETY
 * document shows crew where they are sleeping, and the two ways it used to get
 * that wrong are both invisible on the page:
 *
 *  1. It compared `shootDate.toISOString().slice(0, 10)` against the same slice
 *     of each stay. Shoot dates are stored at NOON UTC, so for a workspace at
 *     UTC+12 or further east the UTC day is already tomorrow. The stay window
 *     then straddled the wrong day and a single-night stay matched nothing:
 *     the whole Hotel block vanished from the printed sheet while the day label
 *     two lines up, which goes through shootDayKey, still read correctly. Both
 *     sides now go through shootDayKey, so one document keeps one calendar.
 *  2. A stay with no checkout was skipped outright. A hotel with a TBD checkout
 *     is still where the crew sleeps; treating it as open-ended and printing it
 *     is the honest read. Only a missing CHECK-IN leaves nothing to compare.
 *
 * Callers must already be inside a tenant scope stamped with the workspace's
 * timezone: shootDayKey resolves it from there.
 */
export function hotelsForShootDay(
  shootDate: Date,
  stays: LodgingStay[],
): CallSheetHotel[] {
  const shootYmd = shootDayKey(shootDate);
  const byProperty = new Map<string, CallSheetHotel>();
  for (const stay of stays) {
    if (!stay.checkInAt) continue;
    const checkIn = shootDayKey(stay.checkInAt);
    const checkOut = stay.checkOutAt ? shootDayKey(stay.checkOutAt) : null;
    if (checkIn > shootYmd) continue;
    if (checkOut !== null && checkOut < shootYmd) continue;
    const key = `${stay.hotelName}::${stay.address ?? ""}`.toLowerCase();
    if (!byProperty.has(key)) {
      byProperty.set(key, {
        propertyName: stay.hotelName,
        address: stay.address,
      });
    }
  }
  return [...byProperty.values()];
}

/** Every shoot day strictly after the given one, in order. */
export function daysAfter(
  days: ProjectShootDay[],
  dayNumber: number,
): ProjectShootDay[] {
  return days.filter((d) => d.dayNumber > dayNumber);
}

/**
 * Every shoot day on a project, ordered by date, with its call sheet attached
 * when one exists. Days without a call sheet are included: they are exactly the
 * days a producer still has to build, and the days crew still need to see.
 */
export async function getProjectShootDays(
  projectId: string,
): Promise<ProjectShootDay[]> {
  const [scheduleDays, orphanCallSheets] = await Promise.all([
    prisma.scheduleDay.findMany({
      where: { projectId },
      orderBy: { date: "asc" },
      select: {
        id: true,
        date: true,
        startTime: true,
        wrapTime: true,
        locationName: true,
        locationAddress: true,
        locationId: true,
        shootDaySchedule: { select: { callSheetId: true } },
        callSheet: {
          select: {
            id: true,
            callTime: true,
            wrapTime: true,
            locationName: true,
            locationAddress: true,
            locationId: true,
            status: true,
          },
        },
      },
    }),
    prisma.callSheet.findMany({
      where: { projectId, scheduleDayId: null },
      orderBy: { shootDate: "asc" },
      select: {
        id: true,
        shootDate: true,
        callTime: true,
        wrapTime: true,
        locationName: true,
        locationAddress: true,
        locationId: true,
        status: true,
      },
    }),
  ]);

  const orphanById = new Map(orphanCallSheets.map((cs) => [cs.id, cs]));
  const attachedOrphanIds = new Set<string>();
  const scheduledRows = scheduleDays.map((d) => {
    const attachedId = d.shootDaySchedule?.callSheetId;
    const candidate = attachedId ? orphanById.get(attachedId) : undefined;
    const attached = !d.callSheet && candidate && shootDayKey(candidate.shootDate) === shootDayKey(d.date)
      ? candidate
      : null;
    const callSheet = d.callSheet ?? attached;
    if (attached) attachedOrphanIds.add(attached.id);
    return {
      key: d.id,
      date: d.date,
      scheduleDayId: d.id,
      callSheetId: callSheet?.id ?? null,
      callTime: callSheet?.callTime ?? d.startTime ?? null,
      wrapTime: callSheet?.wrapTime ?? d.wrapTime ?? null,
      locationName: callSheet?.locationName ?? d.locationName ?? null,
      locationAddress: callSheet?.locationAddress ?? d.locationAddress ?? null,
      locationId: callSheet?.locationId ?? d.locationId ?? null,
      callSheetStatus: callSheet?.status ?? null,
    };
  });

  return buildShootDays([
    ...scheduledRows,
    ...orphanCallSheets.filter((cs) => !attachedOrphanIds.has(cs.id)).map((cs) => ({
      key: cs.id,
      date: cs.shootDate,
      scheduleDayId: null,
      callSheetId: cs.id,
      callTime: cs.callTime,
      wrapTime: cs.wrapTime,
      locationName: cs.locationName,
      locationAddress: cs.locationAddress,
      locationId: cs.locationId,
      callSheetStatus: cs.status as string,
    })),
  ]);
}

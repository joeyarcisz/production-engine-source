import type { CallSheetStatus } from "@prisma/client";
import { assertRelationTenantOrThrow } from "@/lib/admin-auth";
import { prisma } from "./prisma";
import { requireTenant } from "./tenant-context";
import { emitScheduleDay } from "./api-v1/webhook-payloads";

/**
 * Unified "shoot day" service layer.
 *
 * Background: three models overlap for a single shoot day
 *   - ScheduleDay (the anchor row, authoritative for date/times/location)
 *   - CallSheet (the distributable document, 1:1 with ScheduleDay)
 *   - ShootDaySchedule (the block-by-block run of show)
 *
 * ScheduleDay and CallSheet duplicate date/time/location fields, and crew
 * appears as both ScheduleCrewAssignment (on the day) and CrewCall (on the
 * sheet). Without a service layer, producers (and the Assistant Producer)
 * have to choose which table to write to, and the two silently drift.
 *
 * This module is that service layer. All shoot-day mutations go through
 * these helpers; the two (or three) underlying writes happen atomically
 * inside a Prisma transaction so the models stay coherent. ShootDaySchedule
 * is intentionally out of scope, it models a different concern (block-
 * level run-of-show) and has no duplicated fields.
 *
 * The canonical id for a shoot day is the ScheduleDay's id.
 */

export interface ShootDayCallSheet {
  id: string;
  status: CallSheetStatus;
  parkingNotes: string | null;
  weatherSummary: string | null;
  weatherTemp: string | null;
  sunrise: string | null;
  sunset: string | null;
  lunchTime: string | null;
  hospitalName: string | null;
  hospitalAddress: string | null;
  hospitalPhone: string | null;
  hospitalDistance: string | null;
  specialInstructions: string | null;
  generalNotes: string | null;
  shareToken: string | null;
  shareExpiresAt: Date | null;
}

export interface ShootDayCrew {
  id: string;
  crewMemberId: string | null;
  name: string;
  role: string;
  callTime: string | null;
  rate: number | null;
  notes: string | null;
}

export interface ShootDayEquipment {
  id: string;
  itemName: string;
  category: string | null;
  quantity: number;
  dailyRate: number | null;
  notes: string | null;
}

export interface ShootDay {
  id: string;
  projectId: string;
  date: Date;
  startTime: string;
  wrapTime: string | null;
  locationName: string | null;
  locationAddress: string | null;
  locationId: string | null;
  notes: string | null;
  label: string | null;
  sortOrder: number;
  callSheet: ShootDayCallSheet | null;
  crew: ShootDayCrew[];
  equipment: ShootDayEquipment[];
}

/** Anchor fields: live on ScheduleDay, mirrored to CallSheet when one exists. */
export interface ShootDayAnchorFields {
  date?: Date;
  startTime?: string;
  wrapTime?: string | null;
  locationName?: string | null;
  locationAddress?: string | null;
  locationId?: string | null;
  notes?: string | null;
  label?: string | null;
}

/** Call-sheet-only fields: only written when a CallSheet exists. */
export interface ShootDayCallSheetFields {
  parkingNotes?: string | null;
  weatherSummary?: string | null;
  weatherTemp?: string | null;
  sunrise?: string | null;
  sunset?: string | null;
  lunchTime?: string | null;
  hospitalName?: string | null;
  hospitalAddress?: string | null;
  hospitalPhone?: string | null;
  hospitalDistance?: string | null;
  specialInstructions?: string | null;
  generalNotes?: string | null;
  status?: CallSheetStatus;
}

export type UpdateShootDayInput = ShootDayAnchorFields &
  ShootDayCallSheetFields;

export interface AddCrewInput {
  crewMemberId?: string | null;
  name: string;
  role: string;
  callTime?: string | null;
  rate?: number | null;
  notes?: string | null;
}

/**
 * Fetch a unified ShootDay view for the given ScheduleDay id. Merges the
 * anchor row, its optional CallSheet, crew, and equipment into a single
 * object. Returns null when the schedule day doesn't exist.
 */
export async function getShootDay(
  scheduleDayId: string,
): Promise<ShootDay | null> {
  const row = await prisma.scheduleDay.findFirst({
    where: { id: scheduleDayId },
    include: {
      callSheet: true,
      crewAssignments: true,
      equipmentAssignments: true,
    },
  });
  if (!row) return null;

  return {
    id: row.id,
    projectId: row.projectId,
    date: row.date,
    startTime: row.startTime,
    wrapTime: row.wrapTime,
    locationName: row.locationName,
    locationAddress: row.locationAddress,
    locationId: row.locationId,
    notes: row.notes,
    label: row.label,
    sortOrder: row.sortOrder,
    callSheet: row.callSheet
      ? {
          id: row.callSheet.id,
          status: row.callSheet.status,
          parkingNotes: row.callSheet.parkingNotes,
          weatherSummary: row.callSheet.weatherSummary,
          weatherTemp: row.callSheet.weatherTemp,
          sunrise: row.callSheet.sunrise,
          sunset: row.callSheet.sunset,
          lunchTime: row.callSheet.lunchTime,
          hospitalName: row.callSheet.hospitalName,
          hospitalAddress: row.callSheet.hospitalAddress,
          hospitalPhone: row.callSheet.hospitalPhone,
          hospitalDistance: row.callSheet.hospitalDistance,
          specialInstructions: row.callSheet.specialInstructions,
          generalNotes: row.callSheet.generalNotes,
          shareToken: row.callSheet.shareToken,
          shareExpiresAt: row.callSheet.shareExpiresAt,
        }
      : null,
    crew: row.crewAssignments.map((c) => ({
      id: c.id,
      crewMemberId: c.crewMemberId,
      name: c.name,
      role: c.role,
      callTime: c.callTime,
      // PE seam (C2): row stores integer cents; payload stays donor dollars.
      rate: c.rateCents != null ? c.rateCents / 100 : null,
      notes: c.notes,
    })),
    equipment: row.equipmentAssignments.map((e) => ({
      id: e.id,
      itemName: e.itemName,
      category: e.category,
      quantity: e.quantity,
      // PE seam (C2): row stores integer cents; payload stays donor dollars.
      dailyRate: e.dailyRateCents != null ? e.dailyRateCents / 100 : null,
      notes: e.notes,
    })),
  };
}

/**
 * Update a shoot day atomically across ScheduleDay and (if present) its
 * linked CallSheet. Anchor fields (startTime, wrapTime, location, label)
 * are written to both sides so they never drift; call-sheet-only fields
 * are written to CallSheet only, and silently ignored when no CallSheet
 * is linked (TODO: surface a warning to the caller in that case).
 *
 * ScheduleDay.notes and CallSheet.generalNotes are NOT synced: they're
 * intentionally distinct: notes is internal scheduling, generalNotes is
 * crew-facing. Pass `notes` to update the anchor; pass `generalNotes` to
 * update the call sheet.
 */
export async function updateShootDay(
  scheduleDayId: string,
  input: UpdateShootDayInput,
): Promise<ShootDay> {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.scheduleDay.findUnique({
      where: { id: scheduleDayId },
      include: { callSheet: true },
    });
    if (!existing) {
      throw new Error("Shoot day not found");
    }

    const anchorData: Record<string, unknown> = {};
    if (input.date !== undefined) anchorData.date = input.date;
    if (input.startTime !== undefined) anchorData.startTime = input.startTime;
    if (input.wrapTime !== undefined) anchorData.wrapTime = input.wrapTime;
    if (input.locationName !== undefined)
      anchorData.locationName = input.locationName;
    if (input.locationAddress !== undefined)
      anchorData.locationAddress = input.locationAddress;
    // Client-supplied RELATION FK. updateShootDay is reached from
    // app/api/production/shoot-days/[id] with the raw request body, and the
    // location is read back through `include: { location: true }` on
    // production/schedule and production/callsheets/[id]. Guarding HERE rather
    // than only in the route protects every caller.
    if (input.locationId !== undefined)
      anchorData.locationId = await assertRelationTenantOrThrow(
        tx.location,
        input.locationId,
        "Location",
      );
    if (input.notes !== undefined) anchorData.notes = input.notes;
    if (input.label !== undefined) anchorData.label = input.label;

    if (Object.keys(anchorData).length > 0) {
      await tx.scheduleDay.update({
        where: { id: scheduleDayId },
        data: anchorData,
      });
      await emitScheduleDay(tx, "schedule_day_updated", scheduleDayId);
    }

    if (existing.callSheet) {
      const callSheetData: Record<string, unknown> = {};
      // Mirror anchor fields (CallSheet.callTime is ScheduleDay.startTime,
      // CallSheet.shootDate is ScheduleDay.date).
      if (input.date !== undefined) callSheetData.shootDate = input.date;
      if (input.startTime !== undefined)
        callSheetData.callTime = input.startTime;
      if (input.wrapTime !== undefined) callSheetData.wrapTime = input.wrapTime;
      if (input.locationName !== undefined)
        callSheetData.locationName = input.locationName;
      if (input.locationAddress !== undefined)
        callSheetData.locationAddress = input.locationAddress;
      if (input.locationId !== undefined)
        callSheetData.locationId = await assertRelationTenantOrThrow(
          tx.location,
          input.locationId,
          "Location",
        );
      // Call-sheet-only fields
      if (input.parkingNotes !== undefined)
        callSheetData.parkingNotes = input.parkingNotes;
      if (input.weatherSummary !== undefined)
        callSheetData.weatherSummary = input.weatherSummary;
      if (input.weatherTemp !== undefined)
        callSheetData.weatherTemp = input.weatherTemp;
      if (input.sunrise !== undefined) callSheetData.sunrise = input.sunrise;
      if (input.sunset !== undefined) callSheetData.sunset = input.sunset;
      if (input.lunchTime !== undefined)
        callSheetData.lunchTime = input.lunchTime;
      if (input.hospitalName !== undefined)
        callSheetData.hospitalName = input.hospitalName;
      if (input.hospitalAddress !== undefined)
        callSheetData.hospitalAddress = input.hospitalAddress;
      if (input.hospitalPhone !== undefined)
        callSheetData.hospitalPhone = input.hospitalPhone;
      if (input.hospitalDistance !== undefined)
        callSheetData.hospitalDistance = input.hospitalDistance;
      if (input.specialInstructions !== undefined)
        callSheetData.specialInstructions = input.specialInstructions;
      if (input.generalNotes !== undefined)
        callSheetData.generalNotes = input.generalNotes;
      if (input.status !== undefined) callSheetData.status = input.status;

      if (Object.keys(callSheetData).length > 0) {
        await tx.callSheet.update({
          where: { id: existing.callSheet.id },
          data: callSheetData,
        });
      }
    }
  });

  const refreshed = await getShootDay(scheduleDayId);
  if (!refreshed) {
    throw new Error("Shoot day vanished after update");
  }
  return refreshed;
}

/**
 * Add a crew row to the shoot day. Always writes to ScheduleCrewAssignment;
 * if the day has a linked CallSheet, also writes a matching CrewCall so the
 * distributable call sheet stays in sync. CrewCall.callTime falls back to
 * ScheduleDay.startTime when the caller doesn't specify one, matching the
 * existing per-role-then-day-default behavior of the call sheet UI.
 */
export async function addCrewToShootDay(
  scheduleDayId: string,
  input: AddCrewInput,
): Promise<ShootDayCrew> {
  return prisma.$transaction(async (tx) => {
    const day = await tx.scheduleDay.findUnique({
      where: { id: scheduleDayId },
      include: { callSheet: true },
    });
    if (!day) {
      throw new Error("Shoot day not found");
    }

    const crewAssignment = await tx.scheduleCrewAssignment.create({
      data: {
        tenantId: requireTenant().tenantId,
        scheduleDayId,
        // Client-supplied RELATION FK: addCrewToShootDay has three callers
        // (schedule/[id]/crew twice, shoot-days/[id]/crew), so the check lives
        // here where none of them can skip it.
        crewMemberId: await assertRelationTenantOrThrow(
          tx.crewMember,
          input.crewMemberId,
          "Crew member",
        ),
        name: input.name,
        role: input.role,
        callTime: input.callTime ?? null,
        // PE seam (C2): payload is donor dollars; the row stores integer cents.
        rateCents: input.rate != null ? Math.round(input.rate * 100) : null,
        notes: input.notes ?? null,
      },
    });

    if (day.callSheet) {
      await tx.crewCall.create({
        data: {
          tenantId: requireTenant().tenantId,
          callSheetId: day.callSheet.id,
          crewMemberId: await assertRelationTenantOrThrow(
            tx.crewMember,
            input.crewMemberId,
            "Crew member",
          ),
          name: input.name,
          role: input.role,
          callTime: input.callTime ?? day.startTime,
          notes: input.notes ?? null,
        },
      });
    }

    return {
      id: crewAssignment.id,
      crewMemberId: crewAssignment.crewMemberId,
      name: crewAssignment.name,
      role: crewAssignment.role,
      callTime: crewAssignment.callTime,
      // PE seam (C2): back to donor dollars for the caller.
      rate:
        crewAssignment.rateCents != null
          ? crewAssignment.rateCents / 100
          : null,
      notes: crewAssignment.notes,
    };
  });
}

/**
 * Reconcile an existing shoot day: copy ScheduleDay anchor values to the
 * linked CallSheet. Useful for one-off fixes when pre-service-layer data
 * has drifted. No-op when no CallSheet is linked.
 */
export async function syncShootDay(scheduleDayId: string): Promise<ShootDay> {
  await prisma.$transaction(async (tx) => {
    const day = await tx.scheduleDay.findUnique({
      where: { id: scheduleDayId },
      include: { callSheet: true },
    });
    if (!day) {
      throw new Error("Shoot day not found");
    }
    if (!day.callSheet) {
      return;
    }
    await tx.callSheet.update({
      where: { id: day.callSheet.id },
      data: {
        shootDate: day.date,
        callTime: day.startTime,
        wrapTime: day.wrapTime,
        locationName: day.locationName,
        locationAddress: day.locationAddress,
        locationId: day.locationId,
      },
    });
  });

  const refreshed = await getShootDay(scheduleDayId);
  if (!refreshed) {
    throw new Error("Shoot day vanished after sync");
  }
  return refreshed;
}

/**
 * Called from the legacy CallSheet PATCH route after it writes. Propagates
 * anchor-field changes UP to the linked ScheduleDay so the two sides don't
 * drift when the producer edits via the old call-sheet editor. No-op when
 * the call sheet isn't linked to a schedule day.
 *
 * This is the reverse direction of syncShootDay (which goes ScheduleDay ->
 * CallSheet). Kept separate so the direction is explicit at the call site.
 */
export async function propagateCallSheetAnchorToScheduleDay(
  callSheetId: string,
  anchor: {
    shootDate?: Date;
    callTime?: string;
    wrapTime?: string | null;
    locationName?: string | null;
    locationAddress?: string | null;
    locationId?: string | null;
  },
): Promise<void> {
  const cs = await prisma.callSheet.findFirst({
    where: { id: callSheetId },
    select: { scheduleDayId: true },
  });
  if (!cs?.scheduleDayId) return;

  const data: Record<string, unknown> = {};
  if (anchor.shootDate !== undefined) data.date = anchor.shootDate;
  if (anchor.callTime !== undefined) data.startTime = anchor.callTime;
  if (anchor.wrapTime !== undefined) data.wrapTime = anchor.wrapTime;
  if (anchor.locationName !== undefined)
    data.locationName = anchor.locationName;
  if (anchor.locationAddress !== undefined)
    data.locationAddress = anchor.locationAddress;
  if (anchor.locationId !== undefined) data.locationId = anchor.locationId;
  if (Object.keys(data).length === 0) return;

  const scheduleDayId = cs.scheduleDayId;
  await prisma.$transaction(async (tx) => {
    await tx.scheduleDay.update({
      where: { id: scheduleDayId },
      data,
    });
    await emitScheduleDay(tx, "schedule_day_updated", scheduleDayId);
  });
}

/**
 * Null-fill reconciliation for a linked ScheduleDay ↔ CallSheet pair.
 *
 * Unlike `syncShootDay` (which always overwrites CallSheet from
 * ScheduleDay) and `propagateCallSheetAnchorToScheduleDay` (which
 * requires the caller to know which fields to push), this helper:
 *
 *   - Only fills fields where ONE side is null/empty and the OTHER
 *     side has a value. Never overwrites a non-null value.
 *   - Records conflicts (both sides non-null but unequal) without
 *     touching them. The producer's edit history is preserved; the
 *     cron logs the conflict so it can be surfaced if needed.
 *
 * Built for the AP nightly cron: silently completes obvious gaps
 * across the producer's schedule without making judgment calls. If a
 * call sheet has a callTime but the schedule day's startTime is
 * blank, the time gets mirrored UP. If a schedule day has a confirmed
 * location but the call sheet hasn't received it yet, the location
 * gets mirrored DOWN.
 *
 * No-op when the schedule day has no linked CallSheet.
 *
 * Returns { filledFields, conflicts } for telemetry. Fields are
 * named by their canonical (ScheduleDay) names: date, startTime,
 * wrapTime, locationName, locationAddress, locationId.
 */
export interface ShootDayReconcileResult {
  /** Fields where exactly one side was null and the other was filled. */
  filledFields: string[];
  /** Fields where both sides had non-null but unequal values; left alone. */
  conflicts: string[];
  /** Direction of writes: "to_callsheet" | "to_scheduleday" | "both" | "none". */
  direction: "to_callsheet" | "to_scheduleday" | "both" | "none";
}

const SHOOT_DAY_FIELD_PAIRS = [
  { schedule: "date", callSheet: "shootDate" },
  { schedule: "startTime", callSheet: "callTime" },
  { schedule: "wrapTime", callSheet: "wrapTime" },
  { schedule: "locationName", callSheet: "locationName" },
  { schedule: "locationAddress", callSheet: "locationAddress" },
  { schedule: "locationId", callSheet: "locationId" },
] as const;

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string" && value.trim() === "") return true;
  return false;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date)
    return a.getTime() === b.getTime();
  return a === b;
}

export async function reconcileLinkedShootDay(
  scheduleDayId: string,
): Promise<ShootDayReconcileResult> {
  const day = await prisma.scheduleDay.findFirst({
    where: { id: scheduleDayId },
    include: { callSheet: true },
  });
  if (!day || !day.callSheet) {
    return { filledFields: [], conflicts: [], direction: "none" };
  }

  const filledFields: string[] = [];
  const conflicts: string[] = [];
  const scheduleUpdates: Record<string, unknown> = {};
  const callSheetUpdates: Record<string, unknown> = {};

  for (const pair of SHOOT_DAY_FIELD_PAIRS) {
    const scheduleValue = (day as unknown as Record<string, unknown>)[
      pair.schedule
    ];
    const callSheetValue = (
      day.callSheet as unknown as Record<string, unknown>
    )[pair.callSheet];
    const scheduleEmpty = isEmpty(scheduleValue);
    const callSheetEmpty = isEmpty(callSheetValue);

    if (scheduleEmpty && callSheetEmpty) continue;
    if (!scheduleEmpty && !callSheetEmpty) {
      if (!valuesEqual(scheduleValue, callSheetValue)) {
        conflicts.push(pair.schedule);
      }
      continue;
    }
    if (scheduleEmpty && !callSheetEmpty) {
      scheduleUpdates[pair.schedule] = callSheetValue;
      filledFields.push(pair.schedule);
    } else if (!scheduleEmpty && callSheetEmpty) {
      callSheetUpdates[pair.callSheet] = scheduleValue;
      filledFields.push(pair.schedule);
    }
  }

  const writingToSchedule = Object.keys(scheduleUpdates).length > 0;
  const writingToCallSheet = Object.keys(callSheetUpdates).length > 0;

  if (!writingToSchedule && !writingToCallSheet) {
    return {
      filledFields: [],
      conflicts,
      direction: "none",
    };
  }

  await prisma.$transaction(async (tx) => {
    if (writingToSchedule) {
      await tx.scheduleDay.update({
        where: { id: scheduleDayId },
        data: scheduleUpdates,
      });
      await emitScheduleDay(tx, "schedule_day_updated", scheduleDayId);
    }
    if (writingToCallSheet) {
      await tx.callSheet.update({
        where: { id: day.callSheet!.id },
        data: callSheetUpdates,
      });
    }
  });

  const direction: ShootDayReconcileResult["direction"] =
    writingToSchedule && writingToCallSheet
      ? "both"
      : writingToSchedule
        ? "to_scheduleday"
        : "to_callsheet";

  return { filledFields, conflicts, direction };
}

/**
 * Reconcile every linked ScheduleDay ↔ CallSheet pair on a project.
 * Aggregates per-pair `reconcileLinkedShootDay` results so a caller
 * (typically the AP nightly cron) can report at the project level.
 */
export interface ProjectReconcileSummary {
  projectId: string;
  pairsScanned: number;
  pairsFilled: number;
  totalFieldsFilled: number;
  totalConflicts: number;
  failed: number;
}

export async function reconcileProjectShootDays(
  projectId: string,
): Promise<ProjectReconcileSummary> {
  const days = await prisma.scheduleDay.findMany({
    where: { projectId, callSheet: { isNot: null } },
    select: { id: true },
  });

  let pairsFilled = 0;
  let totalFieldsFilled = 0;
  let totalConflicts = 0;
  let failed = 0;

  for (const day of days) {
    try {
      const result = await reconcileLinkedShootDay(day.id);
      if (result.filledFields.length > 0) {
        pairsFilled += 1;
        totalFieldsFilled += result.filledFields.length;
      }
      totalConflicts += result.conflicts.length;
    } catch {
      failed += 1;
    }
  }

  return {
    projectId,
    pairsScanned: days.length,
    pairsFilled,
    totalFieldsFilled,
    totalConflicts,
    failed,
  };
}

export interface CallSheetAutoDraftSummary {
  projectId: string;
  candidatesScanned: number;
  drafted: number;
  failed: number;
  skippedReason?: "no_existing_callsheet_pattern";
}

/**
 * Auto-create draft CallSheets for ScheduleDays that don't have one,
 * gated on a "producer uses CallSheets on this project" intent signal.
 * The signal is: the project already has at least one CallSheet
 * (any status). When that's true, every linked or unlinked ScheduleDay
 * gets a draft sheet mirroring its date / startTime / location fields.
 *
 * Why the intent gate: some projects don't use CallSheets (loose
 * scouting day, prep day, etc.). Auto-creating sheets on a project
 * the producer has never touched the CallSheet surface for would be
 * a doctrine miss (creating busywork for the producer to delete).
 * Mirroring an existing pattern is doctrine-aligned: the producer
 * already chose this workflow on the project.
 *
 * Each created sheet:
 *   - links to its ScheduleDay via scheduleDayId @unique
 *   - mirrors ScheduleDay.{date, startTime, wrapTime, locationName,
 *     locationAddress, locationId}
 *   - status defaults to "draft" (never sent)
 *
 * Idempotent: re-running on the same project skips ScheduleDays that
 * already have linked CallSheets. Race-safe via the @unique constraint
 * on scheduleDayId (concurrent creates fail one side, which we catch).
 */
export async function autoDraftMissingCallSheets(
  projectId: string,
): Promise<CallSheetAutoDraftSummary> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null },
    select: { id: true, tenantId: true },
  });
  if (!project) {
    return {
      projectId,
      candidatesScanned: 0,
      drafted: 0,
      failed: 0,
    };
  }

  const existingSheetCount = await prisma.callSheet.count({
    where: { projectId },
  });
  if (existingSheetCount === 0) {
    return {
      projectId,
      candidatesScanned: 0,
      drafted: 0,
      failed: 0,
      skippedReason: "no_existing_callsheet_pattern",
    };
  }

  const candidates = await prisma.scheduleDay.findMany({
    where: { projectId, callSheet: { is: null } },
    select: {
      id: true,
      date: true,
      startTime: true,
      wrapTime: true,
      locationName: true,
      locationAddress: true,
      locationId: true,
    },
  });

  let drafted = 0;
  let failed = 0;

  for (const d of candidates) {
    try {
      await prisma.callSheet.create({
        data: {
          tenantId: project.tenantId,
          projectId,
          scheduleDayId: d.id,
          shootDate: d.date,
          callTime: d.startTime,
          wrapTime: d.wrapTime ?? null,
          locationName: d.locationName ?? null,
          locationAddress: d.locationAddress ?? null,
          locationId: d.locationId,
          status: "draft",
        },
      });
      drafted += 1;
    } catch {
      // Most common cause: race with concurrent create (unique
      // constraint on scheduleDayId). Either way, treat as skip and
      // count separately so the cron summary surfaces it.
      failed += 1;
    }
  }

  return {
    projectId,
    candidatesScanned: candidates.length,
    drafted,
    failed,
  };
}

export interface CrewRosterReconcileResult {
  scheduleDayId: string;
  callSheetId: string | null;
  crewCallsCreated: number;
  scheduleAssignmentsCreated: number;
  skippedReason?: "no_linked_call_sheet";
}

function crewDedupeKey(row: {
  crewMemberId: string | null;
  name: string;
  role: string;
}): string {
  if (row.crewMemberId) return `id:${row.crewMemberId}`;
  return `nm:${row.name.trim().toLowerCase()}|${row.role.trim().toLowerCase()}`;
}

/**
 * For one linked ScheduleDay <-> CallSheet pair, ensure both sides
 * have a row per crew member. ScheduleCrewAssignments missing on the
 * CallSheet get mirrored as CrewCall rows; CrewCalls missing on the
 * ScheduleDay get mirrored as ScheduleCrewAssignments. Never deletes
 * or overwrites existing rows; only creates the missing direction.
 *
 * Dedupe key prefers crewMemberId; falls back to lowercased
 * name+role pair so manually-typed crew (no CrewMember linkage)
 * still match across the two sides.
 *
 * CrewCall.callTime is required by schema. When mirroring a sched
 * assignment with no per-row callTime, fall back to the
 * ScheduleDay's startTime.
 */
export async function reconcileLinkedCrewRoster(
  scheduleDayId: string,
): Promise<CrewRosterReconcileResult> {
  const day = await prisma.scheduleDay.findFirst({
    where: { id: scheduleDayId },
    select: {
      id: true,
      tenantId: true,
      startTime: true,
      callSheet: { select: { id: true } },
      crewAssignments: {
        select: {
          id: true,
          crewMemberId: true,
          name: true,
          role: true,
          callTime: true,
          notes: true,
        },
      },
    },
  });

  if (!day || !day.callSheet) {
    return {
      scheduleDayId,
      callSheetId: day?.callSheet?.id ?? null,
      crewCallsCreated: 0,
      scheduleAssignmentsCreated: 0,
      skippedReason: "no_linked_call_sheet",
    };
  }

  const callSheetId = day.callSheet.id;
  const crewCalls = await prisma.crewCall.findMany({
    where: { callSheetId },
    select: {
      id: true,
      crewMemberId: true,
      name: true,
      role: true,
      callTime: true,
      notes: true,
    },
  });

  const callsByKey = new Map<string, (typeof crewCalls)[number]>();
  for (const c of crewCalls) callsByKey.set(crewDedupeKey(c), c);

  const assignsByKey = new Map<string, (typeof day.crewAssignments)[number]>();
  for (const a of day.crewAssignments) assignsByKey.set(crewDedupeKey(a), a);

  let crewCallsCreated = 0;
  for (const a of day.crewAssignments) {
    const key = crewDedupeKey(a);
    if (callsByKey.has(key)) continue;
    try {
      await prisma.crewCall.create({
        data: {
          tenantId: day.tenantId,
          callSheetId,
          crewMemberId: a.crewMemberId ?? null,
          name: a.name,
          role: a.role,
          callTime: a.callTime?.trim() || day.startTime,
          notes: a.notes ?? null,
        },
      });
      crewCallsCreated += 1;
    } catch {
      // Race with concurrent create or other constraint failure. Count
      // as skipped; the next nightly run will retry.
    }
  }

  let scheduleAssignmentsCreated = 0;
  for (const c of crewCalls) {
    const key = crewDedupeKey(c);
    if (assignsByKey.has(key)) continue;
    try {
      await prisma.scheduleCrewAssignment.create({
        data: {
          tenantId: day.tenantId,
          scheduleDayId: day.id,
          crewMemberId: c.crewMemberId ?? null,
          name: c.name,
          role: c.role,
          callTime: c.callTime,
          notes: c.notes ?? null,
        },
      });
      scheduleAssignmentsCreated += 1;
    } catch {
      // Same race handling as above.
    }
  }

  return {
    scheduleDayId,
    callSheetId,
    crewCallsCreated,
    scheduleAssignmentsCreated,
  };
}

export interface ProjectCrewRosterReconcileSummary {
  projectId: string;
  pairsScanned: number;
  pairsTouched: number;
  totalCrewCallsCreated: number;
  totalScheduleAssignmentsCreated: number;
  failed: number;
}

/**
 * Walk every linked ScheduleDay <-> CallSheet pair on a project and
 * reconcile the crew roster on each. Counts pairsTouched separately
 * from pairsScanned so the nightly summary shows how many actually
 * had drift to fix.
 */
export async function reconcileProjectCrewRosters(
  projectId: string,
): Promise<ProjectCrewRosterReconcileSummary> {
  const days = await prisma.scheduleDay.findMany({
    where: { projectId, callSheet: { isNot: null } },
    select: { id: true },
  });

  let pairsTouched = 0;
  let totalCrewCallsCreated = 0;
  let totalScheduleAssignmentsCreated = 0;
  let failed = 0;

  for (const d of days) {
    try {
      const result = await reconcileLinkedCrewRoster(d.id);
      if (
        result.crewCallsCreated > 0 ||
        result.scheduleAssignmentsCreated > 0
      ) {
        pairsTouched += 1;
      }
      totalCrewCallsCreated += result.crewCallsCreated;
      totalScheduleAssignmentsCreated += result.scheduleAssignmentsCreated;
    } catch {
      failed += 1;
    }
  }

  return {
    projectId,
    pairsScanned: days.length,
    pairsTouched,
    totalCrewCallsCreated,
    totalScheduleAssignmentsCreated,
    failed,
  };
}

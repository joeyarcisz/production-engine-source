/**
 * Per-shoot-day planning cost.
 *
 * Sum of `ScheduleCrewAssignment.rate` plus `ScheduleEquipmentAssignment.dailyRate * quantity`
 * for a single ScheduleDay. This is a PLANNING number, not realized cost:
 *
 *   - excludes OT, doubletime, fringe, kit fees, meal penalties, turnaround
 *   - does not reconcile against actuals or the commitment ledger
 *   - does not move when a day is wrapped or a payroll is issued
 *
 * Treat it as "what the day is scheduled to cost on paper at base rates only,"
 * which is what producers compare while planning. Never call this Actual or
 * Forecast or Realized.
 *
 * Both `rate` and `dailyRate` are stored as bare-dollar integers on the
 * schedule models (verified empirically: see ScheduleDayDetailClient line 763
 * which renders `${crew.rate}` directly). Caller-facing format is the same
 * `.toLocaleString()` the detail view uses.
 */

export interface CrewRateLike {
  rate: number | null;
}

export interface EquipmentRateLike {
  dailyRate: number | null;
  quantity: number;
}

export function plannedDayCost(
  crewAssignments: CrewRateLike[] | null | undefined,
  equipmentAssignments: EquipmentRateLike[] | null | undefined,
): number {
  const crewSum = (crewAssignments ?? []).reduce(
    (sum, c) => sum + (c.rate ?? 0),
    0,
  );
  const equipSum = (equipmentAssignments ?? []).reduce(
    (sum, e) => sum + (e.dailyRate ?? 0) * e.quantity,
    0,
  );
  return crewSum + equipSum;
}

/** Helper-copy used wherever the planning-cost number is displayed. */
export const PLANNED_DAY_COST_LABEL = "Scheduled day rate";
export const PLANNED_DAY_COST_HELP =
  "Rate x roster only. Excludes OT, fringe, meal penalties, and actual payroll.";

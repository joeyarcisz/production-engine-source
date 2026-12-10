import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { parseClockTime, priceTimecardDay } from "@/lib/timecard-pay";

/**
 * Crew timecards on a job: one per crew line per shoot day, priced from the
 * line's working terms. The route layer owns auth and the closed-job rule;
 * this owns the shape, the pricing call and the call sheet suggestions.
 */

const clock = z.string().trim().min(1, "Enter a time.");
const optionalClock = z.string().trim().nullable().optional().transform((v) => (v ? v : null));

export const TimecardTimesSchema = z.object({
  callTime: clock,
  mealOutTime: optionalClock,
  mealInTime: optionalClock,
  wrapTime: clock,
  miles: z.number().int("Miles must be whole miles.").min(0).max(5000).nullable().optional(),
});

export const TimecardCreateSchema = TimecardTimesSchema.extend({
  projectCrewId: z.string().min(1),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a work date."),
});

export type TimecardTimes = z.input<typeof TimecardTimesSchema>;

/**
 * Call sheets carry both "07:00" and "7:00 AM". Returns "HH:MM" (24-hour) or
 * null, so a card always stores one format.
 */
export function normalizeClock(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const twelve = /^(\d{1,2}):(\d{2})\s*([AaPp])\.?[Mm]\.?$/.exec(trimmed);
  let hours: number;
  let minutes: number;
  if (twelve) {
    hours = Number(twelve[1]);
    minutes = Number(twelve[2]);
    if (hours < 1 || hours > 12) return null;
    const pm = twelve[3].toLowerCase() === "p";
    hours = (hours % 12) + (pm ? 12 : 0);
  } else {
    const plain = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
    if (!plain) return null;
    hours = Number(plain[1]);
    minutes = Number(plain[2]);
  }
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

type PricingLine = {
  dayRateCents: number | null;
  kitFeeCents: number | null;
  guaranteedHours: number | null;
  overtimeAfterHours: number | null;
  overtimeRatePercent: number | null;
  doubleTimeAfterHours: number | null;
  doubleTimeRatePercent: number | null;
  perDiemCents: number | null;
  mileageRateCents: number | null;
  mealPenaltyCents: number | null;
  mealPenaltyAfterHours: number | null;
};

export type TimecardPricedFields = {
  callTime: string;
  mealOutTime: string | null;
  mealInTime: string | null;
  wrapTime: string;
  miles: number | null;
  workedTenths: number;
  straightTenths: number;
  overtimeTenths: number;
  doubleTimeTenths: number;
  guaranteeApplied: boolean;
  laborCents: number;
  kitCents: number;
  perDiemCents: number;
  mileageCents: number;
  mealPenaltyCents: number;
  totalCents: number;
};

/**
 * The saved columns for a card, or a sentence for the producer. A line with
 * no day rate cannot be priced, and saying so beats a $0 timecard.
 */
export function priceTimecard(
  line: PricingLine,
  times: TimecardTimes,
):
  | { ok: true; data: TimecardPricedFields }
  | { ok: false; error: string } {
  if (line.dayRateCents == null) {
    return { ok: false, error: "Set a day rate on this crew line before logging hours." };
  }
  const callTime = normalizeClock(times.callTime);
  const wrapTime = normalizeClock(times.wrapTime);
  const mealOutTime = normalizeClock(times.mealOutTime);
  const mealInTime = normalizeClock(times.mealInTime);
  if (!callTime) return { ok: false, error: "Call time must look like 07:00 or 7:00 AM." };
  if (!wrapTime) return { ok: false, error: "Wrap time must look like 19:00 or 7:00 PM." };
  // The pay math reads equal times as a 24-hour day. On a timecard that is
  // almost always a typo, and pricing it would quietly bill a double day.
  if (callTime === wrapTime) return { ok: false, error: "Call and wrap are the same time. Check the wrap." };
  if (times.mealOutTime && !mealOutTime) return { ok: false, error: "Meal out must look like 13:00 or 1:00 PM." };
  if (times.mealInTime && !mealInTime) return { ok: false, error: "Meal in must look like 13:30 or 1:30 PM." };

  const priced = priceTimecardDay({
    callMinutes: parseClockTime(callTime)!,
    wrapMinutes: parseClockTime(wrapTime)!,
    mealOutMinutes: mealOutTime ? parseClockTime(mealOutTime) : null,
    mealInMinutes: mealInTime ? parseClockTime(mealInTime) : null,
    dayRateCents: line.dayRateCents,
    kitFeeCents: line.kitFeeCents,
    terms: line,
    miles: times.miles ?? null,
  });
  if ("error" in priced) return { ok: false, error: priced.error };
  return {
    ok: true,
    data: {
      callTime,
      mealOutTime,
      mealInTime,
      wrapTime,
      miles: times.miles ?? null,
      workedTenths: priced.workedTenths,
      straightTenths: priced.straightTenths,
      overtimeTenths: priced.overtimeTenths,
      doubleTimeTenths: priced.doubleTimeTenths,
      guaranteeApplied: priced.guaranteeApplied,
      laborCents: priced.laborCents,
      kitCents: priced.kitCents,
      perDiemCents: priced.perDiemCents,
      mileageCents: priced.mileageCents,
      mealPenaltyCents: priced.mealPenaltyCents,
      totalCents: priced.totalCents,
    },
  };
}

export function toDateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export type TimecardSuggestion = {
  projectCrewId: string;
  name: string;
  role: string;
  workDate: string;
  callTime: string | null;
  wrapTime: string | null;
};

/**
 * Shoot days a crew line was called for that have no card yet, with the call
 * sheet's times. A crew call names a directory crew member, so it maps to the
 * job's non-cancelled line for that person.
 */
export async function listTimecardSuggestions(projectId: string): Promise<TimecardSuggestion[]> {
  const [sheets, lines, cards] = await Promise.all([
    prisma.callSheet.findMany({
      where: { projectId },
      select: { shootDate: true, callTime: true, wrapTime: true, crewCalls: { select: { crewMemberId: true, callTime: true } } },
      orderBy: { shootDate: "asc" },
    }),
    prisma.projectCrew.findMany({
      where: { projectId, crewMemberId: { not: null } },
      select: { id: true, crewMemberId: true, name: true, role: true, bookingStatus: true },
    }),
    prisma.timecard.findMany({ where: { projectId }, select: { projectCrewId: true, workDate: true } }),
  ]);
  const lineByMember = new Map<string, (typeof lines)[number]>();
  for (const line of lines) {
    if (line.bookingStatus === "cancelled" || !line.crewMemberId) continue;
    if (!lineByMember.has(line.crewMemberId)) lineByMember.set(line.crewMemberId, line);
  }
  const logged = new Set(cards.map((c) => `${c.projectCrewId}|${toDateOnly(c.workDate)}`));
  const out: TimecardSuggestion[] = [];
  const seen = new Set<string>();
  for (const sheet of sheets) {
    const workDate = toDateOnly(sheet.shootDate);
    for (const call of sheet.crewCalls) {
      const line = call.crewMemberId ? lineByMember.get(call.crewMemberId) : undefined;
      if (!line) continue;
      const key = `${line.id}|${workDate}`;
      if (logged.has(key) || seen.has(key)) continue;
      seen.add(key);
      out.push({
        projectCrewId: line.id,
        name: line.name,
        role: line.role,
        workDate,
        callTime: normalizeClock(call.callTime) ?? normalizeClock(sheet.callTime),
        wrapTime: normalizeClock(sheet.wrapTime),
      });
    }
  }
  return out;
}

export const TIMECARD_LINE_SELECT = {
  id: true,
  name: true,
  role: true,
  dayRateCents: true,
  kitFeeCents: true,
  guaranteedHours: true,
  overtimeAfterHours: true,
  overtimeRatePercent: true,
  doubleTimeAfterHours: true,
  doubleTimeRatePercent: true,
  perDiemCents: true,
  mileageRateCents: true,
  mealPenaltyCents: true,
  mealPenaltyAfterHours: true,
} as const;

function hours(tenths: number): string {
  return (tenths / 10).toFixed(1);
}

function csvCell(value: string | number | null): string {
  let text = value == null ? "" : String(value);
  // Spreadsheet formula injection: a text cell that starts with a formula
  // character gets a leading quote. Numbers, and the plain formatted numbers
  // this file writes as strings (such as "-5.00"), stay numeric.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) {
    text = `'${text}`;
  }
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function timecardsCsv(
  rows: {
    workDate: Date;
    callTime: string;
    mealOutTime: string | null;
    mealInTime: string | null;
    wrapTime: string;
    workedTenths: number;
    straightTenths: number;
    overtimeTenths: number;
    doubleTimeTenths: number;
    guaranteeApplied: boolean;
    laborCents: number;
    kitCents: number;
    perDiemCents: number;
    mileageCents: number;
    mealPenaltyCents: number;
    totalCents: number;
    approvedAt: Date | null;
    projectCrew: { name: string; role: string };
  }[],
): string {
  const dollars = (cents: number) => (cents / 100).toFixed(2);
  const header = [
    "Name", "Role", "Date", "Call", "Meal out", "Meal in", "Wrap", "Hours worked",
    "Straight hours", "Overtime hours", "Double time hours", "Guarantee applied",
    "Labor", "Kit rental", "Per diem", "Mileage", "Meal penalty", "Total", "Approved",
  ];
  const lines = rows.map((r) =>
    [
      r.projectCrew.name, r.projectCrew.role, toDateOnly(r.workDate), r.callTime, r.mealOutTime, r.mealInTime, r.wrapTime,
      hours(r.workedTenths), hours(r.straightTenths), hours(r.overtimeTenths), hours(r.doubleTimeTenths),
      r.guaranteeApplied ? "yes" : "no", dollars(r.laborCents), dollars(r.kitCents), dollars(r.perDiemCents),
      dollars(r.mileageCents), dollars(r.mealPenaltyCents), dollars(r.totalCents), r.approvedAt ? "yes" : "no",
    ].map(csvCell).join(","),
  );
  return [header.join(","), ...lines].join("\n") + "\n";
}

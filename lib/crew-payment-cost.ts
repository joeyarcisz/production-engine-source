import { prisma } from "@/lib/prisma";
import {
  voidCommitmentLedgerEntry,
  writeCommitmentLedgerEntry,
} from "@/lib/commitment-ledger";
import { syncCrewPaySupersession } from "@/lib/crew-pay-supersession";

/**
 * Mirrors a ProjectCrew row's paid state into the commitment ledger.
 *
 * Marking a crew member paid on the Wrap panel flipped
 * `ProjectCrew.bookingStatus` and nothing else, so a project could show four
 * crew recorded paid and still report Costs So Far $0. Every finance surface
 * reads the ledger, so a payment that never reaches it never happened as far
 * as the money is concerned.
 *
 * UNITS: cents throughout. `ProjectCrew.dayRateCents`/`.kitFeeCents` and
 * `CommitmentLedgerEntry.amountCents` are all integer cents, so nothing here
 * multiplies or divides. (The donor stored dollars in all three and passed
 * them through the same way; the conversion is PE's C2 seam and it happens at
 * the API and page boundaries, not here.)
 */

export interface CrewRateFields {
  dayRateCents: number | null;
  kitFeeCents: number | null;
}

/**
 * True when someone has actually entered a rate, including an explicit zero.
 *
 * The null-vs-zero split is the whole point: a null rate means nobody typed a
 * number, which must not render as $0 next to a person marked paid. An
 * explicit 0 means the role costs nothing, which is a real answer.
 */
export function hasRecordedRate(crew: CrewRateFields): boolean {
  return crew.dayRateCents !== null || crew.kitFeeCents !== null;
}

/**
 * Total cents owed on one crew row, matching what the Wrap panel displays:
 * days worked times (day rate + kit fee). Before days were counted here the
 * ledger recorded one day for every crew member, so on a three-day shoot the
 * budget planned three days, the crew invoice billed three, and Costs So Far
 * showed one.
 */
export function crewPaidAmountCents(crew: CrewRateFields, daysWorked = 1): number {
  return daysWorked * ((crew.dayRateCents ?? 0) + (crew.kitFeeCents ?? 0));
}

/**
 * Pure counterpart of `crewDaysWorked`: the same rule the crew invoice creator
 * applies (components/documents/DocumentCreator.tsx). Distinct shoot dates of
 * the call sheets this person was called on; if none name them, every call
 * sheet on the project; with no call sheets at all, one day. Days come from
 * call sheets rather than the schedule because a call sheet is the record of
 * a day that actually happened.
 */
export function countCrewDaysWorked(
  callSheets: ReadonlyArray<{ shootDate: Date; crewMemberIds: ReadonlyArray<string | null> }>,
  crewMemberId: string | null,
): number {
  const called = crewMemberId
    ? callSheets.filter((sheet) => sheet.crewMemberIds.includes(crewMemberId))
    : [];
  const counted = called.length > 0 ? called : callSheets;
  const dates = new Set(counted.map((sheet) => sheet.shootDate.toISOString().slice(0, 10)));
  return Math.max(1, dates.size);
}

/** Days worked for one crew row, read from the project's call sheets. */
export async function crewDaysWorked(
  projectId: string,
  crewMemberId: string | null,
): Promise<number> {
  const sheets = await prisma.callSheet.findMany({
    where: { projectId },
    select: { shootDate: true, crewCalls: { select: { crewMemberId: true } } },
  });
  return countCrewDaysWorked(
    sheets.map((sheet) => ({
      shootDate: sheet.shootDate,
      crewMemberIds: sheet.crewCalls.map((call) => call.crewMemberId),
    })),
    crewMemberId,
  );
}

export type CrewCostSyncResult =
  | { action: "written"; amountCents: number }
  | { action: "voided" }
  | { action: "skipped"; reason: "no_rate" | "zero_amount" | "not_found" };

/**
 * Bring the ledger in line with a crew row's current state. Idempotent: the
 * ledger upserts on (tenantId, sourceType, sourceId, lifecycleStage), so
 * repeated calls settle on one row per crew member rather than double
 * counting.
 *
 * Called on every crew PATCH, not only on the paid transition, so editing a
 * rate after marking someone paid corrects the recorded cost instead of
 * leaving a stale number in the ledger.
 *
 * Runs inside the caller's tenant scope: the ledger helpers call
 * requireTenant() themselves, and the crew row is read through the scoped
 * client, so a crew id from another workspace resolves to not_found here
 * rather than writing a cross-tenant entry.
 */
export async function syncProjectCrewPaymentCost(
  crewId: string,
): Promise<CrewCostSyncResult> {
  const crew = await prisma.projectCrew.findFirst({
    where: { id: crewId },
    select: { projectId: true, crewMemberId: true },
  });
  const result = await writeProjectCrewPaymentCost(crewId);
  // The upsert below clears voidedAt, and un-marking paid changes whether
  // this person's bookings are settled, so every outcome re-asserts which of
  // their rows carries the money (lib/crew-pay-supersession.ts).
  if (crew?.crewMemberId) {
    await syncCrewPaySupersession(crew.projectId, crew.crewMemberId);
  }
  return result;
}

async function writeProjectCrewPaymentCost(
  crewId: string,
): Promise<CrewCostSyncResult> {
  const crew = await prisma.projectCrew.findFirst({
    where: { id: crewId },
    select: {
      id: true,
      projectId: true,
      crewMemberId: true,
      name: true,
      role: true,
      dayRateCents: true,
      kitFeeCents: true,
      bookingStatus: true,
    },
  });
  if (!crew) return { action: "skipped", reason: "not_found" };

  // Anything other than paid means there is no recorded cash-out. Void rather
  // than delete so an un-marked payment leaves an auditable trail, and so the
  // row comes back cleanly (voidedAt cleared) if they are re-marked paid.
  if (crew.bookingStatus !== "paid") {
    await voidCommitmentLedgerEntry(
      "project_crew",
      crew.id,
      "Crew member is no longer marked paid",
    );
    return { action: "voided" };
  }

  if (!hasRecordedRate(crew)) {
    // Paid with no rate on file. The honest ledger entry is no entry: we know
    // money moved but not how much, and inventing $0 would understate cost.
    // The Wrap panel shows the row either way, so the gap stays visible.
    return { action: "skipped", reason: "no_rate" };
  }

  const daysWorked = await crewDaysWorked(crew.projectId, crew.crewMemberId);
  const amountCents = crewPaidAmountCents(crew, daysWorked);
  if (amountCents <= 0) {
    return { action: "skipped", reason: "zero_amount" };
  }

  await writeCommitmentLedgerEntry({
    projectId: crew.projectId,
    sourceType: "project_crew",
    sourceId: crew.id,
    lifecycleStage: "paid",
    department: "Crew",
    label: `Crew paid: ${crew.name} (${crew.role})`,
    amountCents,
    paidAt: new Date(),
    metadata: {
      kind: "project_crew_payment",
      projectCrewId: crew.id,
      dayRateCents: crew.dayRateCents,
      kitFeeCents: crew.kitFeeCents,
      daysWorked,
    },
  });

  return { action: "written", amountCents };
}

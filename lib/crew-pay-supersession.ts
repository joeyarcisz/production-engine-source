/**
 * One person's pay on one project, counted once.
 *
 * lib/commitment-ledger.ts keeps one row per
 * (tenantId, sourceType, sourceId, lifecycleStage), and EFC, the burn report
 * and commitmentTotals() sum every live row across source types. Three
 * records can describe the same crew member's pay on the same project, each
 * under its own source:
 *
 * - a crew Booking writes a "booking" committed row at the booked rate;
 * - marking the roster line (ProjectCrew) paid writes a "project_crew" paid
 *   row (lib/crew-payment-cost.ts);
 * - marking their crew bill paid writes a "crew_invoice" paid row
 *   (lib/crew-invoice-mark-paid.ts, lib/quickbooks-sync.ts).
 *
 * Nothing linked them, so a gaffer paid $850 through both doors, with a $700
 * booking behind it, forecast $2,400: $1,700 spent and $700 still owed.
 *
 * The invariant, per (project, crew member):
 *
 *   1. A live paid crew bill carries the paid figure. The roster line's paid
 *      row is voided: the bill is what the person actually billed (days,
 *      overtime, per diem, mileage) and what QuickBooks pays, where the roster
 *      figure is our own days-times-rate estimate of it.
 *   2. Once a live paid row carries their pay, from either door, their crew
 *      bookings' committed rows are voided. Both paid doors price the whole
 *      project (every call sheet day), so the pay settles every booking on it.
 *
 * Rows are voided, never deleted. Reversal only un-voids rows this module
 * voided (matched on voidReason), and only while the source still stands: a
 * roster line still marked paid, a booking not cancelled.
 *
 * syncCrewPaySupersession() re-asserts the invariant and is idempotent. Call
 * it after anything that writes or voids one of those rows, inside the same
 * transaction when there is one. All amounts stay integer cents; nothing here
 * reads or changes an amount.
 */
import type { BookingStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { voidCommitmentLedgerEntry, writeCommitmentLedgerEntry } from "@/lib/commitment-ledger";

/** Satisfied by both the scoped client and a $transaction client. */
type SupersessionClient = Pick<
  typeof prisma,
  "commitmentLedgerEntry" | "booking" | "projectCrew"
>;

export const CREW_BILL_COUNTS_REASON = "Counted by the paid crew bill";
export const CREW_PAY_SETTLES_BOOKING_REASON = "Settled by paid crew pay";

export async function syncCrewPaySupersession(
  projectId: string,
  crewMemberId: string,
  client: SupersessionClient = prisma,
) {
  const { tenantId } = requireTenant();
  const now = new Date();

  const [paidBill, rosterRows, bookings] = await Promise.all([
    client.commitmentLedgerEntry.findFirst({
      where: {
        tenantId,
        projectId,
        sourceType: "crew_invoice",
        lifecycleStage: "paid",
        voidedAt: null,
        crewInvoice: { crewMemberId },
      },
      select: { id: true },
    }),
    client.projectCrew.findMany({
      where: { projectId, crewMemberId },
      select: { id: true, bookingStatus: true },
    }),
    client.booking.findMany({
      where: { projectId, crewMemberId },
      select: { id: true, status: true, cancelledAt: true },
    }),
  ]);

  // (1) The paid bill over the roster line's paid mark.
  const rosterIds = rosterRows.map((row) => row.id);
  const paidRosterIds = rosterRows
    .filter((row) => row.bookingStatus === "paid")
    .map((row) => row.id);
  const rosterPaidRows = {
    tenantId,
    projectId,
    sourceType: "project_crew",
    lifecycleStage: "paid",
  } satisfies Prisma.CommitmentLedgerEntryWhereInput;
  if (paidBill) {
    await client.commitmentLedgerEntry.updateMany({
      where: { ...rosterPaidRows, sourceId: { in: rosterIds }, voidedAt: null },
      data: { voidedAt: now, voidReason: CREW_BILL_COUNTS_REASON },
    });
  } else {
    await client.commitmentLedgerEntry.updateMany({
      where: { ...rosterPaidRows, sourceId: { in: paidRosterIds }, voidReason: CREW_BILL_COUNTS_REASON },
      data: { voidedAt: null, voidReason: null },
    });
  }

  // (2) Paid pay over the booked commitment.
  const paidRoster = paidBill
    ? null
    : await client.commitmentLedgerEntry.findFirst({
        where: { ...rosterPaidRows, sourceId: { in: rosterIds }, voidedAt: null },
        select: { id: true },
      });
  const bookingCommittedRows = {
    tenantId,
    projectId,
    sourceType: "booking",
    lifecycleStage: "committed",
  } satisfies Prisma.CommitmentLedgerEntryWhereInput;
  if (paidBill || paidRoster) {
    await client.commitmentLedgerEntry.updateMany({
      where: { ...bookingCommittedRows, sourceId: { in: bookings.map((b) => b.id) }, voidedAt: null },
      data: { voidedAt: now, voidReason: CREW_PAY_SETTLES_BOOKING_REASON },
    });
  } else {
    const standing = bookings.filter((b) => b.status !== "CANCELLED" && !b.cancelledAt);
    await client.commitmentLedgerEntry.updateMany({
      where: { ...bookingCommittedRows, sourceId: { in: standing.map((b) => b.id) }, voidReason: CREW_PAY_SETTLES_BOOKING_REASON },
      data: { voidedAt: null, voidReason: null },
    });
  }
}

/**
 * Write a booking's committed row, then let paid crew pay settle it. The
 * upsert clears voidedAt, so editing a booking that pay already settled would
 * otherwise bring its commitment back beside the paid row. A cancelled
 * booking carries no commitment at all, so it is voided instead: editing one
 * (notes, dates) must not bring its commitment back to life.
 */
export async function recordBookingCommitment(
  booking: {
    id: string;
    projectId: string;
    crewMemberId: string | null;
    rateCents: number | null;
    currency: string;
    status: BookingStatus;
    cancelledAt: Date | null;
  },
  label: string,
  client: SupersessionClient = prisma,
) {
  if (booking.status === "CANCELLED" || booking.cancelledAt) {
    await voidCommitmentLedgerEntry("booking", booking.id, "Booking cancelled", client);
  } else {
    await writeCommitmentLedgerEntry(
      {
        projectId: booking.projectId,
        sourceType: "booking",
        sourceId: booking.id,
        label,
        amountCents: booking.rateCents ?? 0,
        currency: booking.currency,
      },
      client,
    );
  }
  if (booking.crewMemberId) {
    await syncCrewPaySupersession(booking.projectId, booking.crewMemberId, client);
  }
}

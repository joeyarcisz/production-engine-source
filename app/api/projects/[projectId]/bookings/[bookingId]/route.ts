import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { authorizeRequest } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { bookingCancellationFields, bookingConflictWhere } from "@/lib/booking-resource";
import { voidCommitmentLedgerEntry } from "@/lib/commitment-ledger";
import { recordBookingCommitment } from "@/lib/crew-pay-supersession";
import { computeLockEventSnapshot, lockSnapshotFields, resolveBookingSubject } from "@/lib/people/lock-event";
import { zodMessage } from "@/lib/zod-message";

const schema = z.object({ startsAt: z.string().optional(), endsAt: z.string().optional(), rateCents: z.number().int().min(0).nullable().optional(), currency: z.string().length(3).optional(), notes: z.string().max(5000).nullable().optional(), status: z.enum(["SCOUTED", "CONTACTED", "NEGOTIATING", "BOOKED", "CONFIRMED", "CANCELLED"]).optional() });

async function PATCHInner(request: Request, { params }: { params: Promise<{ projectId: string; bookingId: string }> }) {
  const auth = await authorizeRequest(); if (auth) return auth;
  const { projectId, bookingId } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const old = await prisma.booking.findFirst({ where: { id: bookingId, projectId } });
  if (!old) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  const startsAt = parsed.data.startsAt ? new Date(parsed.data.startsAt) : old.startsAt;
  const endsAt = parsed.data.endsAt ? new Date(parsed.data.endsAt) : old.endsAt;
  if ((startsAt && !endsAt) || (!startsAt && endsAt) || (startsAt && endsAt && endsAt <= startsAt)) return NextResponse.json({ error: "Invalid booking window" }, { status: 400 });
  if (startsAt && endsAt && await prisma.booking.findFirst({ where: bookingConflictWhere({ tenantId: old.tenantId, resourceType: old.resourceType, resourceId: old.resourceId, startsAt, endsAt, excludeId: old.id }) })) return NextResponse.json({ error: "Resource has a conflicting booking" }, { status: 409 });
  // A booking often gets its rate here rather than at create: the producer
  // holds the date first and negotiates after. That is the lock, so this is
  // where the standing card gets snapshotted. Only when the booking has no
  // snapshot yet, because re-snapshotting on a later edit would compare the
  // June rate against September's standing card and report a variance that
  // never happened.
  let lockFields: Record<string, unknown> = {};
  if (parsed.data.rateCents != null && old.standingRateCardIdAtLock == null) {
    const subject = await resolveBookingSubject(old.id);
    if (subject) {
      lockFields = lockSnapshotFields(
        await computeLockEventSnapshot({
          personId: subject.personId,
          lockedDayRateCents: parsed.data.rateCents,
          serviceLabel: subject.serviceLabel,
        }),
      );
    }
  }
  const row = await prisma.$transaction(async tx => {
    const booking = await tx.booking.update({ where: { id: old.id }, data: { startsAt, endsAt, ...lockFields, ...(parsed.data.rateCents !== undefined ? { rateCents: parsed.data.rateCents } : {}), ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}), ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}), ...(parsed.data.currency !== undefined ? { currency: parsed.data.currency.toUpperCase() } : {}), ...bookingCancellationFields(old.status, parsed.data.status, new Date()) } });
    await recordBookingCommitment(booking, `Booking ${booking.resourceType}`, tx);
    return booking;
  });
  return NextResponse.json(row);
}
export const PATCH = withTenantRoute(PATCHInner);
async function DELETEInner(_request: Request, { params }: { params: Promise<{ projectId: string; bookingId: string }> }) { const auth = await authorizeRequest(); if (auth) return auth; const { projectId, bookingId } = await params; const row = await prisma.booking.findFirst({ where: { id: bookingId, projectId } }); if (!row) return NextResponse.json({ error: "Booking not found" }, { status: 404 }); if (row.status !== "CANCELLED") return NextResponse.json({ error: "Cancel the booking before removing it" }, { status: 409 }); await prisma.$transaction(async tx => { await tx.hold.updateMany({ where: { convertedBookingId: row.id }, data: { convertedBookingId: null } }); await tx.booking.delete({ where: { id: row.id } }); }); await voidCommitmentLedgerEntry("booking", bookingId, "Cancelled booking row removed"); return NextResponse.json({ ok: true }); }
export const DELETE = withTenantRoute(DELETEInner);

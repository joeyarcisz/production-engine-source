import { BookingResourceType } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertRelationTenant, authorizeRequest } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { resourceBelongsToTenant, bookingConflictWhere } from "@/lib/booking-resource";
import { assertValidWindow } from "@/lib/hold-status-machine";
import { ensureRosterRowForBooking } from "@/lib/project-crew-booking-link";
import { syncProjectCrewToBudgetLine } from "@/lib/project-crew-sync";
import { logError } from "@/lib/logger";
import { recordBookingCommitment } from "@/lib/crew-pay-supersession";
import { resolvePersonForCrewMember } from "@/lib/people/crew-person-link";
import { findCrewMemberConflicts } from "@/lib/people/crew-conflicts";
import { computeLockEventSnapshot, lockSnapshotFields } from "@/lib/people/lock-event";
import { zodMessage } from "@/lib/zod-message";

const genericSchema = z.object({ resourceType: z.nativeEnum(BookingResourceType), resourceId: z.string().cuid().nullable().optional(), gearItemId: z.string().cuid().nullable().optional(), startsAt: z.string(), endsAt: z.string(), rateCents: z.number().int().min(0).nullable().optional(), currency: z.string().length(3).default("USD"), notes: z.string().max(5000).nullable().optional(), allowConflict: z.boolean().default(false) });

async function donorShape(rows: Awaited<ReturnType<typeof prisma.booking.findMany>>) {
  const crewIds = rows.flatMap((row) => row.crewMemberId ? [row.crewMemberId] : []);
  const castIds = rows.flatMap((row) => row.castMemberId ? [row.castMemberId] : []);
  const [crew, cast] = await Promise.all([
    prisma.crewMember.findMany({ where: { id: { in: crewIds } }, select: { id: true, name: true, personId: true, person: { select: { id: true, displayName: true } } } }),
    prisma.castMember.findMany({ where: { id: { in: castIds } }, select: { id: true, name: true, personId: true, person: { select: { id: true, displayName: true } } } }),
  ]);
  const crewById = new Map(crew.map((row) => [row.id, row])); const castById = new Map(cast.map((row) => [row.id, row]));
  return rows.map((row) => ({ ...row, startDate: row.startsAt?.toISOString() ?? null, endDate: row.endsAt?.toISOString() ?? null, rate: row.rateCents, crewMember: row.crewMemberId ? crewById.get(row.crewMemberId) ?? null : null, castMember: row.castMemberId ? castById.get(row.castMemberId) ?? null : null }));
}

async function GET_inner(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await authorizeRequest(); if (denied) return denied; const { id } = await params;
  const rows = await prisma.booking.findMany({ where: { projectId: id }, orderBy: { startsAt: "asc" } });
  return NextResponse.json({ bookings: await donorShape(rows) });
}

async function POST_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await authorizeRequest(); if (denied) return denied; const { id } = await params; const body = await request.json().catch(() => ({})); const { tenantId } = requireTenant();
  if (!await prisma.project.findFirst({ where: { id }, select: { id: true } })) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  // Who is being booked arrives as EITHER `personId` (a Person that already
  // carries the projection) OR `crewMemberId` (a row from the crew directory).
  // The second form exists because Person is the canonical identity but the
  // crew directory is where producers actually search, and `CrewMember.personId`
  // is nullable with nothing on the write paths filling it. A personId-only
  // contract left every unlinked crew row searchable and unbookable.
  const requestedPersonId = typeof body.personId === "string" ? body.personId.trim() : "";
  const requestedCrewMemberId = typeof body.crewMemberId === "string" ? body.crewMemberId.trim() : "";

  if (requestedPersonId || requestedCrewMemberId) {
    // Client-supplied RELATION FK: `crewMemberId` reaches `data:` below, and
    // it also decides which Person gets created. Validate it in the caller's
    // tenant BEFORE it is used (the scoping extension never validates FKs
    // inside `data:`). check-tenancy rule H5.
    const deniedCrewMember = await assertRelationTenant(prisma.crewMember, requestedCrewMemberId || null);
    if (deniedCrewMember) return deniedCrewMember;

    // A crew row with no Person mints one and links it back, so a crew member
    // the producer can search is always a crew member the producer can book.
    let personId = requestedPersonId;
    if (!personId) {
      const link = await resolvePersonForCrewMember(requestedCrewMemberId, tenantId);
      if (!link) return NextResponse.json({ error: "Crew member not found" }, { status: 404 });
      personId = link.personId;
    }

    const person = await prisma.person.findFirst({ where: { id: personId, deletedAt: null }, include: { crewMembers: { where: { deletedAt: null } }, castMembers: { where: { deletedAt: null }, take: 1 } } });
    if (!person) return NextResponse.json({ error: "Person not found" }, { status: 404 });
    const projection = body.projection === "cast" ? "cast" : "crew";
    // One human can carry several crew rows (DP on one job, Gaffer on the
    // next). Book the row the producer actually picked; otherwise the first.
    const pickedCrew = requestedCrewMemberId
      ? person.crewMembers.find((row) => row.id === requestedCrewMemberId) ?? person.crewMembers[0]
      : person.crewMembers[0];
    const crewMemberId = projection === "crew" ? pickedCrew?.id ?? null : null; const castMemberId = projection === "cast" ? person.castMembers[0]?.id ?? null : null;
    if (!crewMemberId && !castMemberId) return NextResponse.json({ error: `This person has no ${projection} profile` }, { status: 400 });
    const startsAt = new Date(`${body.startDate}T00:00:00.000Z`); const endsAt = body.endDate ? new Date(`${body.endDate}T23:59:59.999Z`) : new Date(startsAt.getTime() + 86_400_000);
    try { assertValidWindow(startsAt, endsAt); } catch { return NextResponse.json({ error: "A valid date range is required" }, { status: 400 }); }
    // Two shapes of the same conflict. Bookings made through this branch point
    // at the Person; bookings and holds made anywhere else point at the crew
    // row. Checking only the first missed every conflict on an unlinked crew
    // member, which is most of them.
    if (await prisma.booking.findFirst({ where: bookingConflictWhere({ tenantId, resourceType: "PERSON", resourceId: person.id, startsAt, endsAt }) })) return NextResponse.json({ error: "This person has a conflicting booking" }, { status: 409 });
    if (crewMemberId && (await findCrewMemberConflicts(crewMemberId, { startsAt, endsAt })).some((row) => row.source === "booking")) return NextResponse.json({ error: "This person has a conflicting booking" }, { status: 409 });
    const rateCents = Number.isInteger(body.dayRateCents) ? body.dayRateCents : null;
    // Which standing card this rate was set against, and what it read at the
    // time. This used to take `rateCards[0]` inline, which snapshotted the
    // cents but never the card id, and picked the most recently edited card
    // regardless of what the person is being booked to do. The role on the
    // crew row they were booked through is the service the rate belongs to.
    const lockSnapshot = await computeLockEventSnapshot({ personId: person.id, lockedDayRateCents: rateCents, serviceLabel: pickedCrew?.role ?? null });
    // A booking is also a roster fact. The Crew tab used to learn nothing
    // from it: the producer booked dates here and the roster row still read
    // "Set status", or did not exist at all.
    const { created, roster } = await prisma.$transaction(async (tx) => {
      const row = await tx.booking.create({ data: { tenantId, projectId: id, resourceType: "PERSON", resourceId: person.id, crewMemberId, castMemberId, startsAt, endsAt, rateCents, currency: typeof body.currency === "string" ? body.currency.toUpperCase() : "USD", notes: typeof body.notes === "string" ? body.notes : null, rateVarianceRationale: typeof body.rateVarianceRationale === "string" ? body.rateVarianceRationale : null, ...lockSnapshotFields(lockSnapshot) } });
      await recordBookingCommitment(row, `Booking ${person.displayName}`, tx);
      const roster = pickedCrew && crewMemberId
        ? await ensureRosterRowForBooking(tx, { tenantId, projectId: id, crewMember: { id: pickedCrew.id, name: pickedCrew.name, role: pickedCrew.role, dayRateCents: pickedCrew.dayRateCents, kitFeeCents: pickedCrew.kitFeeCents }, rateCents })
        : null;
      return { created: row, roster };
    });
    // Same follow-up the Crew tab's own POST does for a new roster row.
    if (roster?.outcome === "created") {
      try { await syncProjectCrewToBudgetLine(roster.projectCrewId); } catch (syncErr) { logError({ route: "POST /api/production/projects/[id]/bookings (budget sync)" }, syncErr); }
    }
    return NextResponse.json({ booking: (await donorShape([created]))[0] }, { status: 201 });
  }

  const parsed = genericSchema.safeParse(body); if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const startsAt = new Date(parsed.data.startsAt); const endsAt = new Date(parsed.data.endsAt); try { assertValidWindow(startsAt, endsAt); } catch { return NextResponse.json({ error: "A valid UTC window is required" }, { status: 400 }); }
  if (!await resourceBelongsToTenant(prisma, tenantId, parsed.data.resourceType, parsed.data.resourceId)) return NextResponse.json({ error: "Resource not found" }, { status: 404 });
  // Client-supplied RELATION FK riding the `...data` rest spread into the
  // create below. `resourceId` is covered by resourceBelongsToTenant above;
  // `gearItemId` was covered nowhere, the same omission as pre-pro/holds.
  const deniedGearItem = await assertRelationTenant(prisma.gearItem, parsed.data.gearItemId);
  if (deniedGearItem) return deniedGearItem;
  if (!parsed.data.allowConflict && await prisma.booking.findFirst({ where: bookingConflictWhere({ tenantId, resourceType: parsed.data.resourceType, resourceId: parsed.data.resourceId, startsAt, endsAt }) })) return NextResponse.json({ error: "Resource has a conflicting booking" }, { status: 409 });
  const { allowConflict: _allowConflict, ...data } = parsed.data; const booking = await prisma.$transaction(async (tx) => { const row = await tx.booking.create({ data: { tenantId, projectId: id, ...data, startsAt, endsAt, currency: data.currency.toUpperCase() } }); await recordBookingCommitment(row, `Booking ${row.resourceType}`, tx); return row; });
  return NextResponse.json(booking, { status: 201 });
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

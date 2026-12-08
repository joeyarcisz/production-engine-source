import { NextResponse } from "next/server";
import { requireAdminUser, assertProjectTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { logError } from "@/lib/logger";
import {
  resolveTraveler,
  deriveStatus,
  modeLabel,
  normalizeTravelerType,
  normalizeMode,
  parseDateTimeUTC,
  parseDateOnlyUTC,
  parseCostCents,
  combineDayTimeUTC,
  type TravelResponse,
  type TravelerRow,
  type DepartureDay,
  type TravelerType,
  type ProjectPerson,
} from "@/lib/travel";

const travelerInclude = {
  crewMember: { select: { id: true, name: true, role: true } },
  castMember: { select: { id: true, name: true } },
  contact: { select: { id: true, name: true, company: true } },
} as const;

function iso(d: Date | null): string | null {
  return d ? d.toISOString() : null;
}

function nightsBetween(checkIn: Date | null, checkOut: Date | null): number {
  if (!checkIn || !checkOut) return 0;
  const ms = checkOut.getTime() - checkIn.getTime();
  if (ms <= 0) return 0;
  return Math.round(ms / 86_400_000);
}

function stringField(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

// ---------------------------------------------------------------------------
// GET: the full travel picture for a project (roster + departures by day).
// ---------------------------------------------------------------------------

async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const ownershipError = await assertProjectTenant(id, auth.tenantId);
    if (ownershipError) return ownershipError;

    const [transport, lodging, projectCast, projectCrew, project, scheduleDays] = await Promise.all([
      prisma.travelBooking.findMany({
        where: { projectId: id },
        include: { ...travelerInclude, scheduleDay: { select: { id: true, date: true, label: true, startTime: true } } },
        orderBy: [{ departAt: "asc" }, { createdAt: "asc" }],
      }),
      prisma.lodgingBooking.findMany({
        where: { projectId: id },
        include: travelerInclude,
        orderBy: [{ checkInAt: "asc" }, { createdAt: "asc" }],
      }),
      prisma.projectCast.findMany({
        // Exclude soft-deleted cast from the picker + gap detection (deletedAt convention).
        where: { projectId: id, castMember: { deletedAt: null } },
        select: {
          castMemberId: true,
          travelRequired: true,
          characterName: true,
          roleType: true,
          castMember: { select: { id: true, name: true } },
        },
      }),
      prisma.projectCrew.findMany({
        where: { projectId: id },
        select: { crewMemberId: true, name: true, role: true, crewMember: { select: { deletedAt: true } } },
        orderBy: { createdAt: "asc" },
      }),
      prisma.project.findFirst({
        where: { id, tenantId: auth.tenantId },
        select: { contact: { select: { id: true, name: true, company: true, deletedAt: true } } },
      }),
      prisma.scheduleDay.findMany({
        where: { projectId: id },
        select: { id: true, date: true, label: true, startTime: true },
        orderBy: [{ date: "asc" }, { sortOrder: "asc" }],
      }),
    ]);

    const travelRequiredCast = projectCast.filter((c) => c.travelRequired);
    const travelRequiredCastIds = new Set(
      travelRequiredCast.filter((c) => c.castMemberId).map((c) => c.castMemberId as string),
    );

    // People already on the project, for the "add traveler" picker.
    const people: ProjectPerson[] = [];
    for (const pc of projectCrew) {
      if (pc.crewMemberId && !pc.crewMember?.deletedAt) {
        people.push({ kind: "crew", refId: pc.crewMemberId, name: pc.name, role: pc.role });
      }
    }
    for (const pc of projectCast) {
      if (pc.castMemberId) {
        people.push({
          kind: "cast",
          refId: pc.castMemberId,
          name: pc.castMember?.name ?? "Cast member",
          role: pc.characterName ?? pc.roleType ?? null,
        });
      }
    }
    if (project?.contact && !project.contact.deletedAt) {
      people.push({ kind: "client", refId: project.contact.id, name: project.contact.name, role: project.contact.company });
    }

    // Build the traveler map, keyed by resolved traveler key.
    const map = new Map<string, TravelerRow>();
    const ensure = (resolved: ReturnType<typeof resolveTraveler>): TravelerRow => {
      let row = map.get(resolved.key);
      if (!row) {
        row = {
          key: resolved.key,
          name: resolved.name,
          role: resolved.role,
          kind: resolved.kind,
          refId: resolved.refId,
          transport: [],
          lodging: [],
          departures: [],
          status: "partial",
        };
        map.set(resolved.key, row);
      }
      return row;
    };

    const departureDayMap = new Map<string, DepartureDay>();

    for (const t of transport) {
      const resolved = resolveTraveler(t);
      const row = ensure(resolved);
      // A departure is a non-flight leg tied to a shoot day. A flight is never a
      // departure even if it somehow carries a scheduleDayId (defense-in-depth;
      // the call sheet feed applies the same rule).
      if (t.scheduleDayId && t.mode !== "flight") {
        // Hotel departure: a ground leg tied to a shoot day.
        row.departures.push({
          id: t.id,
          scheduleDayId: t.scheduleDayId,
          departAt: iso(t.departAt),
          fromLocation: t.fromLocation,
          toLocation: t.toLocation,
          notes: t.notes,
        });
        const day = t.scheduleDay;
        if (day) {
          let dd = departureDayMap.get(day.id);
          if (!dd) {
            dd = { scheduleDayId: day.id, date: day.date.toISOString(), label: day.label, startTime: day.startTime, departures: [] };
            departureDayMap.set(day.id, dd);
          }
          dd.departures.push({
            id: t.id,
            travelerName: resolved.name,
            departAt: iso(t.departAt),
            fromLocation: t.fromLocation,
            toLocation: t.toLocation,
          });
        }
      } else {
        row.transport.push({
          id: t.id,
          mode: t.mode,
          modeLabel: modeLabel(t.mode),
          carrier: t.carrier,
          fromLocation: t.fromLocation,
          toLocation: t.toLocation,
          departAt: iso(t.departAt),
          arriveAt: iso(t.arriveAt),
          confirmationNumber: t.confirmationNumber,
          costCents: t.costCents,
          currency: t.currency,
          notes: t.notes,
        });
      }
    }

    for (const l of lodging) {
      const resolved = resolveTraveler(l);
      const row = ensure(resolved);
      row.lodging.push({
        id: l.id,
        propertyName: l.hotelName,
        address: l.address,
        checkIn: iso(l.checkInAt),
        checkOut: iso(l.checkOutAt),
        confirmationNumber: l.confirmationNumber,
        nightlyRateCents: l.nightlyRateCents,
        totalCostCents: l.totalCostCents,
        currency: l.currency,
        notes: l.notes,
      });
    }

    // Surface travel-required cast who have nothing booked yet, so their gap shows.
    for (const c of travelRequiredCast) {
      if (!c.castMemberId) continue;
      const key = `cast:${c.castMemberId}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          name: c.castMember?.name ?? "Cast member",
          role: null,
          kind: "cast",
          refId: c.castMemberId,
          transport: [],
          lodging: [],
          departures: [],
          status: "none",
        });
      }
    }

    const travelers = Array.from(map.values());
    for (const row of travelers) {
      row.status = deriveStatus({
        kind: row.kind,
        travelRequired: row.kind === "cast" && !!row.refId && travelRequiredCastIds.has(row.refId),
        hasTransport: row.transport.length > 0,
        hasLodging: row.lodging.length > 0,
      });
    }

    // Stable sort: gaps first (they need attention), then alphabetical.
    const GAP = new Set(["needs_flight", "needs_hotel", "none"]);
    travelers.sort((a, b) => {
      const ga = GAP.has(a.status) ? 0 : 1;
      const gb = GAP.has(b.status) ? 0 : 1;
      if (ga !== gb) return ga - gb;
      return a.name.localeCompare(b.name);
    });

    const flights = transport.filter((t) => !t.scheduleDayId && t.mode === "flight").length;
    const lodgingNights = lodging.reduce(
      (sum, lodgingRow) =>
        sum + nightsBetween(lodgingRow.checkInAt, lodgingRow.checkOutAt),
      0,
    );
    const gaps = travelers.filter((t) => GAP.has(t.status)).length;

    const departureDays = Array.from(departureDayMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    );

    const response: TravelResponse = {
      travelers,
      departureDays,
      scheduleDays: scheduleDays.map((d) => ({
        id: d.id,
        date: d.date.toISOString(),
        label: d.label,
        startTime: d.startTime,
      })),
      people,
      counts: { travelers: travelers.length, flights, lodgingNights, gaps },
    };

    return NextResponse.json(response);
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/travel" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// ---------------------------------------------------------------------------
// POST: create a transport (flight / ground / departure) or lodging record.
// ---------------------------------------------------------------------------

interface IdentityResult {
  travelerType: TravelerType;
  crewMemberId: string | null;
  castMemberId: string | null;
  contactId: string | null;
  travelerName: string | null;
}

function resolveIdentityFromBody(body: Record<string, unknown>): IdentityResult | { error: string } {
  const travelerType = normalizeTravelerType(body.travelerType);
  const crewMemberId = stringField(body.crewMemberId);
  const castMemberId = stringField(body.castMemberId);
  const contactId = stringField(body.contactId);
  const travelerName = stringField(body.travelerName);

  if (travelerType === "crew" && !crewMemberId) return { error: "crewMemberId is required for a crew traveler" };
  if (travelerType === "cast" && !castMemberId) return { error: "castMemberId is required for a cast traveler" };
  if (travelerType === "client" && !contactId) return { error: "contactId is required for a client traveler" };
  if (travelerType === "other" && !travelerName) return { error: "travelerName is required for an external traveler" };

  return {
    travelerType,
    crewMemberId: travelerType === "crew" ? crewMemberId : null,
    castMemberId: travelerType === "cast" ? castMemberId : null,
    contactId: travelerType === "client" ? contactId : null,
    travelerName: travelerType === "other" ? travelerName : null,
  };
}

/**
 * A traveler must be someone on this project (crew/cast) or a contact in this
 * tenant. Without this, a crafted POST could FK-link a record to another
 * tenant's Contact/CrewMember (info disclosure via the GET resolve + pollution
 * of that tenant's back-relation). Returns an error string or null.
 */
async function validateIdentityScope(
  projectId: string,
  tenantId: string,
  identity: IdentityResult,
): Promise<string | null> {
  if (identity.crewMemberId) {
    const ok = await prisma.projectCrew.findFirst({
      where: { projectId, crewMemberId: identity.crewMemberId },
      select: { id: true },
    });
    if (!ok) return "Crew member is not on this project";
  }
  if (identity.castMemberId) {
    const ok = await prisma.projectCast.findFirst({
      where: { projectId, castMemberId: identity.castMemberId },
      select: { id: true },
    });
    if (!ok) return "Cast member is not on this project";
  }
  if (identity.contactId) {
    const ok = await prisma.contact.findFirst({
      where: { id: identity.contactId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!ok) return "Contact not found";
  }
  return null;
}

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const ownershipError = await assertProjectTenant(id, auth.tenantId);
    if (ownershipError) return ownershipError;

    const body = (await request.json()) as Record<string, unknown>;
    const recordType = body.recordType === "lodging" ? "lodging" : "transport";

    // A mistyped amount is a 400, never a silent null. Null reads as "not
    // recorded" everywhere downstream, so swallowing "1,2OO" would tell the
    // producer the cost saved and then show the row blank forever.
    let cost: number | null;
    let nightlyRate: number | null;
    let totalCost: number | null;
    try {
      cost = parseCostCents(body.cost);
      nightlyRate = parseCostCents(body.nightlyRate);
      totalCost = parseCostCents(body.totalCost);
    } catch {
      return NextResponse.json(
        { error: "Cost must be an amount like 1240 or $1,240.50" },
        { status: 400 },
      );
    }

    const identity = resolveIdentityFromBody(body);
    if ("error" in identity) {
      return NextResponse.json({ error: identity.error }, { status: 400 });
    }

    const scopeError = await validateIdentityScope(id, auth.tenantId, identity);
    if (scopeError) {
      return NextResponse.json({ error: scopeError }, { status: 400 });
    }

    if (recordType === "lodging") {
      const propertyName = stringField(body.propertyName);
      if (!propertyName) {
        return NextResponse.json({ error: "propertyName is required" }, { status: 400 });
      }
      const created = await prisma.lodgingBooking.create({
        data: {
          tenantId: auth.tenantId,
          projectId: id,
          ...identity,
          travelerId:
            identity.crewMemberId ?? identity.castMemberId ?? identity.contactId,
          hotelName: propertyName,
          address: stringField(body.address),
          confirmationNumber: stringField(body.confirmationNumber),
          checkInAt: parseDateOnlyUTC(body.checkIn),
          checkOutAt: parseDateOnlyUTC(body.checkOut),
          nightlyRateCents: nightlyRate,
          totalCostCents: totalCost,
          notes: stringField(body.notes),
        },
      });
      return NextResponse.json(created, { status: 201 });
    }

    // recordType === "transport"
    const scheduleDayId = stringField(body.scheduleDayId);
    let departAt: Date | null = null;
    let scheduleDay: { date: Date } | null = null;

    if (scheduleDayId) {
      // Departure: must belong to this project.
      scheduleDay = await prisma.scheduleDay.findFirst({
        where: { id: scheduleDayId, projectId: id },
        select: { date: true },
      });
      if (!scheduleDay) {
        return NextResponse.json({ error: "scheduleDayId does not belong to this project" }, { status: 400 });
      }
      // Departure time can arrive as "HH:MM" (combined with the day) or a full datetime.
      departAt = combineDayTimeUTC(scheduleDay.date, body.departTime) ?? parseDateTimeUTC(body.departAt);
    } else {
      departAt = parseDateTimeUTC(body.departAt);
    }

    const created = await prisma.travelBooking.create({
      data: {
        tenantId: auth.tenantId,
        projectId: id,
        ...identity,
        scheduleDayId: scheduleDay ? scheduleDayId : null,
        mode: normalizeMode(body.mode) || (scheduleDayId ? "shuttle" : "flight"),
        carrier: stringField(body.carrier),
        fromLocation: stringField(body.fromLocation),
        toLocation: stringField(body.toLocation),
        departAt,
        arriveAt: parseDateTimeUTC(body.arriveAt),
        confirmationNumber: stringField(body.confirmationNumber),
        costCents: cost,
        notes: stringField(body.notes),
      },
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/travel" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);

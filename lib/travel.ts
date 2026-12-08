/**
 * Travel page shared contract.
 *
 * Backs the per-project Travel tab (app/app/production/projects/[id]/tabs/TravelTab.tsx)
 * and its API (app/api/production/projects/[id]/travel/*). The DB models
 * (TravelBooking, LodgingBooking) carry traveler links for crew, cast, clients
 * (Contact), and free-text externals. travelerType / mode are string unions
 * resolved here, NOT Postgres enums, so adding a kind never needs a migration.
 *
 * A TravelBooking with a scheduleDayId set is a "hotel departure" for that
 * shoot day: the call sheet reads these (PR2) for its Hotel Departures block.
 * A TravelBooking without a scheduleDayId is general transport (a flight,
 * rail leg, car rental).
 *
 * Money is integer cents on both models, divided once at a read boundary.
 */
import { dollarsToCents, mulCents } from "./money";

export const TRAVELER_TYPES = ["crew", "cast", "client", "other"] as const;
export type TravelerType = (typeof TRAVELER_TYPES)[number];

export const TRAVEL_MODES = [
  "flight",
  "rail",
  "car_rental",
  "rideshare",
  "shuttle",
  "ground",
  "other",
] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

export const MODE_LABELS: Record<string, string> = {
  flight: "Flight",
  rail: "Rail",
  car_rental: "Car rental",
  rideshare: "Rideshare",
  shuttle: "Shuttle",
  ground: "Ground",
  other: "Transport",
};

export const TRAVELER_TYPE_LABELS: Record<TravelerType, string> = {
  crew: "Crew",
  cast: "Cast",
  client: "Client",
  other: "Other",
};

export function normalizeTravelerType(value: unknown): TravelerType {
  return (TRAVELER_TYPES as readonly string[]).includes(value as string)
    ? (value as TravelerType)
    : "other";
}

export function normalizeMode(value: unknown): string {
  const v = typeof value === "string" ? value.trim() : "";
  return (TRAVEL_MODES as readonly string[]).includes(v) ? v : "other";
}

export function modeLabel(mode: string): string {
  return MODE_LABELS[mode] ?? "Transport";
}

// ---------------------------------------------------------------------------
// API response shape (GET /api/production/projects/[id]/travel)
// ---------------------------------------------------------------------------

export type TravelRecordType = "transport" | "lodging";

export type TravelerStatus =
  | "complete" // has transport and lodging
  | "partial" // has some records, not both
  | "needs_flight" // travel-required cast, no transport booked
  | "needs_hotel" // travel-required cast, transport but no lodging
  | "none"; // travel-required cast, nothing booked yet

export interface TransportRecord {
  id: string;
  mode: string;
  modeLabel: string;
  carrier: string | null;
  fromLocation: string | null;
  toLocation: string | null;
  departAt: string | null;
  arriveAt: string | null;
  confirmationNumber: string | null;
  /** Integer cents, as typed. Null means unrecorded, which is not zero. */
  costCents: number | null;
  currency: string;
  notes: string | null;
}

export interface DepartureRecord {
  id: string;
  scheduleDayId: string;
  departAt: string | null;
  fromLocation: string | null;
  toLocation: string | null;
  notes: string | null;
}

export interface LodgingRecord {
  id: string;
  propertyName: string;
  address: string | null;
  checkIn: string | null;
  checkOut: string | null;
  confirmationNumber: string | null;
  /** Integer cents, as typed. Null means unrecorded, which is not zero. */
  nightlyRateCents: number | null;
  totalCostCents: number | null;
  currency: string;
  notes: string | null;
}

export interface TravelerRow {
  /** Stable key for the traveler within this project. */
  key: string;
  name: string;
  /** Role / character / company subtitle. */
  role: string | null;
  kind: TravelerType;
  /** crewMemberId | castMemberId | contactId, or null for a free-text external. */
  refId: string | null;
  transport: TransportRecord[];
  lodging: LodgingRecord[];
  departures: DepartureRecord[];
  status: TravelerStatus;
}

export interface DepartureDay {
  scheduleDayId: string;
  date: string;
  label: string | null;
  startTime: string | null;
  departures: Array<{
    id: string;
    travelerName: string;
    departAt: string | null;
    fromLocation: string | null;
    toLocation: string | null;
  }>;
}

export interface ScheduleDayOption {
  id: string;
  date: string;
  label: string | null;
  startTime: string | null;
}

/** A person already on the project, for the "add traveler" picker. */
export interface ProjectPerson {
  kind: TravelerType; // "crew" | "cast" | "client"
  refId: string;
  name: string;
  role: string | null;
}

export interface TravelResponse {
  travelers: TravelerRow[];
  departureDays: DepartureDay[];
  scheduleDays: ScheduleDayOption[];
  people: ProjectPerson[];
  counts: {
    travelers: number;
    flights: number;
    lodgingNights: number;
    gaps: number;
  };
}

// ---------------------------------------------------------------------------
// Traveler identity resolution (server-side; works on an included row)
// ---------------------------------------------------------------------------

interface IdentitySource {
  crewMemberId: string | null;
  crewMember: { id: string; name: string; role: string | null } | null;
  castMemberId: string | null;
  castMember: { id: string; name: string } | null;
  contactId: string | null;
  contact: { id: string; name: string; company: string | null } | null;
  travelerType: string | null;
  travelerName: string | null;
}

export interface ResolvedTraveler {
  key: string;
  name: string;
  role: string | null;
  kind: TravelerType;
  refId: string | null;
}

export function resolveTraveler(row: IdentitySource): ResolvedTraveler {
  if (row.crewMemberId) {
    return {
      key: `crew:${row.crewMemberId}`,
      name: row.crewMember?.name ?? "Crew member",
      role: row.crewMember?.role ?? null,
      kind: "crew",
      refId: row.crewMemberId,
    };
  }
  if (row.castMemberId) {
    return {
      key: `cast:${row.castMemberId}`,
      name: row.castMember?.name ?? "Cast member",
      role: null,
      kind: "cast",
      refId: row.castMemberId,
    };
  }
  if (row.contactId) {
    return {
      key: `client:${row.contactId}`,
      name: row.contact?.name ?? "Client",
      role: row.contact?.company ?? null,
      kind: "client",
      refId: row.contactId,
    };
  }
  const name = row.travelerName?.trim() || "Traveler";
  return {
    key: `other:${name.toLowerCase()}`,
    name,
    role: null,
    kind: normalizeTravelerType(row.travelerType) === "other" ? "other" : normalizeTravelerType(row.travelerType),
    refId: null,
  };
}

/**
 * Derive a traveler's coordination status. "needs_*" is only claimed for cast
 * flagged travel-required on the project (a real signal); for everyone else we
 * never invent a gap, we just report complete vs partial from what exists.
 */
export function deriveStatus(args: {
  kind: TravelerType;
  travelRequired: boolean;
  hasTransport: boolean;
  hasLodging: boolean;
}): TravelerStatus {
  const { travelRequired, hasTransport, hasLodging } = args;
  if (travelRequired) {
    if (!hasTransport && !hasLodging) return "none";
    if (!hasTransport) return "needs_flight";
    if (!hasLodging) return "needs_hotel";
    return "complete";
  }
  if (hasTransport && hasLodging) return "complete";
  return "partial";
}

// ---------------------------------------------------------------------------
// Date parsing. Date-only inputs anchor to NOON UTC to dodge the off-by-one
// that bites when a midnight-UTC date is rendered in a tz behind UTC (the
// a6ccaa60 fix). datetime-local / time values are treated as UTC wall-clock so
// what is stored is exactly what the producer typed. Always render these with
// timeZone: "UTC".
// ---------------------------------------------------------------------------

export function parseDateTimeUTC(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v) return null;
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(v)) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const dt = v.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2})?$/);
  if (dt) {
    const d = new Date(`${dt[1]}T${dt[2]}${dt[3] ?? ":00"}Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const d = new Date(`${v}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function parseDateOnlyUTC(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const d = new Date(`${v}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return parseDateTimeUTC(v);
}

/** A departure time ("HH:MM") on a shoot day's date, stamped UTC so the call
 *  sheet and the Travel tab show the same wall-clock time. */
export function combineDayTimeUTC(day: Date, time: unknown): Date | null {
  if (typeof time !== "string" || !/^\d{2}:\d{2}$/.test(time.trim())) return null;
  const ymd = day.toISOString().slice(0, 10);
  const d = new Date(`${ymd}T${time.trim()}:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

// ---------------------------------------------------------------------------
// What a trip cost
// ---------------------------------------------------------------------------

/**
 * A dollar amount from a form field, as integer cents.
 *
 * Blank means "not recorded" and returns null, which is not the same as zero:
 * a hotel with no rate typed is unknown, and a hotel that cost nothing is a
 * comp. Garbage throws, so a typo becomes a 400 instead of a silent null that
 * looks exactly like an unrecorded cost.
 */
export function parseCostCents(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? dollarsToCents(value) : null;
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  return dollarsToCents(text);
}

/** Nights between check-in and check-out. Null when either date is missing. */
export function lodgingNights(
  checkIn: Date | string | null | undefined,
  checkOut: Date | string | null | undefined,
): number | null {
  if (!checkIn || !checkOut) return null;
  const start = checkIn instanceof Date ? checkIn : new Date(checkIn);
  const end = checkOut instanceof Date ? checkOut : new Date(checkOut);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  // Both ends are stamped at noon UTC by parseDateOnlyUTC, so a whole number of
  // days divides exactly and no daylight-saving hour can round a night away.
  const nights = Math.round(
    (end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000),
  );
  return nights > 0 ? nights : null;
}

/**
 * What a stay cost, for display.
 *
 * A total the producer typed always wins: they were looking at the folio and
 * it carries taxes, resort fees, and the night the rate changed. The nightly
 * rate times nights is a convenience for the common case where they only had
 * the rate to hand, and it is never written back to the row, so the stored
 * numbers stay exactly what someone entered.
 */
export function lodgingCostCents(booking: {
  nightlyRateCents: number | null;
  totalCostCents: number | null;
  checkIn?: Date | string | null;
  checkOut?: Date | string | null;
}): { cents: number | null; derived: boolean } {
  if (booking.totalCostCents !== null) {
    return { cents: booking.totalCostCents, derived: false };
  }
  const nights = lodgingNights(booking.checkIn, booking.checkOut);
  if (booking.nightlyRateCents === null || nights === null) {
    return { cents: null, derived: false };
  }
  return { cents: mulCents(booking.nightlyRateCents, nights), derived: true };
}

export function parseUtcInstant(value: string): Date {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || !/(?:Z|[+-]\\d\\d:\\d\\d)$/.test(value)) throw new Error("INVALID_UTC_INSTANT");
  return date;
}

export function formatInTenantTimeZone(value: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(value);
}

export function assertCents(value: number | null | undefined): void {
  if (value != null && (!Number.isInteger(value) || value < 0)) throw new Error("INVALID_CENTS");
}

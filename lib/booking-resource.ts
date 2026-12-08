import type { BookingResourceType, BookingStatus, Prisma } from "@prisma/client";

/**
 * Display names for a booking's resource type. PERSON and EQUIPMENT need a
 * name rather than the stored value, so the hold form and the lists that form
 * writes into agree on what a row is called.
 */
export const BOOKING_RESOURCE_TYPE_LABELS: Record<BookingResourceType, string> = {
  PERSON: "Crew or cast member",
  VENDOR: "Vendor",
  LOCATION: "Location",
  EQUIPMENT: "Gear item",
  TRAVEL: "Travel",
  OTHER: "Other",
};

/** Label for a resource type that reached the caller as a bare string. */
export function bookingResourceTypeLabel(type: string): string {
  return BOOKING_RESOURCE_TYPE_LABELS[type as BookingResourceType] ?? type;
}

type ResourceClient = Pick<Prisma.TransactionClient, "crewMember" | "castMember" | "vendor" | "location" | "gearItem" | "travelBooking">;

export async function resourceBelongsToTenant(
  db: unknown,
  tenantId: string,
  type: BookingResourceType,
  id: string | null | undefined,
): Promise<boolean> {
  const client = db as ResourceClient;
  if (!id) return type === "OTHER";
  const where = { id, tenantId };
  switch (type) {
    case "PERSON":
      return Boolean(await client.crewMember.findFirst({ where, select: { id: true } }) ?? await client.castMember.findFirst({ where, select: { id: true } }));
    case "VENDOR": return Boolean(await client.vendor.findFirst({ where, select: { id: true } }));
    case "LOCATION": return Boolean(await client.location.findFirst({ where, select: { id: true } }));
    case "EQUIPMENT": return Boolean(await client.gearItem.findFirst({ where: { ...where, active: true }, select: { id: true } }));
    case "TRAVEL": return Boolean(await client.travelBooking.findFirst({ where, select: { id: true } }));
    case "OTHER": return true;
  }
}

export function bookingConflictWhere(input: {
  tenantId: string; resourceType: BookingResourceType; resourceId?: string | null; startsAt: Date; endsAt: Date; excludeId?: string;
}) {
  return {
    tenantId: input.tenantId,
    resourceType: input.resourceType,
    resourceId: input.resourceId ?? null,
    status: { not: "CANCELLED" as const },
    startsAt: { lt: input.endsAt },
    endsAt: { gt: input.startsAt },
    ...(input.excludeId ? { id: { not: input.excludeId } } : {}),
  };
}

export function windowsOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && aEnd > bStart;
}

/**
 * The cancellation-side fields a status change to a booking should carry,
 * so a PATCH stays in step with the dedicated cancel route. attachCrewBookings
 * (the roster) and the commitment ledger both read cancelledAt to decide
 * whether a booking still stands.
 */
export function bookingCancellationFields(
  previousStatus: BookingStatus,
  nextStatus: BookingStatus | undefined,
  now: Date,
): Prisma.BookingUpdateInput {
  if (!nextStatus || nextStatus === previousStatus) return {};
  if (nextStatus === "CANCELLED") return { cancelledAt: now };
  if (previousStatus === "CANCELLED") return { cancelledAt: null, cancellationReason: null };
  return {};
}

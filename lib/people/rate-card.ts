/**
 * Standing rate card data layer.
 *
 * Cards are keyed per (Person, serviceLabel). A "Key Grip" card and an
 * "AC" card can both be active on the same Person; supersede chains
 * live per-service, so raising the Key Grip rate never disturbs the AC
 * rate.
 *
 * Doctrine: docs/architecture/people/rate-state-model.md
 *
 * Active card definition:
 *   deletedAt IS NULL AND supersededByCardId IS NULL.
 *
 * Version bump pattern:
 *   When a producer updates a Person's rate for a service, the previous
 *   active card FOR THAT SERVICE is mutated to set supersededByCardId
 *   pointing at the new card; cards for other services on the same
 *   Person are untouched.
 */
import { prisma } from "@/lib/prisma";
import type { PersonRateCardUnit } from "@prisma/client";

/** Fields a producer can set on a standing rate card. */
export interface RateCardInput {
  personId: string;
  serviceLabel: string;
  dayRateCents: number | null;
  halfDayRateCents: number | null;
  kitFeeCents: number | null;
  otMultiplier: string | null;
  unit: PersonRateCardUnit;
  notes: string | null;
  effectiveDate: Date | null;
}

/** Public-facing rate card shape for UI consumption. */
export interface ActiveRateCard {
  id: string;
  personId: string;
  serviceLabel: string | null;
  dayRateCents: number | null;
  halfDayRateCents: number | null;
  kitFeeCents: number | null;
  otMultiplier: string | null;
  unit: PersonRateCardUnit;
  notes: string | null;
  effectiveDate: Date | null;
  createdByUserId: string;
  createdByUserName: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export class PersonRateCardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PersonRateCardError";
  }
}

/**
 * Return every active rate card for a Person, one per service. Ordered
 * by serviceLabel ASC for a stable stack in the UI. Each card is the
 * head of its supersedes chain (supersededByCardId IS NULL).
 */
export async function getActiveRateCards(
  personId: string,
): Promise<ActiveRateCard[]> {
  const cards = await prisma.personRateCard.findMany({
    where: {
      personId,
      deletedAt: null,
      supersededByCardId: null,
    },
    orderBy: [{ serviceLabel: "asc" }, { updatedAt: "desc" }],
  });
  return cards.map(toActiveRateCard);
}

/**
 * Return the active rate card for one specific service, or null if none
 * exists for that service on this Person.
 */
export async function getActiveRateCardForService(
  personId: string,
  serviceLabel: string,
): Promise<ActiveRateCard | null> {
  const card = await prisma.personRateCard.findFirst({
    where: {
      personId,
      serviceLabel,
      deletedAt: null,
      supersededByCardId: null,
    },
    orderBy: { updatedAt: "desc" },
  });
  return card ? toActiveRateCard(card) : null;
}

/**
 * Back-compat alias used by the booking lock-snapshot code path
 * (lib/people/lock-event.ts), which today snapshots a Person's rate
 * without knowing which service the Booking represents. Returns the
 * most-recently-updated active card across all services, with a
 * preference for matching serviceLabel when provided.
 *
 * New callers should prefer getActiveRateCards (plural) for display
 * and getActiveRateCardForService for write-path supersede checks.
 */
export async function getActiveRateCard(
  personId: string,
  preferredServiceLabel?: string,
): Promise<ActiveRateCard | null> {
  if (preferredServiceLabel) {
    const match = await getActiveRateCardForService(
      personId,
      preferredServiceLabel,
    );
    if (match) return match;
  }
  const card = await prisma.personRateCard.findFirst({
    where: {
      personId,
      deletedAt: null,
      supersededByCardId: null,
    },
    orderBy: { updatedAt: "desc" },
  });
  return card ? toActiveRateCard(card) : null;
}

type RawCard = Awaited<ReturnType<typeof prisma.personRateCard.findFirst>>;
function toActiveRateCard(
  card: NonNullable<RawCard> & {
  },
): ActiveRateCard {
  return {
    id: card.id,
    personId: card.personId,
    serviceLabel: card.serviceLabel,
    dayRateCents: card.dayRateCents,
    halfDayRateCents: card.halfDayRateCents,
    kitFeeCents: card.kitFeeCents,
    otMultiplier: card.otMultiplier ? card.otMultiplier.toString() : null,
    unit: card.unit,
    notes: card.notes,
    effectiveDate: card.effectiveDate,
    createdByUserId: card.createdByUserId,
    // PE seam: creator display name resolves via AuthUser when needed;
    // the donor AdminUser relation is never ported.
    createdByUserName: null,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
  };
}

async function resolveTenantId(personId: string): Promise<string> {
  const person = await prisma.person.findFirst({
    where: { id: personId },
    select: { id: true, tenantId: true, deletedAt: true },
  });
  if (!person) {
    throw new PersonRateCardError(`Person ${personId} not found.`);
  }
  if (person.deletedAt) {
    throw new PersonRateCardError(
      `Person ${personId} is soft-deleted; cannot attach a rate card.`,
    );
  }
  return person.tenantId;
}

function trimOrNull(v: string | null): string | null {
  if (v == null) return null;
  const t = v.trim();
  return t.length === 0 ? null : t;
}

/**
 * Create the first rate card for a Person + service pair. Throws if a
 * card for that service is already active; callers should use
 * updateRateCard for a version bump.
 */
export async function createRateCard(
  input: RateCardInput,
  actorUserId: string,
): Promise<ActiveRateCard> {
  const existing = await getActiveRateCardForService(
    input.personId,
    input.serviceLabel,
  );
  if (existing) {
    throw new PersonRateCardError(
      `Person already has an active "${input.serviceLabel}" rate card. Use updateRateCard for a version bump.`,
    );
  }
  const tenantId = await resolveTenantId(input.personId);
  await prisma.personRateCard.create({
    data: {
      personId: input.personId,
      tenantId,
      serviceLabel: input.serviceLabel,
      dayRateCents: input.dayRateCents,
      halfDayRateCents: input.halfDayRateCents,
      kitFeeCents: input.kitFeeCents,
      otMultiplier: input.otMultiplier,
      unit: input.unit,
      notes: trimOrNull(input.notes),
      effectiveDate: input.effectiveDate,
      createdByUserId: actorUserId,
    },
  });
  const created = await getActiveRateCardForService(
    input.personId,
    input.serviceLabel,
  );
  if (!created) {
    throw new PersonRateCardError(
      "createRateCard wrote a card but cannot read it back. Investigate.",
    );
  }
  return created;
}

/**
 * Version-bump update for one service: insert a new active card, point
 * the previous same-service active card at it via supersededByCardId.
 * Both writes happen in a single transaction so the per-service active
 * invariant is never broken mid-flight. Cards for other services on the
 * same Person are not touched.
 *
 * Delegates to createRateCard if no active card exists for the service.
 */
export async function updateRateCard(
  input: RateCardInput,
  actorUserId: string,
): Promise<ActiveRateCard> {
  const previous = await getActiveRateCardForService(
    input.personId,
    input.serviceLabel,
  );
  if (!previous) {
    return createRateCard(input, actorUserId);
  }
  const tenantId = await resolveTenantId(input.personId);

  await prisma.$transaction(async (tx) => {
    const inserted = await tx.personRateCard.create({
      data: {
        personId: input.personId,
        tenantId,
        serviceLabel: input.serviceLabel,
        dayRateCents: input.dayRateCents,
        halfDayRateCents: input.halfDayRateCents,
        kitFeeCents: input.kitFeeCents,
        otMultiplier: input.otMultiplier,
        unit: input.unit,
        notes: trimOrNull(input.notes),
        effectiveDate: input.effectiveDate,
        createdByUserId: actorUserId,
      },
      select: { id: true },
    });
    await tx.personRateCard.update({
      where: { id: previous.id },
      data: { supersededByCardId: inserted.id },
    });
  });

  const next = await getActiveRateCardForService(
    input.personId,
    input.serviceLabel,
  );
  if (!next) {
    throw new PersonRateCardError(
      "updateRateCard wrote a card but cannot read it back. Investigate.",
    );
  }
  return next;
}

/**
 * Validate raw inputs from a route handler before delegating to
 * createRateCard / updateRateCard. Returns the typed RateCardInput on
 * success, throws PersonRateCardError on validation failure.
 */
export function validateRateCardInput(
  personId: string,
  raw: unknown,
): RateCardInput {
  if (typeof raw !== "object" || raw === null) {
    throw new PersonRateCardError("Request body must be a JSON object.");
  }
  const r = raw as Record<string, unknown>;

  const serviceLabelRaw = typeof r.serviceLabel === "string" ? r.serviceLabel.trim() : "";
  if (serviceLabelRaw.length === 0) {
    throw new PersonRateCardError(
      'serviceLabel is required (e.g. "Key Grip", "AC", "Director of Photography").',
    );
  }
  if (serviceLabelRaw.length > 120) {
    throw new PersonRateCardError(
      "serviceLabel must be 120 characters or fewer.",
    );
  }

  function asNullableCents(field: string): number | null {
    const v = r[field];
    if (v == null || v === "") return null;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
      throw new PersonRateCardError(
        `${field} must be a non-negative integer (cents).`,
      );
    }
    return v;
  }

  const dayRateCents = asNullableCents("dayRateCents");
  const halfDayRateCents = asNullableCents("halfDayRateCents");
  const kitFeeCents = asNullableCents("kitFeeCents");

  let otMultiplier: string | null = null;
  if (r.otMultiplier != null && r.otMultiplier !== "") {
    const s = String(r.otMultiplier).trim();
    if (!/^\d+(\.\d{1,2})?$/.test(s)) {
      throw new PersonRateCardError(
        "otMultiplier must be a positive decimal with up to 2 digits after the point.",
      );
    }
    otMultiplier = s;
  }

  const unitRaw = String(r.unit ?? "DAY").trim().toUpperCase();
  const allowedUnits: ReadonlyArray<PersonRateCardUnit> = [
    "DAY",
    "HALF_DAY",
    "HOUR",
    "FLAT",
    "PER_DELIVERABLE",
  ];
  if (!allowedUnits.includes(unitRaw as PersonRateCardUnit)) {
    throw new PersonRateCardError(
      `unit must be one of: ${allowedUnits.join(", ")}.`,
    );
  }

  const notes = typeof r.notes === "string" ? r.notes : null;

  let effectiveDate: Date | null = null;
  if (r.effectiveDate != null && r.effectiveDate !== "") {
    const candidate = new Date(String(r.effectiveDate));
    if (Number.isNaN(candidate.getTime())) {
      throw new PersonRateCardError("effectiveDate is not a valid date.");
    }
    effectiveDate = candidate;
  }

  if (
    dayRateCents == null &&
    halfDayRateCents == null &&
    kitFeeCents == null &&
    otMultiplier == null
  ) {
    throw new PersonRateCardError(
      "At least one rate value (day rate, half-day, kit fee, or OT multiplier) is required.",
    );
  }

  return {
    personId,
    serviceLabel: serviceLabelRaw,
    dayRateCents,
    halfDayRateCents,
    kitFeeCents,
    otMultiplier,
    unit: unitRaw as PersonRateCardUnit,
    notes,
    effectiveDate,
  };
}

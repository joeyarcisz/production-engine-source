/**
 * The standing rate a person carried at the moment an engagement locked one in.
 *
 * A Booking, a ProjectCast row, and a DealMemo each carry three columns for
 * this: `standingRateCardIdAtLock`, `standingDayRateCentsAtLock`, and
 * `rateVarianceRationale`. The point of snapshotting the cents rather than
 * following the FK at read time is that a producer who raises someone's
 * standing rate in September must not retroactively change what the variance
 * was on a June booking. The FK says which card was consulted; the cents say
 * what it read.
 *
 * Nothing in this codebase wrote the FK. The booking route snapshotted the
 * cents inline off `person.rateCards[0]`, the cast and deal-memo routes wrote
 * neither column, and the booking PATCH that puts a rate on a booking created
 * without one wrote nothing at all. The demo seed has both columns filled, so
 * `StandingVsLockedSection` and `ProjectBookingsList` render variance
 * correctly in the demo tenant and render nothing in a real one.
 *
 * `lib/people/rate-card.ts` has referred to this module by path since it was
 * written. This is that module.
 *
 * Doctrine: docs/architecture/people/rate-state-model.md sections 4-5.
 *
 * The helper never writes. Each call site decides whether to persist, because
 * the three of them lock at different moments and only they know whether this
 * is the moment.
 */
import { getActiveRateCard } from "@/lib/people/rate-card";
import { prisma } from "@/lib/prisma";

export interface LockEventInput {
  /** Person whose standing card is consulted at lock time. */
  personId: string;
  /**
   * The day rate, in cents, being locked onto the engagement record. Pass null
   * when the engagement is not per-day (a FLAT_FEE ProjectCast, a booking with
   * no rate yet); the result is a no-snapshot, because there is nothing a
   * per-day standing rate can be compared against.
   */
  lockedDayRateCents: number | null;
  /**
   * The service this engagement is for, when the call site knows it.
   * `CrewMember.role` for a booking, the cast role for a ProjectCast.
   *
   * This matters more than it looks. Cards are keyed per service, so a person
   * who works as Key Grip and as AC carries two active cards. Without a label,
   * the lookup falls back to whichever card was edited most recently, which
   * means a producer who touched the AC card last week gets an AC rate
   * compared against a Key Grip booking. The variance is then real-looking and
   * wrong.
   */
  serviceLabel?: string | null;
}

export interface LockEventSnapshot {
  /**
   * The active card's id at the moment of consultation, or null when no active
   * card exists or the locked rate is not day-rate comparable.
   */
  standingRateCardId: string | null;
  /**
   * The active card's `dayRateCents` at the moment of consultation. This is
   * the value that gets persisted, so the variance survives later card edits.
   */
  standingDayRateCentsAtLock: number | null;
  /**
   * Signed, in cents. Positive means locked above standing. Null when there is
   * nothing to compare: no card, no day rate on the card, or no locked rate.
   */
  varianceCents: number | null;
  /** True only when the variance is non-zero. */
  requiresRationale: boolean;
}

const NO_SNAPSHOT: LockEventSnapshot = {
  standingRateCardId: null,
  standingDayRateCentsAtLock: null,
  varianceCents: null,
  requiresRationale: false,
};

export async function computeLockEventSnapshot(
  input: LockEventInput,
): Promise<LockEventSnapshot> {
  if (input.lockedDayRateCents == null) return NO_SNAPSHOT;

  const card = await getActiveRateCard(
    input.personId,
    input.serviceLabel?.trim() || undefined,
  );
  if (!card || card.dayRateCents == null) return NO_SNAPSHOT;

  const variance = input.lockedDayRateCents - card.dayRateCents;
  return {
    standingRateCardId: card.id,
    standingDayRateCentsAtLock: card.dayRateCents,
    varianceCents: variance,
    requiresRationale: variance !== 0,
  };
}

/**
 * The three columns as a Prisma `data` fragment, or an empty object.
 *
 * Spreading an empty object is what makes this safe to use on an update: a
 * person with no standing card leaves an existing snapshot alone instead of
 * nulling it. `varianceCents` is deliberately absent, because none of the
 * three models store it. Every read surface recomputes it from the locked rate
 * and the snapshot, which is the only way it stays consistent when the locked
 * rate is later edited.
 */
export function lockSnapshotFields(
  snapshot: LockEventSnapshot,
): { standingRateCardIdAtLock: string; standingDayRateCentsAtLock: number } | Record<string, never> {
  if (snapshot.standingRateCardId == null || snapshot.standingDayRateCentsAtLock == null) {
    return {};
  }
  return {
    standingRateCardIdAtLock: snapshot.standingRateCardId,
    standingDayRateCentsAtLock: snapshot.standingDayRateCentsAtLock,
  };
}

/**
 * Variance from an already-fetched pair, for surfaces that batched the
 * standing-card lookup themselves (the person detail loader, the bookings
 * list).
 */
export function computeVariance(
  lockedDayRateCents: number | null,
  standingDayRateCents: number | null,
): number | null {
  if (lockedDayRateCents == null || standingDayRateCents == null) return null;
  return lockedDayRateCents - standingDayRateCents;
}

/** Who a booking is actually for, and under what job title. */
export interface BookingSubject {
  personId: string;
  serviceLabel: string | null;
}

/**
 * Resolve a booking to the Person whose standing rate applies.
 *
 * Three shapes reach this, because bookings are created three ways. The
 * person-projection path sets `resourceType = "PERSON"` with `resourceId`
 * pointing at the Person directly. The crew and cast paths set
 * `crewMemberId` / `castMemberId`, whose `personId` is nullable and often
 * unset. A booking of a room or a rental item resolves to null, which is
 * correct: equipment has no standing day rate.
 */
export async function resolveBookingSubject(
  bookingId: string,
): Promise<BookingSubject | null> {
  const booking = await prisma.booking.findFirst({
    where: { id: bookingId },
    select: {
      resourceType: true,
      resourceId: true,
      crewMember: { select: { personId: true, role: true } },
      castMember: { select: { personId: true } },
    },
  });
  if (!booking) return null;

  const serviceLabel = booking.crewMember?.role ?? null;

  if (booking.resourceType === "PERSON" && booking.resourceId) {
    return { personId: booking.resourceId, serviceLabel };
  }
  const linked = booking.crewMember?.personId ?? booking.castMember?.personId;
  return linked ? { personId: linked, serviceLabel } : null;
}

/**
 * The Person behind a cast member, when the row has been linked to one.
 * `CastMember.personId` is nullable, so an unlinked cast row snapshots
 * nothing rather than guessing.
 */
export async function resolveCastMemberPersonId(
  castMemberId: string,
): Promise<string | null> {
  const castMember = await prisma.castMember.findFirst({
    where: { id: castMemberId },
    select: { personId: true },
  });
  return castMember?.personId ?? null;
}

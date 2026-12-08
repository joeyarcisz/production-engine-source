/**
 * What a rights-expiration alert should say on screen.
 *
 * Both rights views used to compute `needsAction` as
 * `firedAt !== null && acknowledgedAt === null`. Nothing in the product ever
 * stamped `firedAt`, so the "Action needed" badge and the acknowledge control
 * were unreachable and every alert read "pending" until the licence ran out.
 *
 * Due-ness is derived from the window's own end date, per the rule in
 * lib/rights-expiration. That keeps both pages honest in a workspace whose
 * cron has never run, which is the state every fresh workspace is in.
 * `firedAt` still means something, just something narrower: the moment the
 * nightly sweep raised the alert into the activity feed.
 */
import { prisma } from "@/lib/prisma";
import { isExpirationDue } from "@/lib/rights-expiration";

export interface ExpirationAlertRow {
  daysBefore: number;
  firedAt: Date | null;
  acknowledgedAt: Date | null;
  acknowledgedByUserId?: string | null;
}

export interface ExpirationAlertState {
  /** The lookahead window has opened: this licence is inside `daysBefore`. */
  due: boolean;
  /** Due and nobody has acknowledged it. Drives the badge and the button. */
  needsAction: boolean;
}

export function expirationAlertState(
  event: ExpirationAlertRow,
  endsAt: Date,
  now: Date,
): ExpirationAlertState {
  const due = isExpirationDue(endsAt, event.daysBefore, now);
  return { due, needsAction: due && event.acknowledgedAt === null };
}

/**
 * Names for the people who acknowledged alerts, keyed by user id.
 *
 * Both pages printed `acknowledgedByUserId` straight into the sentence, so a
 * producer read "acked 2026-08-02 by cmf3x0a1b0000qz". A deleted account
 * leaves its id behind, so a miss stays absent and the caller drops the
 * clause rather than printing the raw id as a fallback.
 */
export async function loadAcknowledgerNames(
  events: readonly ExpirationAlertRow[],
): Promise<Map<string, string>> {
  const ids = [
    ...new Set(
      events
        .map((event) => event.acknowledgedByUserId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (ids.length === 0) return new Map();

  const users = await prisma.authUser.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  return new Map(
    users
      .filter((user): user is { id: string; name: string } =>
        Boolean(user.name),
      )
      .map((user) => [user.id, user.name]),
  );
}

/** The trailing " by Someone" clause, or nothing when we cannot name them. */
export function acknowledgedByClause(
  event: ExpirationAlertRow,
  names: Map<string, string>,
): string {
  const name = event.acknowledgedByUserId
    ? names.get(event.acknowledgedByUserId)
    : undefined;
  return name ? ` by ${name}` : "";
}

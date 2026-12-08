/**
 * Rights-window expiration lookahead.
 *
 * An ExpirationEvent is "due" once the clock passes
 * `rightsWindow.endsAt - daysBefore days`. A nightly cron stamps `firedAt` on
 * due events, but the rights UI derives due-ness from the same rule rather than
 * trusting `firedAt`: that keeps the "Action needed" badge and the acknowledge
 * control honest whether or not the cron ever runs, which is the state a fresh
 * workspace is always in.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** The instant a lookahead event becomes due for the producer. */
export function expirationTriggerAt(endsAt: Date, daysBefore: number): Date {
  return new Date(endsAt.getTime() - daysBefore * MS_PER_DAY);
}

/** True once the lookahead window has opened. */
export function isExpirationDue(
  endsAt: Date,
  daysBefore: number,
  now: Date,
): boolean {
  return expirationTriggerAt(endsAt, daysBefore).getTime() <= now.getTime();
}

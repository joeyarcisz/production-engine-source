/**
 * Persistent per-email login lockout, shared by every server instance.
 *
 * 10 failed sign-ins for one email inside 15 minutes lock that email for 15
 * minutes. The row is keyed by the normalized email typed at the form, and a
 * failure is recorded whether or not the account exists, so a lock never
 * confirms that an email is registered. The login route answers a locked
 * email with the same generic error as a wrong password. A successful
 * sign-in deletes the row.
 *
 * The count is bumped in one INSERT ... ON CONFLICT statement so concurrent
 * failures on different instances cannot lose an increment.
 */
import { prisma } from "@/lib/prisma";

export const LOGIN_FAILURE_LIMIT = 10;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_LOCK_MS = 15 * 60 * 1000;

/** True while `email` is inside an active lock. */
export async function isLoginLocked(email: string, now = new Date()): Promise<boolean> {
  const row = await prisma.loginThrottle.findUnique({
    where: { email },
    select: { lockedUntil: true },
  });
  return Boolean(row?.lockedUntil && row.lockedUntil > now);
}

/**
 * Record one failed sign-in. Returns true when this failure tripped the lock.
 * A failure outside the current window starts a fresh window at 1.
 */
export async function recordLoginFailure(email: string, now = new Date()): Promise<boolean> {
  const cutoff = new Date(now.getTime() - LOGIN_WINDOW_MS);
  const rows = await prisma.$queryRaw<{ failedCount: number }[]>`
    INSERT INTO "LoginThrottle" ("email", "failedCount", "windowStart", "lockedUntil", "updatedAt")
    VALUES (${email}, 1, ${now}, NULL, ${now})
    ON CONFLICT ("email") DO UPDATE SET
      "failedCount" = CASE WHEN "LoginThrottle"."windowStart" <= ${cutoff}
                           THEN 1 ELSE "LoginThrottle"."failedCount" + 1 END,
      "windowStart" = CASE WHEN "LoginThrottle"."windowStart" <= ${cutoff}
                           THEN ${now} ELSE "LoginThrottle"."windowStart" END,
      "updatedAt" = ${now}
    RETURNING "failedCount"`;
  const count = Number(rows[0]?.failedCount ?? 0);
  if (count < LOGIN_FAILURE_LIMIT) return false;
  // Lock, and start the next window fresh so the lock is the whole penalty.
  await prisma.loginThrottle.update({
    where: { email },
    data: {
      lockedUntil: new Date(now.getTime() + LOGIN_LOCK_MS),
      failedCount: 0,
      windowStart: now,
    },
  });
  return true;
}

/** A successful sign-in forgets every earlier failure for the email. */
export async function clearLoginFailures(email: string): Promise<void> {
  await prisma.loginThrottle.deleteMany({ where: { email } });
}

/**
 * Named, TTL-based lock that stops a scheduled job from running twice at once.
 *
 * The problem it solves is specific. PE's QuickBooks routes sweep every active
 * tenant in a single invocation, refreshing OAuth tokens and pulling ledger
 * data. A sweep that runs long (a slow QuickBooks API, a tenant with a large
 * ledger) is still running when the next scheduled tick fires, and nothing
 * stopped the second run from starting. Two concurrent sweeps refreshing the
 * same OAuth token race each other: whichever writes second stores a refresh
 * token the provider has already rotated away, and that tenant's connection
 * dies until someone reconnects it by hand.
 *
 * TTL rather than explicit release: a cron route can return before the work it
 * kicked off has finished, so there is no reliable moment to unlock. The lock
 * frees itself after ttlMs instead. Keep ttlMs BELOW the schedule interval so a
 * stale lock can never swallow a legitimate tick, and ABOVE the expected run
 * time so a healthy run is not overtaken by the next one.
 *
 * The claim is atomic. The conditional updateMany and the unique-key create
 * race are both resolved by Postgres, so exactly one concurrent caller wins;
 * the loser's create hits the primary key and returns false.
 *
 * WorkflowLock is a PLATFORM model (lib/model-registry.ts). That is deliberate:
 * what is being serialised is the sweep itself, which is resolved before any
 * tenant scope is entered and belongs to no single tenant.
 */
import { prisma } from "@/lib/prisma";

/** Lock keys in use. Named here so two jobs cannot collide on a typo. */
export const WORKFLOW_LOCKS = {
  quickbooksRefresh: "cron:quickbooks-refresh",
  quickbooksReadSync: "cron:quickbooks-read-sync",
  trialExpiry: "cron:trial-expiry",
  freeIdle: "cron:free-idle",
  yearlyRenewal: "cron:yearly-renewal",
  billingReconcile: "cron:billing-reconcile",
  rightsLookahead: "cron:rights-lookahead",
  expireHolds: "cron:expire-holds",
  expireEstimates: "cron:expire-estimates",
  calendarFeeds: "cron:calendar-feeds",
  w9Reminders: "cron:w9-reminders",
  signupVerifyReminders: "cron:signup-verify-reminders",
  emailDigest: "cron:email-digest",
  webhookDeliveries: "cron:webhook-deliveries",
  plaidSync: "cron:plaid-sync",
  googleSheetsSync: "cron:google-sheets-sync",
  saturationSync: "cron:saturation-sync",
} as const;

/**
 * True when THIS caller acquired the lock: the row was free, its TTL had
 * expired, or it did not exist. False when another holder still owns it, in
 * which case the caller should return without doing the work.
 *
 * ONE statement, and no exception path. The obvious implementation is
 * "conditional update, and if it matched nothing try an insert and catch the
 * primary-key violation": the caught error IS the answer. It works, but it
 * decides a lock by provoking a database error, and a failed statement leaves
 * the connection in a state the next query has to recover from. On the
 * project's in-process test Postgres it does not recover: the insert aborts
 * the implicit transaction and the following update fails, so a released lock
 * reads as still held. A lock that is wrong under one of the two databases we
 * run against is not a lock.
 *
 * `INSERT … ON CONFLICT DO UPDATE … WHERE` says the same thing without ever
 * failing. Postgres evaluates the conflict and the freshness test inside a
 * single statement, so concurrent callers are serialised by the row lock and
 * exactly one sees a row count of 1. Zero means someone else still holds it.
 */
export async function claimWorkflowLock(
  key: string,
  ttlMs: number,
  runId?: string,
): Promise<boolean> {
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + ttlMs);

  const claimed = await prisma.$executeRaw`
    INSERT INTO "WorkflowLock" ("key", "lockedUntil", "runId", "updatedAt")
    VALUES (${key}, ${lockedUntil}, ${runId ?? null}, ${now})
    ON CONFLICT ("key") DO UPDATE
      SET "lockedUntil" = EXCLUDED."lockedUntil",
          "runId" = EXCLUDED."runId",
          "updatedAt" = EXCLUDED."updatedAt"
      WHERE "WorkflowLock"."lockedUntil" IS NULL
         OR "WorkflowLock"."lockedUntil" < ${now}
  `;
  return claimed === 1;
}

/**
 * Release a lock early. Optional (the TTL is the real guarantee), but a job
 * that finishes fast should hand the slot back rather than block the next tick.
 */
export async function releaseWorkflowLock(key: string): Promise<void> {
  await prisma.workflowLock
    .updateMany({ where: { key }, data: { lockedUntil: null, runId: null } })
    .catch(() => undefined);
}

/**
 * The trial-expiry sweep: read every trialing workspace, decide, move it to the
 * Free plan (or read-only when every Free spot is taken), notify, and report
 * what happened.
 *
 * `now` IS A PARAMETER, NOT A CALL TO new Date(). The route passes the real
 * clock; tests pass a fixed instant. Without that, every assertion about the
 * boundary would be a test that quietly changes meaning at midnight and starts
 * failing on a date nobody chose. The same reason lib/billing/trial.ts takes
 * the current time as an input rather than reading it.
 *
 * WHY THE WORK IS PER TENANT AND NOT ONE updateMany
 * An `updateMany({ where: { status: "TRIALING", trialEndsAt: { lte: now } } })`
 * is one query and is wrong twice over. It cannot honour the workspace's own
 * calendar: the boundary is a DATE in the tenant's timezone
 * (lib/billing/trial.ts), so a UTC comparison suspends a Los Angeles workspace
 * up to a day early, while its own shell still shows the trial running, and
 * it returns a bare count with no way to name who was suspended or tell them.
 * The loop trades a handful of queries a night for a decision that is
 * auditable one row at a time, over a candidate set that is only ever the
 * trialing workspaces.
 *
 * PARTIAL FAILURE IS NORMAL AND IS NOT FATAL. One workspace that throws is
 * caught, counted, and logged; the sweep continues. A sweep that aborted on
 * the first bad row would leave the remaining expired trials writable, which
 * is the exact defect this exists to fix.
 */
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";
import {
  decideTrialExpiry,
  emptySkipTally,
  type TrialExpiryCandidate,
  type TrialExpirySkipTally,
} from "./trial-expiry";
import {
  sendTrialExpiredEmail,
  sendTrialReminderEmail,
  sendFoundingExtendedEmail,
  TRIAL_REMINDER_DAYS,
} from "./trial-expiry-notice";
import { trialDaysLeft } from "./trial";
import { clientHasPaidAnInvoice, extendFoundingTrialIfOwed, isFoundingTenant } from "./founding";
import { claimWorkflowLock, releaseWorkflowLock } from "@/lib/workflow-lock";
import { landOnFree } from "./free-plan";

export interface TrialExpirySweepResult {
  candidates: number;
  /** Ended trials now on the Free plan. */
  movedToFree: number;
  /** Ended trials made read-only because every Free spot was taken. */
  suspended: number;
  notified: number;
  notifyFailed: number;
  /** Workspaces warned that the trial is about to end. */
  reminded: number;
  remindFailed: number;
  /** Founding trials given another month because no client has paid yet. */
  extended: number;
  failed: number;
  skipped: TrialExpirySkipTally;
}

export interface TrialExpirySweepHooks {
  /**
   * Runs immediately before the suspending write, after the decision to
   * expire but before the row is touched. Tests use it to simulate a
   * checkout landing in the gap between the read and the write; production
   * callers never pass it.
   */
  beforeSuspend?: (tenantId: string) => Promise<void>;
  /** Replaces the real reminder sender so a test can watch a send succeed. */
  sendReminder?: typeof sendTrialReminderEmail;
  /** Replaces the founding extension sender so a test can watch it. */
  sendExtended?: typeof sendFoundingExtendedEmail;
}

export async function runTrialExpirySweep(
  now: Date,
  hooks: TrialExpirySweepHooks = {},
): Promise<TrialExpirySweepResult> {
  const skipped = emptySkipTally();
  let movedToFree = 0;
  let suspended = 0;
  let notified = 0;
  let notifyFailed = 0;
  let failed = 0;
  let reminded = 0;
  let remindFailed = 0;
  let extended = 0;

  // Tenant carries no tenantId column, so it sits outside the scoping
  // extension and this cross-tenant read needs no scope (same as
  // app/api/cron/quickbooks-refresh). Only TRIALING rows are candidates, and
  // the reserved baseline fixture is excluded in the query rather than
  // fetched and then discarded.
  const candidates = await prisma.tenant.findMany({
    where: { status: "TRIALING", ...EXCLUDING_BASELINE_TENANT },
    select: {
      id: true,
      name: true,
      status: true,
      trialEndsAt: true,
      stripeSubscriptionId: true,
      createdAt: true,
    },
  });

  for (const tenant of candidates) {
    try {
      // TenantConfig and Membership are [SCOPED], so both reads happen inside
      // the tenant's own scope and the extension stamps the filter.
      const { ianaTimezone, owners, clientHasPaid } = await withTenant(
        { tenantId: tenant.id, writable: true },
        async () => {
          const [config, memberships, paid] = await Promise.all([
            prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } }),
            prisma.membership.findMany({
              where: { role: "OWNER", status: "ACTIVE" },
              select: { email: true },
            }),
            clientHasPaidAnInvoice(),
          ]);
          return {
            ianaTimezone: config?.ianaTimezone ?? null,
            owners: memberships.map((m) => m.email),
            clientHasPaid: paid,
          };
        },
      );

      // Founding 100: no client paid yet, so neither does the founder. The
      // trial moves out a month before anything below can remind or suspend.
      const extendedTo = await extendFoundingTrialIfOwed(tenant, clientHasPaid, now);
      if (extendedTo) {
        tenant.trialEndsAt = extendedTo;
        extended++;
        // Courtesy only: a failed send is logged, never retried by re-extending.
        const send = hooks.sendExtended ?? sendFoundingExtendedEmail;
        const result = await send({
          workspaceName: tenant.name,
          endsOn: formatEndDate(extendedTo, ianaTimezone ?? "UTC"),
          recipients: owners,
        }).catch((error: unknown) => ({ error: String(error) }));
        if (result === null || result.error) {
          logError(
            { route: "cron/trial-expiry", tenantId: tenant.id },
            new Error(
              result === null
                ? "Founding trial extended but the workspace has no active OWNER to tell"
                : `Founding extension email could not be sent: ${result.error}`,
            ),
          );
        }
      }

      const candidate: TrialExpiryCandidate = {
        id: tenant.id,
        status: tenant.status,
        trialEndsAt: tenant.trialEndsAt,
        stripeSubscriptionId: tenant.stripeSubscriptionId,
        ianaTimezone,
      };

      const decision = decideTrialExpiry(candidate, now);
      if (!decision.expire) {
        skipped[decision.reason] += 1;
        if (decision.reason === "no_trial_end_date") {
          // Unreachable by construction: signup always writes the date and
          // provisionUser cannot create a TRIALING tenant at all. If it ever
          // fires, a workspace is sitting in a trial that can never end, and
          // that needs a human rather than a silent skip.
          logError(
            { route: "cron/trial-expiry", tenantId: tenant.id },
            new Error("TRIALING tenant has no trialEndsAt; it can never expire"),
          );
        }
        if (decision.reason === "trial_still_running") {
          const outcome = await remindIfDue(tenant, ianaTimezone, owners, now, hooks);
          if (outcome === "reminded") reminded++;
          if (outcome === "failed") remindFailed++;
        }
        continue;
      }

      await hooks.beforeSuspend?.(tenant.id);

      // The status write is what actually ends the trial, so it happens first
      // and on its own. Everything past this point is courtesy.
      //
      // The write re-asserts the same conditions the read already checked. A
      // Stripe webhook can activate the tenant (status ACTIVE,
      // stripeSubscriptionId set) in the gap between the findMany above and
      // this write; an unconditional update would move a customer who just
      // paid onto Free. If the row no longer matches, nothing is written and
      // the tenant changed underneath the sweep, so this loop iteration backs
      // off rather than moving or emailing it.
      const landing = await landOnFree({
        tenantId: tenant.id,
        where: { status: "TRIALING", stripeSubscriptionId: null },
        overflowStatus: "SUSPENDED",
      });
      if (landing === "unchanged") {
        skipped.not_trialing += 1;
        continue;
      }
      if (landing === "free") movedToFree++;
      else suspended++;

      const result = await sendTrialExpiredEmail({
        workspaceName: tenant.name,
        recipients: owners,
        founding: await isFoundingTenant(tenant).catch(() => false),
        onFree: landing === "free",
      });
      if (result === null) {
        // Ended a trial with no active owner to tell. Rare, and worth a line
        // in the log rather than a silent success.
        notifyFailed++;
        logError(
          { route: "cron/trial-expiry", tenantId: tenant.id },
          new Error("Trial expired but the workspace has no active OWNER to notify"),
        );
      } else if (result.error) {
        notifyFailed++;
      } else {
        notified++;
      }
    } catch (error) {
      failed++;
      logError({ route: "cron/trial-expiry", tenantId: tenant.id }, error);
    }
  }

  return {
    candidates: candidates.length,
    movedToFree,
    suspended,
    notified,
    notifyFailed,
    reminded,
    remindFailed,
    extended,
    failed,
    skipped,
  };
}

/** A month outlasts any trial, so one claim means one reminder per trial. */
const REMINDER_CLAIM_TTL_MS = 30 * 24 * 60 * 60_000;

/**
 * Warn a workspace whose trial is nearly over, exactly once.
 *
 * THE WINDOW IS "N DAYS OR FEWER", NOT "EXACTLY N". A sweep that only fired on
 * the day the count read 3 would send nothing if that one night's run failed,
 * and the customer it skipped is the one who then gets locked out unwarned.
 * Any run inside the window sends, and the claim below keeps it to one.
 *
 * THE CLAIM IS A WorkflowLock ROW, which is the project's existing
 * one-statement atomic claim (lib/workflow-lock.ts) and needs no new column.
 * It is taken BEFORE the send so two overlapping sweeps cannot both send, and
 * handed back when the send fails so tomorrow's run tries again.
 *
 * A workspace that already has a subscription never reaches here: the decision
 * reports `stripe_owns_the_status` for it, not `trial_still_running`.
 */
async function remindIfDue(
  tenant: { id: string; name: string; trialEndsAt: Date | null; createdAt: Date },
  ianaTimezone: string | null,
  owners: string[],
  now: Date,
  hooks: TrialExpirySweepHooks,
): Promise<"reminded" | "failed" | "not_due"> {
  const timeZone = ianaTimezone ?? "UTC";
  const daysLeft = trialDaysLeft(tenant.trialEndsAt, now, timeZone);
  if (daysLeft === null || daysLeft > TRIAL_REMINDER_DAYS || !tenant.trialEndsAt) return "not_due";

  // Formatted before the claim: a zone Intl rejects must not burn the one send.
  const endsOn = formatEndDate(tenant.trialEndsAt, timeZone);

  const claimKey = `trial-reminder:${tenant.id}`;
  if (!(await claimWorkflowLock(claimKey, REMINDER_CLAIM_TTL_MS))) return "not_due";

  const send = hooks.sendReminder ?? sendTrialReminderEmail;
  const result = await send({
    workspaceName: tenant.name,
    daysLeft,
    endsOn,
    recipients: owners,
    founding: await isFoundingTenant(tenant).catch(() => false),
  }).catch((error: unknown) => ({ error: String(error) }));
  if (result === null || result.error) {
    await releaseWorkflowLock(claimKey);
    logError(
      { route: "cron/trial-expiry", tenantId: tenant.id },
      new Error(
        result === null
          ? "Trial is ending but the workspace has no active OWNER to remind"
          : `Trial reminder could not be sent: ${result.error}`,
      ),
    );
    return "failed";
  }
  return "reminded";
}

/** A trial end date as the customer reads it, in their zone, falling back to UTC. */
export function formatEndDate(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(date);
  }
}

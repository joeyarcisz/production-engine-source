/**
 * Idle Free workspaces give their spot back.
 *
 * Free is capped at FREE_WORKSPACE_LIMIT workspaces (lib/billing/free-plan.ts)
 * because a Free workspace is the one cost the owner carries without being
 * paid. A workspace nobody uses would hold a spot forever, so a Free workspace
 * that no one signs in to for FREE_IDLE_DAYS becomes read-only (SUSPENDED,
 * freeReleasedAt set) and its spot opens up. Nothing is deleted.
 *
 *  - A WARNING COMES FIRST. FREE_IDLE_WARNING_DAYS before the release, owners
 *    get an email, and the release never happens unless that email was sent
 *    and freeIdleWarnedAt records it. The column is written only after the
 *    send succeeds. A sign-in after the warning clears it,
 *    so a workspace that comes back and goes quiet again is warned again.
 *  - IDLE COUNTS FROM THE LATER OF THE LAST SIGN-IN AND freeSince, the day the
 *    workspace landed on Free, so a trial that sat unused for weeks is not
 *    warned on its first day on Free.
 *  - ACTIVITY IS THE LATEST UserSession.lastSeenAt. Every sign-in creates a
 *    session (lib/session-registry.ts) and every signed-in request bumps it at
 *    most every few minutes. That is the whole signal only because Free cannot
 *    use the public API or the Claude connector, which need Studio
 *    (lib/billing/plan-features.ts). If Free ever gets either, their use has to
 *    count here too, or a workspace used only through them would be released.
 *  - ONLY STATUS FREE IS SWEPT. Trials, paying workspaces and the ones the
 *    owner set up by hand are never FREE. Comp workspaces (PE_AI_COMP_BUDGETS)
 *    and the reserved baseline fixture are skipped even if they are.
 *
 * A released workspace reopens through landOnFree, under the same lock and
 * ceiling as every other way onto Free, or by buying a plan.
 *
 * `now` is a parameter for the reason lib/billing/trial-expiry-sweep.ts gives.
 */
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";
import { parseCompBudgets } from "@/lib/ai/spend-policy";
import { landOnFree, type FreeLandingOutcome } from "./free-plan";
import { sendFreeIdleWarningEmail } from "./free-idle-notice";
import { formatEndDate } from "./trial-expiry-sweep";
import { claimWorkflowLock, releaseWorkflowLock } from "@/lib/workflow-lock";

/** Days without a sign-in before a Free workspace is released. */
export const FREE_IDLE_DAYS = 60;
/** How long before the release the warning goes out. */
export const FREE_IDLE_WARNING_DAYS = 7;

const DAY_MS = 24 * 60 * 60_000;
/**
 * The sweep runs once a day, a few seconds earlier or later each time, so
 * "seven days after the warning" is read with an hour of slack. Without it a
 * run that starts a second early waits a whole extra day.
 */
const SWEEP_SLACK_MS = 60 * 60_000;
/** Holds a warning send in flight; far longer than a send, far shorter than a day. */
const WARNING_SEND_TTL_MS = 60 * 60_000;

export type FreeIdleDecision =
  /** No freeSince yet (a Free workspace from before this existed): stamp it. */
  | { action: "stamp" }
  /** Someone signed in after the warning: clear it. */
  | { action: "clear_warning" }
  | { action: "warn"; releaseAt: Date; idleDays: number }
  | { action: "release" }
  | { action: "none" };

export function decideFreeIdle(args: {
  now: Date;
  freeSince: Date | null;
  lastSeenAt: Date | null;
  warnedAt: Date | null;
}): FreeIdleDecision {
  const { now, freeSince, lastSeenAt, warnedAt } = args;
  if (!freeSince) return { action: "stamp" };
  if (warnedAt && lastSeenAt && lastSeenAt > warnedAt) return { action: "clear_warning" };

  const lastActive = lastSeenAt && lastSeenAt > freeSince ? lastSeenAt : freeSince;
  const idleMs = now.getTime() - lastActive.getTime();

  if (!warnedAt) {
    if (idleMs < (FREE_IDLE_DAYS - FREE_IDLE_WARNING_DAYS) * DAY_MS) return { action: "none" };
    return { action: "warn", releaseAt: freeIdleReleaseAt(now), idleDays: Math.floor(idleMs / DAY_MS) };
  }
  const releaseAt = freeIdleReleaseAt(warnedAt);
  if (now.getTime() >= releaseAt.getTime() - SWEEP_SLACK_MS && idleMs >= FREE_IDLE_DAYS * DAY_MS - SWEEP_SLACK_MS) {
    return { action: "release" };
  }
  return { action: "none" };
}

/** The release follows the warning by FREE_IDLE_WARNING_DAYS. */
export function freeIdleReleaseAt(warnedAt: Date): Date {
  return new Date(warnedAt.getTime() + FREE_IDLE_WARNING_DAYS * DAY_MS);
}

export interface FreeIdleSweepResult {
  candidates: number;
  stamped: number;
  warned: number;
  warnFailed: number;
  cleared: number;
  released: number;
  /** Comp workspaces left alone. */
  comped: number;
  failed: number;
}

export interface FreeIdleSweepHooks {
  /** Replaces the real warning sender so a test can watch a send. */
  sendWarning?: typeof sendFreeIdleWarningEmail;
}

export async function runFreeIdleSweep(
  now: Date,
  hooks: FreeIdleSweepHooks = {},
): Promise<FreeIdleSweepResult> {
  const result: FreeIdleSweepResult = {
    candidates: 0,
    stamped: 0,
    warned: 0,
    warnFailed: 0,
    cleared: 0,
    released: 0,
    comped: 0,
    failed: 0,
  };
  const comps = parseCompBudgets(process.env.PE_AI_COMP_BUDGETS);

  // Tenant has no tenantId column, so this cross-workspace read needs no scope
  // (as in lib/billing/trial-expiry-sweep.ts).
  const candidates = await prisma.tenant.findMany({
    where: { status: "FREE", ...EXCLUDING_BASELINE_TENANT },
    select: { id: true, name: true, slug: true, freeSince: true, freeIdleWarnedAt: true },
  });
  result.candidates = candidates.length;

  for (const tenant of candidates) {
    if (comps.has(tenant.slug)) {
      result.comped++;
      continue;
    }
    try {
      // UserSession, TenantConfig and Membership are scoped, so they are read
      // inside the workspace's own scope.
      const { lastSeenAt, ianaTimezone, owners } = await withTenant({ tenantId: tenant.id }, async () => {
        const [session, config, memberships] = await Promise.all([
          prisma.userSession.findFirst({ orderBy: { lastSeenAt: "desc" }, select: { lastSeenAt: true } }),
          prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } }),
          prisma.membership.findMany({
            where: { role: "OWNER", status: "ACTIVE" },
            select: { email: true },
          }),
        ]);
        return {
          lastSeenAt: session?.lastSeenAt ?? null,
          ianaTimezone: config?.ianaTimezone ?? null,
          owners: memberships.map((m) => m.email),
        };
      });

      const decision = decideFreeIdle({
        now,
        freeSince: tenant.freeSince,
        lastSeenAt,
        warnedAt: tenant.freeIdleWarnedAt,
      });

      // Every write re-asserts what the decision read, so a workspace that
      // bought a plan or was warned by an overlapping run is left alone.
      if (decision.action === "stamp") {
        const write = await prisma.tenant.updateMany({
          where: { id: tenant.id, status: "FREE", freeSince: null },
          data: { freeSince: now },
        });
        result.stamped += write.count;
      } else if (decision.action === "clear_warning") {
        const write = await prisma.tenant.updateMany({
          where: { id: tenant.id, status: "FREE", freeIdleWarnedAt: tenant.freeIdleWarnedAt },
          data: { freeIdleWarnedAt: null },
        });
        result.cleared += write.count;
      } else if (decision.action === "warn") {
        // The warning is recorded only once it is sent: the release keys off
        // freeIdleWarnedAt, so a run killed mid-send must leave it empty, or a
        // workspace no one warned would be released a week later. A short
        // per-workspace lock keeps two overlapping runs from both sending.
        const sendingKey = `free-idle-warning:${tenant.id}`;
        if (!(await claimWorkflowLock(sendingKey, WARNING_SEND_TTL_MS))) continue;
        try {
          const still = await prisma.tenant.findFirst({
            where: { id: tenant.id, status: "FREE", freeIdleWarnedAt: null },
            select: { id: true },
          });
          if (!still) continue;
          const send = hooks.sendWarning ?? sendFreeIdleWarningEmail;
          const sent = await send({
            workspaceName: tenant.name,
            idleDays: decision.idleDays,
            limitDays: FREE_IDLE_DAYS,
            releaseOn: formatEndDate(decision.releaseAt, ianaTimezone ?? "UTC"),
            recipients: owners,
          }).catch((error: unknown) => ({ error: String(error) }));
          if (sent === null || sent.error) {
            result.warnFailed++;
            logError(
              { route: "cron/free-idle", tenantId: tenant.id },
              new Error(
                sent === null
                  ? "Idle Free workspace has no active OWNER to warn, so it is not released"
                  : `Idle warning could not be sent: ${sent.error}`,
              ),
            );
            continue;
          }
          const write = await prisma.tenant.updateMany({
            where: { id: tenant.id, status: "FREE", freeIdleWarnedAt: null },
            data: { freeIdleWarnedAt: now },
          });
          result.warned += write.count;
        } finally {
          await releaseWorkflowLock(sendingKey);
        }
      } else if (decision.action === "release") {
        const write = await prisma.tenant.updateMany({
          where: { id: tenant.id, status: "FREE", freeIdleWarnedAt: tenant.freeIdleWarnedAt },
          data: { status: "SUSPENDED", freeReleasedAt: now },
        });
        result.released += write.count;
      }
    } catch (error) {
      result.failed++;
      logError({ route: "cron/free-idle", tenantId: tenant.id }, error);
    }
  }
  return result;
}

/**
 * An owner reopens a released workspace on Free. It goes through landOnFree,
 * so it takes a spot only while one is open; when every spot is taken it stays
 * read-only and the owner is told to choose a plan.
 */
export async function reopenOnFree(tenantId: string): Promise<FreeLandingOutcome> {
  return landOnFree({
    tenantId,
    where: { status: "SUSPENDED", freeReleasedAt: { not: null } },
    overflowStatus: "SUSPENDED",
  });
}

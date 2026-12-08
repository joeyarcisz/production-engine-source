/**
 * Yearly plans get a renewal notice a month or so before they renew.
 *
 * Stripe's own renewal reminder goes out 7 days ahead, which is late for a
 * yearly charge, and several states (California among them) expect notice of
 * a yearly auto-renewal between 15 and 45 days before it. This sweep aims at
 * that range: it emails owners when the renewal is RENEWAL_NOTICE_LATEST_DAYS
 * to RENEWAL_NOTICE_EARLIEST_DAYS away.
 *
 *  - ONLY YEARLY PLANS ARE IN THE WINDOW. A monthly period never ends more
 *    than 31 days out, so the window's near edge sits past it. The invoice
 *    preview confirms it: the renewal line must start on currentPeriodEnd and
 *    run about a year. A mismatch (a stale sync) is skipped and logged.
 *  - THE AMOUNT IS STRIPE'S. It comes from the next invoice's preview, seats
 *    and tax included, never from the catalog.
 *  - ONE NOTICE PER RENEWAL, RECORDED ONLY ONCE IT IS SENT. A short per-
 *    workspace lock stops two runs sending at once, and the "sent" marker is
 *    written after the send succeeds, keyed by the renewal date. A run killed
 *    mid-send leaves no marker, so the next night tries again.
 *  - A PLAN THAT WILL NOT RENEW IS SKIPPED: cancelAt set, or not ACTIVE or
 *    PAST_DUE. Comp workspaces (PE_AI_COMP_BUDGETS) and the reserved baseline
 *    fixture are skipped too.
 *
 * The cron runs after billing-reconcile so currentPeriodEnd is fresh.
 * `now` is a parameter for the reason lib/billing/trial-expiry-sweep.ts gives.
 */
import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";
import { parseCompBudgets } from "@/lib/ai/spend-policy";
import { claimWorkflowLock, releaseWorkflowLock } from "@/lib/workflow-lock";
import { getStripeClient } from "./stripe";
import { formatRenewalAmount, sendYearlyRenewalEmail } from "./yearly-renewal-notice";
import { formatEndDate } from "./trial-expiry-sweep";

/** The notice goes out no earlier than this many days before the renewal. */
export const RENEWAL_NOTICE_EARLIEST_DAYS = 45;
/** ...and no later than this, which is past the longest monthly period. */
export const RENEWAL_NOTICE_LATEST_DAYS = 32;

const DAY_MS = 24 * 60 * 60_000;
/** A year is 365 or 366 days; anything this long is a yearly term. */
const MIN_YEARLY_PERIOD_DAYS = 360;
/** Holds a send in flight. Far longer than a send, far shorter than the window. */
const SENDING_TTL_MS = 60 * 60_000;
/** Outlives the window, so the marker is still there on every later night. */
const SENT_TTL_MS = (RENEWAL_NOTICE_EARLIEST_DAYS + 30) * DAY_MS;

export function renewalNoticeDue(now: Date, currentPeriodEnd: Date): boolean {
  const away = currentPeriodEnd.getTime() - now.getTime();
  return away > RENEWAL_NOTICE_LATEST_DAYS * DAY_MS && away <= RENEWAL_NOTICE_EARLIEST_DAYS * DAY_MS;
}

/**
 * What the preview says the renewal costs, or null when it is not the yearly
 * renewal of the period the workspace row knows about.
 */
export function readYearlyRenewal(
  preview: Pick<Stripe.Invoice, "amount_due" | "currency"> & {
    lines: { data: { period: { start: number; end: number } }[] };
  },
  currentPeriodEnd: Date,
): { amountMinor: number; currency: string } | null {
  const renewalStart = Math.floor(currentPeriodEnd.getTime() / 1000);
  const renewal = preview.lines.data.find((line) => Math.abs(line.period.start - renewalStart) < DAY_MS / 1000);
  if (!renewal) return null;
  if (renewal.period.end - renewal.period.start < MIN_YEARLY_PERIOD_DAYS * (DAY_MS / 1000)) return null;
  return { amountMinor: preview.amount_due, currency: preview.currency };
}

export function renewalSentKey(tenantId: string, currentPeriodEnd: Date): string {
  return `yearly-renewal-sent:${tenantId}:${currentPeriodEnd.toISOString()}`;
}

export interface YearlyRenewalSweepResult {
  candidates: number;
  sent: number;
  alreadySent: number;
  notYearly: number;
  failed: number;
  comped: number;
}

export interface YearlyRenewalSweepHooks {
  /** Replaces the Stripe invoice preview so a test needs no Stripe. */
  previewRenewal?: (subscriptionId: string) => Promise<Parameters<typeof readYearlyRenewal>[0]>;
  /** Replaces the real sender so a test can watch a send. */
  sendNotice?: typeof sendYearlyRenewalEmail;
}

async function alreadySent(key: string, now: Date): Promise<boolean> {
  const row = await prisma.workflowLock.findUnique({ where: { key }, select: { lockedUntil: true } });
  return Boolean(row?.lockedUntil && row.lockedUntil > now);
}

export async function runYearlyRenewalSweep(
  now: Date,
  hooks: YearlyRenewalSweepHooks = {},
): Promise<YearlyRenewalSweepResult> {
  const result: YearlyRenewalSweepResult = {
    candidates: 0,
    sent: 0,
    alreadySent: 0,
    notYearly: 0,
    failed: 0,
    comped: 0,
  };
  const comps = parseCompBudgets(process.env.PE_AI_COMP_BUDGETS);
  const previewRenewal =
    hooks.previewRenewal ??
    ((subscription: string) => getStripeClient().invoices.createPreview({ subscription }));
  const send = hooks.sendNotice ?? sendYearlyRenewalEmail;

  // Tenant has no tenantId column, so this cross-workspace read needs no scope
  // (as in lib/billing/trial-expiry-sweep.ts).
  const candidates = await prisma.tenant.findMany({
    where: {
      status: { in: ["ACTIVE", "PAST_DUE"] },
      stripeSubscriptionId: { not: null },
      cancelAt: null,
      currentPeriodEnd: {
        gt: new Date(now.getTime() + RENEWAL_NOTICE_LATEST_DAYS * DAY_MS),
        lte: new Date(now.getTime() + RENEWAL_NOTICE_EARLIEST_DAYS * DAY_MS),
      },
      ...EXCLUDING_BASELINE_TENANT,
    },
    select: { id: true, name: true, slug: true, stripeSubscriptionId: true, currentPeriodEnd: true },
  });
  result.candidates = candidates.length;

  for (const tenant of candidates) {
    if (comps.has(tenant.slug)) {
      result.comped++;
      continue;
    }
    const periodEnd = tenant.currentPeriodEnd!;
    const sentKey = renewalSentKey(tenant.id, periodEnd);
    const sendingKey = `yearly-renewal-sending:${tenant.id}`;
    try {
      if (await alreadySent(sentKey, now)) {
        result.alreadySent++;
        continue;
      }
      if (!(await claimWorkflowLock(sendingKey, SENDING_TTL_MS))) continue;
      try {
        // Read again under the lock: a run that just finished has written it.
        if (await alreadySent(sentKey, now)) {
          result.alreadySent++;
          continue;
        }
        const renewal = readYearlyRenewal(await previewRenewal(tenant.stripeSubscriptionId!), periodEnd);
        if (!renewal) {
          result.notYearly++;
          logError(
            { route: "cron/yearly-renewal", tenantId: tenant.id },
            new Error("Renewal in the yearly window is not a yearly renewal of currentPeriodEnd; no notice sent"),
          );
          continue;
        }

        // TenantConfig and Membership are scoped, so they are read inside the
        // workspace's own scope.
        const { ianaTimezone, owners } = await withTenant({ tenantId: tenant.id }, async () => {
          const [config, memberships] = await Promise.all([
            prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } }),
            prisma.membership.findMany({ where: { role: "OWNER", status: "ACTIVE" }, select: { email: true } }),
          ]);
          return { ianaTimezone: config?.ianaTimezone ?? null, owners: memberships.map((m) => m.email) };
        });

        const sent = await send({
          workspaceName: tenant.name,
          renewsOn: formatEndDate(periodEnd, ianaTimezone ?? "UTC"),
          amount: formatRenewalAmount(renewal.amountMinor, renewal.currency),
          recipients: owners,
        }).catch((error: unknown) => ({ error: String(error) }));
        if (sent === null || sent.error) {
          result.failed++;
          logError(
            { route: "cron/yearly-renewal", tenantId: tenant.id },
            new Error(
              sent === null
                ? "Yearly plan renewing soon has no active OWNER to notify"
                : `Yearly renewal notice could not be sent: ${sent.error}`,
            ),
          );
          continue;
        }
        await claimWorkflowLock(sentKey, SENT_TTL_MS);
        result.sent++;
      } finally {
        await releaseWorkflowLock(sendingKey);
      }
    } catch (error) {
      result.failed++;
      logError({ route: "cron/yearly-renewal", tenantId: tenant.id }, error);
    }
  }
  return result;
}

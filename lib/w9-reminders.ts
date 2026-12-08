/**
 * The sweep that re-emails crew who were sent a W-9 request and have not
 * uploaded.
 *
 * `now` IS A PARAMETER, NOT A CALL TO new Date(). The route passes the real
 * clock; tests pass a fixed instant, which is the only way to assert the
 * boundary without a test that changes meaning at midnight. Same rule as
 * lib/pre-pro/expire-lapsed-holds.ts.
 *
 * PARTIAL FAILURE IS NORMAL AND IS NOT FATAL. One tenant that throws is
 * caught, counted and logged; the sweep continues. Aborting on the first bad
 * row would leave every later tenant's reminders unsent, which is the defect
 * this exists to fix.
 *
 * CLAIM BEFORE SEND. Two overlapping sweeps must not double-send: the row is
 * claimed with a compare-and-set updateMany (reminderCount must still match
 * what was read) before the email goes out. A dead address is not hammered
 * daily either, because the claim stands even when the send itself fails.
 */
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";
import { sendEmail, isEmailAccepted } from "@/lib/resend-client";
import { buildW9RequestEmail, W9_FROM } from "@/lib/w9-request-email";
import { buildW9UploadUrl } from "@/lib/w9-requests";

export const W9_REMINDER_INTERVAL_DAYS = 3;
export const W9_REMINDER_MAX = 3;

const REMINDER_INTERVAL_MS = W9_REMINDER_INTERVAL_DAYS * 24 * 60 * 60 * 1000;

export interface W9ReminderSweepResult {
  tenants: number;
  reminded: number;
  failed: number;
}

/** Pure: is this row due for another reminder right now. */
export function isW9ReminderDue(
  row: {
    status: string;
    recipientEmail: string | null;
    lastEmailSentAt: Date | null;
    lastReminderAt: Date | null;
    reminderCount: number;
  },
  now: Date,
): boolean {
  if (row.status !== "REQUESTED" && row.status !== "VIEWED") return false;
  if (!row.recipientEmail) return false;
  if (!row.lastEmailSentAt) return false;
  if (row.reminderCount >= W9_REMINDER_MAX) return false;
  const since = row.lastReminderAt ?? row.lastEmailSentAt;
  return since.getTime() <= now.getTime() - REMINDER_INTERVAL_MS;
}

/** Re-email every crew member whose W-9 request has gone quiet, in every workspace. */
export async function runW9ReminderSweep(
  now: Date,
  deps: { send?: typeof sendEmail; baseUrl?: string } = {},
): Promise<W9ReminderSweepResult> {
  const send = deps.send ?? sendEmail;
  const baseUrl =
    deps.baseUrl ?? process.env.NEXT_PUBLIC_SITE_URL ?? "https://production-engine.com";

  let reminded = 0;
  let failed = 0;

  // Tenant carries no tenantId column, so it sits outside the scoping
  // extension and this cross-tenant read needs no scope.
  const tenants = await prisma.tenant.findMany({
    where: EXCLUDING_BASELINE_TENANT,
    select: { id: true },
  });

  for (const tenant of tenants) {
    try {
      reminded += await withTenant(
        { tenantId: tenant.id, writable: true },
        () => remindForCurrentTenant(now, send, baseUrl),
      );
    } catch (error) {
      failed++;
      logError({ route: "cron/w9-reminders", tenantId: tenant.id }, error);
    }
  }

  return { tenants: tenants.length, reminded, failed };
}

/** The per-workspace half. Assumes an ambient writable tenant scope. */
async function remindForCurrentTenant(
  now: Date,
  send: typeof sendEmail,
  baseUrl: string,
): Promise<number> {
  const candidates = await prisma.w9Request.findMany({
    where: {
      status: { in: ["REQUESTED", "VIEWED"] },
      reminderCount: { lt: W9_REMINDER_MAX },
      lastEmailSentAt: { not: null },
      recipientEmail: { not: null },
    },
    select: {
      id: true,
      token: true,
      status: true,
      recipientName: true,
      recipientEmail: true,
      lastEmailSentAt: true,
      lastReminderAt: true,
      reminderCount: true,
    },
  });

  const due = candidates.filter((row) => isW9ReminderDue(row, now));
  if (due.length === 0) return 0;

  const config = await prisma.tenantConfig.findFirst({
    select: { companyName: true },
  });
  const companyName = config?.companyName ?? "Production Engine";

  let reminded = 0;
  for (const row of due) {
    try {
      // Compare-and-set claim: two overlapping sweeps race, and only the one
      // that still sees the read-time reminderCount wins the send.
      const claim = await prisma.w9Request.updateMany({
        where: { id: row.id, reminderCount: row.reminderCount },
        data: { reminderCount: { increment: 1 }, lastReminderAt: now },
      });
      if (claim.count === 0) continue;

      const result = await send(
        {
          from: W9_FROM,
          to: row.recipientEmail as string,
          ...buildW9RequestEmail({
            recipientName: row.recipientName,
            companyName,
            url: buildW9UploadUrl(baseUrl, row.token),
            reminder: true,
          }),
        },
        { route: "cron/w9-reminders", ref: { kind: "w9Request", id: row.id } },
      );

      if (isEmailAccepted(result)) {
        await prisma.w9Request.update({
          where: { id: row.id },
          data: { lastEmailProviderId: result.id, lastEmailError: null },
        });
        reminded++;
      } else {
        await prisma.w9Request.update({
          where: { id: row.id },
          data: { lastEmailError: result.error },
        });
      }
    } catch (error) {
      logError({ route: "cron/w9-reminders (row)", w9RequestId: row.id }, error);
    }
  }

  return reminded;
}

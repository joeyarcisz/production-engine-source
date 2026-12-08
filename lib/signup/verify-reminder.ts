/**
 * One reminder, about a day after signup, to someone who asked for a
 * workspace and never confirmed the address.
 *
 * A signup is a SignupRequest row and an email (lib/signup/service.ts). If the
 * email is missed, buried or opened and set aside, nothing ever asks again and
 * the row sits unconsumed forever. This sweep asks once.
 *
 * `now` IS A PARAMETER, NOT A CALL TO new Date(), and the sender is injectable,
 * same rule as lib/w9-reminders.ts: tests pass a fixed instant and a fake
 * sender, so no test can reach a real mailbox.
 *
 * WHO GETS ONE. A row whose verifyReminderDueAt has passed, that is not
 * consumed (verified, or superseded by a newer request for the same address),
 * that has not been claimed for a reminder already, and that is under a week
 * old. verifyReminderDueAt is stamped by createSignupRequest, so every row
 * written before this shipped has null there and can never qualify: there is
 * no accidental backfill. Reminding old signups is a separate, deliberate
 * UPDATE of that column.
 *
 * NEVER TO SOMEONE WHO VERIFIED. consumedAt covers the link being used. A login
 * can also arrive another way (a provisioned account, an alias of this address
 * that verified), so the mailbox is checked for a login right before sending,
 * the same check signup itself makes. A mailbox with a login is taken out of
 * the queue with no email.
 *
 * NEVER TO A DEAD ADDRESS. If any earlier email to the address bounced or was
 * marked as spam (EmailSend status bounced or complained, or a bounce or
 * complaint time on file), the row is taken out of the queue with no email.
 * The provider suppresses such addresses, and mailing them again only harms
 * the sender's reputation. A failed status is not counted: that is a
 * provider-side send error, not a dead mailbox.
 *
 * AT MOST ONE, EVEN ACROSS RERUNS. The row is claimed with a compare-and-set
 * updateMany before the send: verifyReminderSentAt must still be null and the
 * token must still be the one read. Only one run can win that, and a rerun
 * reads the stamp and skips the row. The claim stands even when the send
 * fails, so a dead address is never retried.
 *
 * A FRESH LINK. Only the token's hash is stored, so the original link cannot
 * be rebuilt. The claim rotates the token in the same statement and the
 * reminder carries the new one, which replaces the first (lib/link-expiry.ts:
 * a link stays open until it is used or replaced). If the provider certainly
 * did not take the message, the old hash is written back, so the first
 * email's link keeps working for a reminder that never left.
 */
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { isEmailAccepted, sendEmail, type SendEmailResult } from "@/lib/resend-client";
import { mailboxHasLogin, newSignupToken, sendSignupVerificationEmail } from "./service";

/** A reminder this late reads as spam, not help. A long cron outage skips them. */
export const VERIFY_REMINDER_MAX_AGE_DAYS = 7;

/** Rows per run. Hourly runs drain any realistic backlog; this caps one bad hour. */
export const VERIFY_REMINDER_BATCH = 100;

const MAX_AGE_MS = VERIFY_REMINDER_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;

export interface VerifyReminderSweepResult {
  /** Rows due when the run started. */
  due: number;
  /** Reminders the email provider accepted. */
  reminded: number;
  /**
   * Due rows taken out of the queue with no email: the mailbox already has a
   * login, or an earlier email to it bounced or was marked as spam.
   */
  skipped: number;
  /** Claimed rows whose send was not accepted, or that threw. */
  failed: number;
}

/** Pure: should this row get its one reminder right now. */
export function isVerifyReminderDue(
  row: {
    createdAt: Date;
    consumedAt: Date | null;
    expiresAt: Date;
    verifyReminderDueAt: Date | null;
    verifyReminderSentAt: Date | null;
  },
  now: Date,
): boolean {
  if (row.consumedAt) return false;
  if (row.verifyReminderSentAt) return false;
  if (!row.verifyReminderDueAt) return false;
  if (row.verifyReminderDueAt.getTime() > now.getTime()) return false;
  if (row.expiresAt.getTime() <= now.getTime()) return false;
  return row.createdAt.getTime() > now.getTime() - MAX_AGE_MS;
}

/**
 * True only when the provider certainly did not take the message. "unconfirmed"
 * means it may have gone out, and then its link is the live one.
 */
function certainlyNotSent(result: SendEmailResult): boolean {
  return (
    result.deliveryState === "rejected" ||
    result.deliveryState === "unavailable" ||
    result.deliveryState === "failed"
  );
}

/** True when an earlier email to this address bounced or drew a spam complaint. */
async function addressHasBounced(email: string): Promise<boolean> {
  const hit = await prisma.emailSend.findFirst({
    where: {
      toEmail: { equals: email, mode: "insensitive" },
      OR: [
        { status: { in: ["bounced", "complained"] } },
        { bouncedAt: { not: null } },
        { complainedAt: { not: null } },
      ],
    },
    select: { id: true },
  });
  return hit !== null;
}

/** Send the one reminder to every signup that is due for it. */
export async function runVerifyReminderSweep(
  now: Date,
  deps: { send?: typeof sendEmail; baseUrl?: string } = {},
): Promise<VerifyReminderSweepResult> {
  const send = deps.send ?? sendEmail;
  const baseUrl =
    deps.baseUrl ?? process.env.NEXT_PUBLIC_SITE_URL ?? "https://production-engine.com";

  // SignupRequest is a [PLATFORM] model: no tenant exists yet, so no scope.
  const candidates = await prisma.signupRequest.findMany({
    where: {
      consumedAt: null,
      verifyReminderSentAt: null,
      verifyReminderDueAt: { lte: now },
      expiresAt: { gt: now },
      createdAt: { gt: new Date(now.getTime() - MAX_AGE_MS) },
    },
    orderBy: { verifyReminderDueAt: "asc" },
    take: VERIFY_REMINDER_BATCH,
    select: {
      id: true,
      email: true,
      companyName: true,
      tokenHash: true,
      createdAt: true,
      consumedAt: true,
      expiresAt: true,
      verifyReminderDueAt: true,
      verifyReminderSentAt: true,
    },
  });
  const due = candidates.filter((row) => isVerifyReminderDue(row, now));

  let reminded = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of due) {
    try {
      if (
        (await mailboxHasLogin(prisma, row.email)) ||
        (await addressHasBounced(row.email))
      ) {
        // Already has a way in, or the address is dead. Take the row out of
        // the queue, send nothing.
        await prisma.signupRequest.updateMany({
          where: { id: row.id, verifyReminderSentAt: null },
          data: { verifyReminderDueAt: null },
        });
        skipped++;
        continue;
      }

      // Compare-and-set claim, and the token rotation, in one statement. A
      // rerun or an overlapping run reads the stamp, or matches zero rows.
      const fresh = newSignupToken();
      const claim = await prisma.signupRequest.updateMany({
        where: {
          id: row.id,
          tokenHash: row.tokenHash,
          consumedAt: null,
          verifyReminderSentAt: null,
          expiresAt: { gt: now },
        },
        data: { verifyReminderSentAt: now, tokenHash: fresh.tokenHash },
      });
      if (claim.count !== 1) continue;

      let result: SendEmailResult;
      try {
        result = await sendSignupVerificationEmail(
          {
            email: row.email,
            companyName: row.companyName,
            rawToken: fresh.rawToken,
            baseUrl,
            reminder: true,
          },
          { send },
        );
      } catch (error) {
        result = {
          id: null,
          error: error instanceof Error ? error.message : "unknown send error",
          deliveryState: "failed",
        };
      }

      if (isEmailAccepted(result)) {
        reminded++;
        continue;
      }

      failed++;
      logError(
        { route: "cron/signup-verify-reminders", signupRequestId: row.id },
        new Error(result.error ?? "Email provider did not accept the reminder"),
      );
      if (certainlyNotSent(result)) {
        // The reminder never left, so the first email's link is the only one
        // they have. Put it back. Matched on the new hash and still pending,
        // so a verification that landed in between is left alone.
        await prisma.signupRequest.updateMany({
          where: { id: row.id, tokenHash: fresh.tokenHash, consumedAt: null },
          data: { tokenHash: row.tokenHash },
        });
      }
    } catch (error) {
      failed++;
      logError({ route: "cron/signup-verify-reminders (row)", signupRequestId: row.id }, error);
    }
  }

  return { due: due.length, reminded, skipped, failed };
}

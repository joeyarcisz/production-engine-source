/**
 * The emails a workspace gets as its free trial ends: a reminder before, and a
 * notice after saying it moved to the Free plan, or went read-only because
 * every Free spot was taken (lib/billing/free-plan.ts).
 *
 * SENDING IS NEVER ALLOWED TO BLOCK SUSPENDING. Every function here either
 * returns a result or swallows into one, and the sweep
 * (app/api/cron/trial-expiry/route.ts) suspends first and notifies second. A
 * missing RESEND_API_KEY, a Resend outage, a workspace with no owner on it, or
 * an unset NEXT_PUBLIC_APP_URL must each produce a logged, counted failure and
 * nothing worse. The alternative, a sweep that throws partway and leaves half
 * the expired trials writable, is the bug this whole change exists to remove.
 *
 * The copy tells the truth the product already implements: nothing was
 * deleted, everything stays readable, and paying restores editing. That is
 * lib/billing/enforcement.ts's read-only grace guarantee stated in a sentence,
 * and the pricing page makes the same promise.
 */
import { sendEmail, type SendEmailResult } from "@/lib/resend-client";
import { PLATFORM_REPLY_TO_EMAIL } from "@/lib/platform/mail";
import { getBillingAppUrl } from "./stripe";
import { formatPlanPrice, PLAN_CATALOG, THE_PLAN } from "./catalog";

/** Free's limits in one sentence, read from the catalog so the copy cannot drift. */
function freeLimits(): string {
  const free = PLAN_CATALOG.FREE;
  const mb = Math.round(free.storageBytes / (1024 * 1024));
  return `${free.activeProjectLimit} live production at a time, ${mb} MB of files and ${free.monthlyEmails} emails a month`;
}

/** Founding 100 terms, stated wherever a founder is asked to choose a plan. */
const FOUNDING_PARAGRAPH =
  `<p style="line-height:1.6;border-left:2px solid #e0e0e0;padding-left:12px"><strong>One plan now, and it costs less than your founding rate.</strong> Production Engine is a single plan at ${formatPlanPrice(THE_PLAN.monthlyCents)} a month or ${formatPlanPrice(THE_PLAN.yearlyCents)} a year, with every feature and unlimited team seats. That is below the $199 founding rate you were promised.</p>`;

const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ?? "Production Engine <no-reply@production-engine.com>";

/** Local copy, matching lib/password-recovery.ts and lib/estimate-response-effects.ts. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * The billing settings URL, or null when this deployment cannot name itself.
 *
 * getBillingAppUrl() throws in production on an unset NEXT_PUBLIC_APP_URL,
 * which is correct for Checkout (a redirect to nowhere is worse than an error)
 * and wrong here: an email without a button still tells the customer what
 * happened, and a throw would take the sweep down with it.
 */
export function billingSettingsUrl(): string | null {
  try {
    return `${getBillingAppUrl()}/app/settings`;
  } catch {
    return null;
  }
}

export function buildTrialExpiredEmail(args: {
  workspaceName: string;
  settingsUrl: string | null;
  founding?: boolean;
  /** True when the workspace moved to Free; false when every spot was taken. */
  onFree: boolean;
}): { subject: string; html: string } {
  const name = escapeHtml(args.workspaceName);
  const button = args.settingsUrl
    ? `<div style="margin:32px 0"><a href="${escapeHtml(args.settingsUrl)}" style="display:inline-block;background:#e0e0e0;color:#000;padding:14px 28px;text-decoration:none;font-weight:bold;text-transform:uppercase;letter-spacing:2px;font-size:13px">Choose a plan</a></div>`
    : `<p style="line-height:1.6">Open Company Settings in Production Engine to choose a plan.</p>`;

  const html =
    `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#0a0a0a;color:#e0e0e0;margin:0;padding:32px">` +
    `<div style="max-width:560px;margin:0 auto;background:#0f0f0f;border:1px solid #303030;padding:32px">` +
    `<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#999;margin-bottom:16px">Production Engine</div>` +
    `<h1 style="font-size:24px;text-transform:uppercase;color:#fff;margin:0 0 24px">Your free trial has ended</h1>` +
    (args.onFree
      ? `<p style="line-height:1.6">The free trial for ${name} ended, so the workspace is now on the Free plan.</p>` +
        `<p style="line-height:1.6">Nothing was deleted, and the workspace keeps working within Free's limits: ${freeLimits()}. AI generation runs on credits you buy in Plan &amp; Billing. Anything past those limits stays readable.</p>`
      : `<p style="line-height:1.6">The free trial for ${name} ended. Every spot on the Free plan is taken right now, so the workspace is read-only.</p>` +
        `<p style="line-height:1.6">Nothing was deleted. Every estimate, project, document and client record stays exactly where it was and everyone on the workspace can still open and read it. What is paused is editing, AI generation, and sending.</p>`) +
    (args.founding ? FOUNDING_PARAGRAPH : "") +
    button +
    (args.onFree
      ? `<p style="font-size:13px;color:#999;line-height:1.6">A plan lifts those limits and includes AI credits every month. If you would rather talk it through first, reply to this email.</p>`
      : `<p style="font-size:13px;color:#999;line-height:1.6">Choosing a plan restores editing immediately. If you would rather talk it through first, reply to this email.</p>`) +
    `</div></body></html>`;

  return { subject: `${args.workspaceName}: your Production Engine free trial has ended`, html };
}

/**
 * Notify one workspace. Returns the per-recipient results; the caller counts
 * them. Recipients are the OWNER memberships, the people who can actually act
 * on it, since Stripe Checkout is OWNER-gated (app/api/stripe/checkout/route.ts).
 */
export async function sendTrialExpiredEmail(args: {
  workspaceName: string;
  recipients: string[];
  founding?: boolean;
  onFree: boolean;
}): Promise<SendEmailResult | null> {
  if (args.recipients.length === 0) return null;
  const { subject, html } = buildTrialExpiredEmail({
    workspaceName: args.workspaceName,
    settingsUrl: billingSettingsUrl(),
    founding: args.founding,
    onFree: args.onFree,
  });
  return sendEmail(
    {
      from: PLATFORM_MAIL_FROM,
      to: args.recipients,
      replyTo: PLATFORM_REPLY_TO_EMAIL,
      subject,
      html,
    },
    { route: "app/api/cron/trial-expiry.sendTrialExpiredEmail", platform: true },
  );
}

/** How many days before the end date the reminder goes out. */
export const TRIAL_REMINDER_DAYS = 3;

/**
 * The warning that comes BEFORE the email above. A workspace that goes
 * read-only with no notice reads as a billing failure even when nothing
 * failed, and the person it surprises is usually mid-project. The copy names
 * the date and says what the ended email says: nothing is deleted, and a plan
 * keeps editing on.
 */
export function buildTrialReminderEmail(args: {
  workspaceName: string;
  daysLeft: number;
  endsOn: string;
  settingsUrl: string | null;
  founding?: boolean;
}): { subject: string; html: string } {
  const name = escapeHtml(args.workspaceName);
  const when =
    args.daysLeft <= 0
      ? "today"
      : args.daysLeft === 1
        ? "tomorrow"
        : `in ${args.daysLeft} days`;
  const button = args.settingsUrl
    ? `<div style="margin:32px 0"><a href="${escapeHtml(args.settingsUrl)}" style="display:inline-block;background:#e0e0e0;color:#000;padding:14px 28px;text-decoration:none;font-weight:bold;text-transform:uppercase;letter-spacing:2px;font-size:13px">Choose a plan</a></div>`
    : `<p style="line-height:1.6">Open Plan &amp; Billing in Production Engine to choose a plan.</p>`;

  const html =
    `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#0a0a0a;color:#e0e0e0;margin:0;padding:32px">` +
    `<div style="max-width:560px;margin:0 auto;background:#0f0f0f;border:1px solid #303030;padding:32px">` +
    `<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#999;margin-bottom:16px">Production Engine</div>` +
    `<h1 style="font-size:24px;text-transform:uppercase;color:#fff;margin:0 0 24px">Your free trial ends ${when}</h1>` +
    `<p style="line-height:1.6">The free trial for ${name} ends on ${escapeHtml(args.endsOn)}. After that the workspace moves to the Free plan: ${freeLimits()}, with AI on credits you buy. Free has a limited number of spots, and if none is open that day the workspace becomes read-only until a plan is chosen.</p>` +
    `<p style="line-height:1.6">Nothing will be deleted. Every estimate, project, document and client record stays where it is and stays readable. Choosing a plan before the date keeps everything you use now without a gap.</p>` +
    (args.founding ? FOUNDING_PARAGRAPH : "") +
    button +
    `<p style="font-size:13px;color:#999;line-height:1.6">No card is on file, so nothing is charged unless you choose a plan. Questions? Reply to this email.</p>` +
    `</div></body></html>`;

  return { subject: `${args.workspaceName}: your Production Engine free trial ends ${when}`, html };
}

export async function sendTrialReminderEmail(args: {
  workspaceName: string;
  daysLeft: number;
  endsOn: string;
  recipients: string[];
  founding?: boolean;
}): Promise<SendEmailResult | null> {
  if (args.recipients.length === 0) return null;
  const { subject, html } = buildTrialReminderEmail({
    workspaceName: args.workspaceName,
    daysLeft: args.daysLeft,
    endsOn: args.endsOn,
    settingsUrl: billingSettingsUrl(),
    founding: args.founding,
  });
  return sendEmail(
    {
      from: PLATFORM_MAIL_FROM,
      to: args.recipients,
      replyTo: PLATFORM_REPLY_TO_EMAIL,
      subject,
      html,
    },
    { route: "app/api/cron/trial-expiry.sendTrialReminderEmail", platform: true },
  );
}

/**
 * Founding 100: the note a founder gets when the sweep extends their trial
 * because no client has paid them through Production Engine yet. Sent once
 * per extension; the extension write is guarded by the old end date, so a
 * rerun cannot extend or send twice.
 */
export function buildFoundingExtendedEmail(args: {
  workspaceName: string;
  endsOn: string;
  settingsUrl: string | null;
}): { subject: string; html: string } {
  const name = escapeHtml(args.workspaceName);
  const button = args.settingsUrl
    ? `<div style="margin:32px 0"><a href="${escapeHtml(args.settingsUrl.replace(/\/app\/settings$/, "/app"))}" style="display:inline-block;background:#e0e0e0;color:#000;padding:14px 28px;text-decoration:none;font-weight:bold;text-transform:uppercase;letter-spacing:2px;font-size:13px">Open your workspace</a></div>`
    : "";
  const html =
    `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#0a0a0a;color:#e0e0e0;margin:0;padding:32px">` +
    `<div style="max-width:560px;margin:0 auto;background:#0f0f0f;border:1px solid #303030;padding:32px">` +
    `<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#999;margin-bottom:16px">Production Engine · Founding 100</div>` +
    `<h1 style="font-size:24px;text-transform:uppercase;color:#fff;margin:0 0 24px">Another month on us</h1>` +
    `<p style="line-height:1.6">No client has paid ${name} through a Production Engine invoice yet, so you do not pay us either. Your free run now goes to ${escapeHtml(args.endsOn)}.</p>` +
    `<p style="line-height:1.6">Send your next invoice from Production Engine. When a client pays it, your free run ends on its date and the plan is ${formatPlanPrice(THE_PLAN.monthlyCents)} a month for your whole team.</p>` +
    button +
    `<p style="font-size:13px;color:#999;line-height:1.6">The free run lasts up to a year from signup. Questions or a job to import? Reply to this email.</p>` +
    `</div></body></html>`;
  return { subject: `${args.workspaceName}: no client payment yet, so another month free`, html };
}

export async function sendFoundingExtendedEmail(args: {
  workspaceName: string;
  endsOn: string;
  recipients: string[];
}): Promise<SendEmailResult | null> {
  if (args.recipients.length === 0) return null;
  const { subject, html } = buildFoundingExtendedEmail({
    workspaceName: args.workspaceName,
    endsOn: args.endsOn,
    settingsUrl: billingSettingsUrl(),
  });
  return sendEmail(
    {
      from: PLATFORM_MAIL_FROM,
      to: args.recipients,
      replyTo: PLATFORM_REPLY_TO_EMAIL,
      subject,
      html,
    },
    { route: "app/api/cron/trial-expiry.sendFoundingExtendedEmail", platform: true },
  );
}

/**
 * Founding 100 referral: the note a founder gets when a company claims a
 * founding spot through their link and their free run moves out a month. It
 * does not name the new company: the founder shared the link, but whether a
 * given company signed up is that company's business.
 */
export function buildReferralCreditEmail(args: {
  workspaceName: string;
  endsOn: string;
  referralUrl: string;
}): { subject: string; html: string } {
  const url = escapeHtml(args.referralUrl);
  const html =
    `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#0a0a0a;color:#e0e0e0;margin:0;padding:32px">` +
    `<div style="max-width:560px;margin:0 auto;background:#0f0f0f;border:1px solid #303030;padding:32px">` +
    `<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#999;margin-bottom:16px">Production Engine · Founding 100</div>` +
    `<h1 style="font-size:24px;text-transform:uppercase;color:#fff;margin:0 0 24px">Your link earned a month</h1>` +
    `<p style="line-height:1.6">A production company just claimed a founding spot through your link, so ${escapeHtml(args.workspaceName)} gets another month of Studio free. Your free run now goes to ${escapeHtml(args.endsOn)}.</p>` +
    `<p style="line-height:1.6">Every company that claims a spot through it adds another month, up to a year from your signup. Send it to anyone who runs productions:</p>` +
    `<p style="line-height:1.6;border-left:2px solid #e0e0e0;padding-left:12px"><a href="${url}" style="color:#fff">${url}</a></p>` +
    `<p style="font-size:13px;color:#999;line-height:1.6">Questions? Reply to this email.</p>` +
    `</div></body></html>`;
  return { subject: `${args.workspaceName}: your referral link earned another month free`, html };
}

export async function sendReferralCreditEmail(args: {
  workspaceName: string;
  endsOn: string;
  referralUrl: string;
  recipients: string[];
}): Promise<SendEmailResult | null> {
  if (args.recipients.length === 0) return null;
  const { subject, html } = buildReferralCreditEmail(args);
  return sendEmail(
    {
      from: PLATFORM_MAIL_FROM,
      to: args.recipients,
      replyTo: PLATFORM_REPLY_TO_EMAIL,
      subject,
      html,
    },
    { route: "app/api/auth/signup/verify.sendReferralCreditEmail", platform: true },
  );
}

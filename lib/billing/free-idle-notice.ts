/**
 * The warning an idle Free workspace gets a week before it becomes read-only
 * (lib/billing/free-idle.ts). Sent to active owners as platform mail, so it
 * never counts against the workspace's own email allowance.
 *
 * The copy says what the product does: signing in is all it takes to keep the
 * workspace on Free, nothing is deleted, and afterward an owner can reopen it
 * on Free while there is room, or choose a plan.
 */
import { sendEmail, type SendEmailResult } from "@/lib/resend-client";
import { PLATFORM_REPLY_TO_EMAIL } from "@/lib/platform/mail";
import { billingSettingsUrl } from "./trial-expiry-notice";

const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ?? "Production Engine <no-reply@production-engine.com>";

/** Local copy, matching lib/billing/trial-expiry-notice.ts. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildFreeIdleWarningEmail(args: {
  workspaceName: string;
  idleDays: number;
  /** FREE_IDLE_DAYS, passed in so this file does not import the sweep. */
  limitDays: number;
  releaseOn: string;
  settingsUrl: string | null;
}): { subject: string; html: string } {
  const name = escapeHtml(args.workspaceName);
  const releaseOn = escapeHtml(args.releaseOn);
  const button = args.settingsUrl
    ? `<div style="margin:32px 0"><a href="${escapeHtml(args.settingsUrl)}" style="display:inline-block;background:#e0e0e0;color:#000;padding:14px 28px;text-decoration:none;font-weight:bold;text-transform:uppercase;letter-spacing:2px;font-size:13px">Sign in</a></div>`
    : `<p style="line-height:1.6">Sign in to Production Engine to keep it on Free.</p>`;

  const html =
    `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#0a0a0a;color:#e0e0e0;margin:0;padding:32px">` +
    `<div style="max-width:560px;margin:0 auto;background:#0f0f0f;border:1px solid #303030;padding:32px">` +
    `<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#999;margin-bottom:16px">Production Engine</div>` +
    `<h1 style="font-size:24px;text-transform:uppercase;color:#fff;margin:0 0 24px">Your workspace goes read-only on ${releaseOn}</h1>` +
    `<p style="line-height:1.6">No one has signed in to ${name} in the last ${args.idleDays} days. The Free plan has a limited number of spots, so a Free workspace that goes ${args.limitDays} days without a sign-in becomes read-only and its spot opens up for someone else.</p>` +
    `<p style="line-height:1.6">To keep ${name} on Free, sign in before ${releaseOn}. That is all it takes.</p>` +
    button +
    `<p style="line-height:1.6">Nothing will be deleted. Every estimate, project, document and client record stays where it is and stays readable. After ${releaseOn}, an owner can reopen the workspace on Free from Plan &amp; Billing while Free has room, or choose a plan.</p>` +
    `<p style="font-size:13px;color:#999;line-height:1.6">Questions? Reply to this email.</p>` +
    `</div></body></html>`;

  return { subject: `${args.workspaceName}: your Production Engine workspace goes read-only on ${args.releaseOn}`, html };
}

export async function sendFreeIdleWarningEmail(args: {
  workspaceName: string;
  idleDays: number;
  limitDays: number;
  releaseOn: string;
  recipients: string[];
}): Promise<SendEmailResult | null> {
  if (args.recipients.length === 0) return null;
  const { subject, html } = buildFreeIdleWarningEmail({
    workspaceName: args.workspaceName,
    idleDays: args.idleDays,
    limitDays: args.limitDays,
    releaseOn: args.releaseOn,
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
    { route: "app/api/cron/free-idle.sendFreeIdleWarningEmail", platform: true },
  );
}

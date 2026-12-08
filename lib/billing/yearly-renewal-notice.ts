/**
 * The notice a yearly plan gets a month or so before it renews
 * (lib/billing/yearly-renewal.ts). Sent to active owners as platform mail, so
 * it never counts against the workspace's own email allowance.
 *
 * The copy names the date, the amount Stripe will charge and how to cancel,
 * in the same words as the line Checkout shows (lib/billing/renewal-terms.ts).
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

/** Stripe amounts are in the currency's smallest unit. */
export function formatRenewalAmount(amountMinor: number, currency: string): string {
  const code = currency.toUpperCase();
  const digits = new Intl.NumberFormat("en-US", { style: "currency", currency: code }).resolvedOptions()
    .maximumFractionDigits ?? 2;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: code }).format(
    amountMinor / 10 ** digits,
  );
}

export function buildYearlyRenewalEmail(args: {
  workspaceName: string;
  renewsOn: string;
  amount: string;
  settingsUrl: string | null;
}): { subject: string; html: string } {
  const name = escapeHtml(args.workspaceName);
  const renewsOn = escapeHtml(args.renewsOn);
  const amount = escapeHtml(args.amount);
  const button = args.settingsUrl
    ? `<div style="margin:32px 0"><a href="${escapeHtml(args.settingsUrl)}" style="display:inline-block;background:#e0e0e0;color:#000;padding:14px 28px;text-decoration:none;font-weight:bold;text-transform:uppercase;letter-spacing:2px;font-size:13px">Plan &amp; Billing</a></div>`
    : `<p style="line-height:1.6">Open Plan &amp; Billing in Production Engine to review or cancel it.</p>`;

  const html =
    `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#0a0a0a;color:#e0e0e0;margin:0;padding:32px">` +
    `<div style="max-width:560px;margin:0 auto;background:#0f0f0f;border:1px solid #303030;padding:32px">` +
    `<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#999;margin-bottom:16px">Production Engine</div>` +
    `<h1 style="font-size:24px;text-transform:uppercase;color:#fff;margin:0 0 24px">Your yearly plan renews on ${renewsOn}</h1>` +
    `<p style="line-height:1.6">The yearly plan for ${name} renews automatically on ${renewsOn} for another year. The card on file will be charged ${amount}, including any add-on seats and tax.</p>` +
    `<p style="line-height:1.6">Nothing needs doing to keep it. To change or cancel the plan, open Plan &amp; Billing in Production Engine before ${renewsOn}. If you cancel, the plan stays on to the end of the year already paid for.</p>` +
    button +
    `<p style="line-height:1.6">You will get one more reminder from our payment processor a week before the charge.</p>` +
    `<p style="font-size:13px;color:#999;line-height:1.6">Questions? Reply to this email.</p>` +
    `</div></body></html>`;

  return {
    subject: `${args.workspaceName}: your Production Engine yearly plan renews on ${args.renewsOn}`,
    html,
  };
}

export async function sendYearlyRenewalEmail(args: {
  workspaceName: string;
  renewsOn: string;
  amount: string;
  recipients: string[];
}): Promise<SendEmailResult | null> {
  if (args.recipients.length === 0) return null;
  const { subject, html } = buildYearlyRenewalEmail({
    workspaceName: args.workspaceName,
    renewsOn: args.renewsOn,
    amount: args.amount,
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
    { route: "app/api/cron/yearly-renewal.sendYearlyRenewalEmail", platform: true },
  );
}

/**
 * The first email an owner-provisioned beta producer gets: their workspace is
 * ready, and one link sets a password and signs them in.
 *
 * WHY THE PLATFORM MAILER SENDS IT. The link used to be minted by hand and
 * pasted into a personal Gmail message. On 2026-09-19 the raw MIME of a sent
 * message proved the Gmail connector rewrites every outgoing URL into an
 * unsigned google.com/url redirect, which lands the recipient on Google's
 * "Redirect Notice" page instead of the product. Every link to the first beta
 * producer went out that way, and that producer never signed in. Sent from
 * here, the href the producer clicks is the href this module wrote.
 *
 * WHY NOT /api/auth/forgot-password. It mints the same token but mails a cold
 * "reset your password" message to someone who has never logged in.
 *
 * EVERY REFUSAL FIRES BEFORE THE MINT. issuePasswordResetToken kills the
 * user's earlier unused links as it mints, so a run that was always going to
 * refuse must not get that far, or it burns a link that still worked.
 *
 * This lives under lib/platform/ because the membership read is cross-tenant
 * (there is no workspace scope yet for someone who has never signed in), and
 * that directory is where check:tenancy sanctions the unscoped client.
 */
import { issuePasswordResetToken } from "@/lib/password-recovery";
import { PLATFORM_REPLY_TO_EMAIL } from "@/lib/platform/mail";
import { prismaUnsafe } from "@/lib/prisma";
import { sendEmail, isEmailAccepted } from "@/lib/resend-client";
import { SITE_URL } from "@/lib/seo";

const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ?? "Production Engine <no-reply@production-engine.com>";

/** Stands in for the token in a dry run, so nothing real is ever printed. */
export const BETA_INVITE_PLACEHOLDER_TOKEN = "DRY-RUN-TOKEN";

/** Local copy, matching lib/password-recovery.ts and lib/billing/trial-expiry-notice.ts. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Always the production origin, never the request or an env value: this runs
 * from a laptop, and a localhost link mailed to a customer is a dead link.
 */
export function betaInviteUrl(rawToken: string): string {
  return `${SITE_URL}/set-password/${encodeURIComponent(rawToken)}`;
}

export function buildBetaInviteEmail(args: {
  name: string | null;
  workspaceName: string;
  rawToken: string;
  /** One paragraph in the sender's own words, shown above the button. */
  note?: string | null;
}): { subject: string; html: string; text: string; url: string } {
  const url = betaInviteUrl(args.rawToken);
  const workspace = args.workspaceName.trim();
  const note = args.note?.trim() || null;
  // Greet by first name: "Hi Dana," reads like a person wrote it, "Hi Dana Reyes," like a form.
  const firstName = args.name?.trim().split(/\s+/)[0];
  const greeting = firstName ? `Hi ${firstName},` : "Hi there,";
  const ready = `${workspace} is set up on Production Engine and ready for you.`;
  const how =
    "The button below sets your password and signs you in. It works once.";

  const html =
    `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#0a0a0a;color:#e0e0e0;margin:0;padding:32px">` +
    `<div style="max-width:560px;margin:0 auto;background:#0f0f0f;border:1px solid #303030;padding:32px">` +
    `<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#999;margin-bottom:16px">Production Engine</div>` +
    `<h1 style="font-size:24px;text-transform:uppercase;color:#fff;margin:0 0 24px">Your workspace is ready</h1>` +
    `<p style="line-height:1.6">${escapeHtml(greeting)}</p>` +
    `<p style="line-height:1.6">${escapeHtml(ready)}</p>` +
    (note
      ? `<p style="line-height:1.6">${escapeHtml(note).replace(/\r?\n/g, "<br>")}</p>`
      : "") +
    `<p style="line-height:1.6">${how}</p>` +
    `<div style="margin:32px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#e0e0e0;color:#000;padding:14px 28px;text-decoration:none;font-weight:bold;text-transform:uppercase;letter-spacing:2px;font-size:13px">Set password and sign in</a></div>` +
    `<p style="font-size:13px;color:#999;line-height:1.6">If the button does not open, copy this address into your browser:</p>` +
    `<p style="font-size:13px;color:#e0e0e0;line-height:1.6;word-break:break-all">${escapeHtml(url)}</p>` +
    `<p style="font-size:13px;color:#999;line-height:1.6">Questions? Reply to this email.</p>` +
    `</div></body></html>`;

  const text = [
    greeting,
    ready,
    ...(note ? [note] : []),
    "This link sets your password and signs you in. It works once.",
    url,
    "Questions? Reply to this email.",
  ].join("\n\n");

  return { subject: "Your Production Engine workspace is ready", html, text, url };
}

export type BetaInviteRefusal =
  | "unknown_email"
  | "no_active_workspace"
  | "mail_unavailable";

export type BetaInviteResult =
  | { ok: false; reason: BetaInviteRefusal; message: string }
  /** A token WAS minted, so the user's earlier links are dead, and no mail went out. */
  | { ok: false; reason: "send_failed"; message: string; expiresAt: Date }
  | {
      ok: true;
      dryRun: true;
      email: string;
      workspaceName: string;
      subject: string;
      html: string;
    }
  | {
      ok: true;
      dryRun: false;
      email: string;
      workspaceName: string;
      expiresAt: Date;
      messageId: string;
    };

export async function sendBetaInvite(
  args: {
    email: string;
    note?: string | null;
    dryRun?: boolean;
    replyTo?: string;
  },
  /** Tests pass a recording sender. Omitted, the real mailer sends. */
  deps: { send?: typeof sendEmail } = {},
): Promise<BetaInviteResult> {
  const email = args.email.trim().toLowerCase();

  // Prisma's insensitive `equals` is an ILIKE, where _ and % in an address are
  // wildcards. This link signs someone in, so confirm the exact address here
  // rather than trust the first row the pattern matched.
  const candidates = email
    ? await prismaUnsafe.authUser.findMany({
        where: { email: { equals: email, mode: "insensitive" } },
        select: { id: true, email: true, name: true },
      })
    : [];
  const user = candidates.find((row) => row.email.toLowerCase() === email);
  if (!user) {
    return {
      ok: false,
      reason: "unknown_email",
      message: `No user with the email ${email || "(empty)"}. Provision them first with scripts/provision-user.ts.`,
    };
  }

  const membership = await prismaUnsafe.membership.findFirst({
    where: { clerkUserId: user.id, status: "ACTIVE", tenant: { status: "ACTIVE" } },
    orderBy: { createdAt: "asc" },
    select: { tenant: { select: { name: true } } },
  });
  if (!membership) {
    return {
      ok: false,
      reason: "no_active_workspace",
      message: `${user.email} has no active membership in an ACTIVE workspace, so the link would sign them in to nothing. Provision with --billing-status ACTIVE first.`,
    };
  }
  const workspaceName = membership.tenant.name;

  if (args.dryRun) {
    const { subject, html } = buildBetaInviteEmail({
      name: user.name,
      workspaceName,
      rawToken: BETA_INVITE_PLACEHOLDER_TOKEN,
      note: args.note,
    });
    return { ok: true, dryRun: true, email: user.email, workspaceName, subject, html };
  }

  if (!deps.send && !process.env.RESEND_API_KEY) {
    return {
      ok: false,
      reason: "mail_unavailable",
      message: "RESEND_API_KEY is not set, so nothing can be sent. No link was minted.",
    };
  }

  const { rawToken, expiresAt } = await issuePasswordResetToken(user.id);
  const { subject, html, text } = buildBetaInviteEmail({
    name: user.name,
    workspaceName,
    rawToken,
    note: args.note,
  });
  const delivery = await (deps.send ?? sendEmail)(
    {
      from: PLATFORM_MAIL_FROM,
      to: user.email,
      replyTo: args.replyTo ?? PLATFORM_REPLY_TO_EMAIL,
      subject,
      html,
      text,
    },
    { route: "lib/platform/beta-invite.sendBetaInvite", ref: { kind: "betaInvite", id: user.id } },
  );
  if (!isEmailAccepted(delivery)) {
    return {
      ok: false,
      reason: "send_failed",
      message: `The email was not accepted (${delivery.error ?? delivery.deliveryState}). A new link was minted first, so any earlier link for ${user.email} no longer works. Run again to send a fresh one.`,
      expiresAt,
    };
  }
  return {
    ok: true,
    dryRun: false,
    email: user.email,
    workspaceName,
    expiresAt,
    messageId: delivery.id,
  };
}

/**
 * The email that carries a workspace invitation to the person being invited.
 *
 * WHY THIS EXISTS. Creating an invitation minted a link and put it on the
 * owner's screen to copy. Every other way into the product mails its own link:
 * signup confirmation, password reset, and the beta welcome. An owner who
 * closed that screen had no way to send the link again, and the teammate had
 * nothing in their inbox to look for.
 *
 * THE COPY LINK STAYS. The screen still shows it, because the mail can fail
 * and because an owner sitting next to a new hire should not have to wait on a
 * delivery. This is the second route, not a replacement, so a refusal here
 * must never undo an invitation that is already written.
 *
 * WHY SITE_URL AND NOT THE REQUEST ORIGIN. The route that calls this can be
 * reached from a preview deployment, and a preview host mailed to a teammate
 * is a link that dies with the deployment. The href in the mail is always the
 * production origin, the rule lib/platform/beta-invite.ts follows for the same
 * reason.
 */
import {
  MEMBERSHIP_ROLE_LABELS,
  sectionLabel,
  type AppSection,
  type MembershipRoleKey,
} from "@/lib/section-permissions";
import { PLATFORM_REPLY_TO_EMAIL } from "@/lib/platform/mail";
import {
  sendEmail,
  isEmailAccepted,
  type SendEmailResult,
} from "@/lib/resend-client";
import { SITE_URL } from "@/lib/seo";

const MAIL_FROM =
  process.env.PE_MAIL_FROM ?? "Production Engine <no-reply@production-engine.com>";

/** Local copy, matching lib/platform/beta-invite.ts and lib/password-recovery.ts. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function membershipInviteUrl(token: string): string {
  return `${SITE_URL}/join/${encodeURIComponent(token)}`;
}

/**
 * What the invited person will be able to open, in their words.
 *
 * An administrator holds every section by role and has nothing stored, so the
 * route hands an empty list for one. Printing "no access" there would be the
 * opposite of the truth, which is why the role writes this sentence and the
 * stored sections only narrow it.
 */
export function inviteAccessSentence(
  role: MembershipRoleKey,
  sections: readonly AppSection[],
): string {
  const roleLabel = MEMBERSHIP_ROLE_LABELS[role] ?? role;
  if (sections.length === 0) return `You are joining as ${roleLabel}.`;
  const labels = sections.map(sectionLabel);
  const list =
    labels.length === 1
      ? labels[0]
      : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
  return `You are joining as ${roleLabel}, with access to ${list}.`;
}

export function buildMembershipInviteEmail(args: {
  workspaceName: string;
  invitedByName: string | null;
  role: MembershipRoleKey;
  sections: readonly AppSection[];
  token: string;
}): { subject: string; html: string; text: string; url: string } {
  const url = membershipInviteUrl(args.token);
  const workspace = args.workspaceName.trim();
  const inviter = args.invitedByName?.trim() || null;
  const opening = inviter
    ? `${inviter} invited you to join ${workspace} on Production Engine.`
    : `You have been invited to join ${workspace} on Production Engine.`;
  const access = inviteAccessSentence(args.role, args.sections);
  const how =
    "The button below sets your password and opens the workspace. The link works once.";
  const unexpected =
    "If you were not expecting this, ignore this email: nothing is created until you accept.";

  const html =
    `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#0a0a0a;color:#e0e0e0;margin:0;padding:32px">` +
    `<div style="max-width:560px;margin:0 auto;background:#0f0f0f;border:1px solid #303030;padding:32px">` +
    `<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#999;margin-bottom:16px">Production Engine</div>` +
    `<h1 style="font-size:24px;text-transform:uppercase;color:#fff;margin:0 0 24px">Join ${escapeHtml(workspace)}</h1>` +
    `<p style="line-height:1.6">${escapeHtml(opening)}</p>` +
    `<p style="line-height:1.6">${escapeHtml(access)}</p>` +
    `<p style="line-height:1.6">${how}</p>` +
    `<div style="margin:32px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#e0e0e0;color:#000;padding:14px 28px;text-decoration:none;font-weight:bold;text-transform:uppercase;letter-spacing:2px;font-size:13px">Accept invitation</a></div>` +
    `<p style="font-size:13px;color:#999;line-height:1.6">If the button does not open, copy this address into your browser:</p>` +
    `<p style="font-size:13px;color:#e0e0e0;line-height:1.6;word-break:break-all">${escapeHtml(url)}</p>` +
    `<p style="font-size:13px;color:#999;line-height:1.6">${unexpected}</p>` +
    `<p style="font-size:13px;color:#999;line-height:1.6">Questions? Reply to this email.</p>` +
    `</div></body></html>`;

  const text = [
    opening,
    access,
    "This link sets your password and opens the workspace. It works once.",
    url,
    unexpected,
    "Questions? Reply to this email.",
  ].join("\n\n");

  return { subject: `Join ${workspace} on Production Engine`, html, text, url };
}

/**
 * Reports whether the provider ACCEPTED the message, never whether one was
 * attempted. The caller prints this to the owner, who decides from it whether
 * to send the copied link by hand, so a hopeful `true` is the one answer that
 * leaves a teammate waiting on mail that will never arrive.
 */
export async function sendMembershipInviteEmail(
  args: {
    to: string;
    workspaceName: string;
    invitedByName: string | null;
    role: MembershipRoleKey;
    sections: readonly AppSection[];
    token: string;
  },
  /** Tests pass a recording sender. Omitted, the real mailer sends. */
  deps: { send?: typeof sendEmail } = {},
): Promise<{ accepted: boolean; result: SendEmailResult }> {
  const send = deps.send ?? sendEmail;
  const { subject, html, text } = buildMembershipInviteEmail(args);
  const result = await send(
    {
      from: MAIL_FROM,
      to: args.to,
      subject,
      html,
      text,
      replyTo: PLATFORM_REPLY_TO_EMAIL,
    },
    { route: "POST /api/system/invites" },
  );
  return { accepted: isEmailAccepted(result), result };
}

/**
 * The W-9 request email. One builder for the first ask and every reminder, so
 * a crew member always gets the same button and the same link.
 */

// PE seam: W-9 mail identity is tenant/platform data, never a literal.
export const W9_FROM =
  process.env.PE_MAIL_FROM ??
  "Production Engine <no-reply@production-engine.com>";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildW9RequestEmail(args: {
  recipientName: string | null;
  companyName: string;
  url: string;
  reminder?: boolean;
}): { subject: string; text: string; html: string } {
  const name = args.recipientName?.trim() || "there";
  const subject = args.reminder
    ? `Reminder: W-9 request from ${args.companyName}`
    : `W-9 request from ${args.companyName}`;
  const lead = args.reminder
    ? "Just a reminder: we still need your completed W-9. It takes a minute from your phone."
    : "Please upload your completed W-9 at the link below.";
  return {
    subject,
    text: `Hi ${name},\n\n${lead}\n\n${args.url}\n\n${args.companyName}`,
    html: `
            <div style="font-family:Arial,sans-serif;line-height:1.5;color:#111">
              <p>Hi ${escapeHtml(name)},</p>
              <p>${escapeHtml(lead)}</p>
              <p><a href="${args.url}" style="display:inline-block;padding:10px 14px;background:#111;color:#fff;text-decoration:none">Upload W-9</a></p>
              <p style="font-size:13px;color:#666">${escapeHtml(args.companyName)}</p>
            </div>
          `,
  };
}

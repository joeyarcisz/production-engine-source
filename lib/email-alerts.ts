/**
 * Email tracking, delivered to an inbox.
 *
 * The ledger (lib/email-ledger.ts) knows whether each email was delivered,
 * opened, clicked or bounced, but nobody opens a dashboard to find out. So the
 * news comes to the people who sent the mail, by email:
 *
 *   - A bounce or spam complaint sends an alert right away, once per email.
 *   - Every morning a digest lists yesterday's mail and what happened to it,
 *     with anything that needs a person at the top.
 *
 * A workspace's mail goes to that workspace's owners. Platform mail (beta
 * invites, signup, password resets) goes to the platform reply-to address.
 * These emails are themselves sent through sendEmail under ALERT_ROUTE, and
 * everything under ALERT_ROUTE is left out of both, so an alert can never
 * alert about itself.
 */
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { sendEmail } from "@/lib/resend-client";
import { PLATFORM_REPLY_TO_EMAIL } from "@/lib/platform/mail";
import { describeEmailSend, type AppliedEmailEvent } from "@/lib/email-ledger";
import { logError } from "@/lib/logger";

export const ALERT_ROUTE = "email-alerts";

const FROM =
  process.env.PE_MAIL_FROM ?? "Production Engine <no-reply@production-engine.com>";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface Audience {
  to: string[];
  workspaceName: string | null;
  /** IANA zone the times in the email are written in. */
  timeZone: string;
}

/** Platform mail has no workspace, so its zone is a platform setting. */
function platformTimeZone(): string {
  return process.env.PE_PLATFORM_TIMEZONE?.trim() || "UTC";
}

/**
 * The platform owner's own addresses. Until EMAIL_REPORTS_ALL_WORKSPACES=1,
 * reports go only to workspaces one of these people owns: a customer should
 * not start receiving a new kind of email from PE unannounced.
 */
function platformOwnerEmails(): Set<string> {
  const extra = (process.env.PLATFORM_OWNER_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return new Set([PLATFORM_REPLY_TO_EMAIL.toLowerCase(), ...extra]);
}

/** Who hears about mail sent from this workspace (null = platform mail). */
export async function audienceFor(senderTenantId: string | null): Promise<Audience> {
  if (!senderTenantId) {
    return { to: [PLATFORM_REPLY_TO_EMAIL], workspaceName: null, timeZone: platformTimeZone() };
  }
  const tenant = await prisma.tenant.findUnique({
    where: { id: senderTenantId },
    select: { name: true },
  });
  if (!tenant) return { to: [], workspaceName: null, timeZone: platformTimeZone() };
  const [owners, config] = await withTenant({ tenantId: senderTenantId }, () =>
    Promise.all([
      prisma.membership.findMany({
        where: { role: "OWNER", status: "ACTIVE" },
        select: { email: true },
      }),
      prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } }),
    ]),
  );
  const timeZone = config?.ianaTimezone || platformTimeZone();
  const to = [...new Set(owners.map((o) => o.email.trim().toLowerCase()).filter(Boolean))];
  if (process.env.EMAIL_REPORTS_ALL_WORKSPACES !== "1") {
    const mine = platformOwnerEmails();
    if (!to.some((e) => mine.has(e))) return { to: [], workspaceName: tenant.name, timeZone };
  }
  return { to, workspaceName: tenant.name, timeZone };
}

function shell(label: string, heading: string, body: string): string {
  return (
    `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#0a0a0a;color:#e0e0e0;margin:0;padding:32px">` +
    `<div style="max-width:640px;margin:0 auto;background:#0f0f0f;border:1px solid #303030;padding:32px">` +
    `<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#999;margin-bottom:16px">${escapeHtml(label)}</div>` +
    `<h1 style="font-size:22px;text-transform:uppercase;color:#fff;margin:0 0 24px">${escapeHtml(heading)}</h1>` +
    body +
    `</div></body></html>`
  );
}

function when(date: Date, timeZone: string): string {
  return date.toLocaleString("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// ─── Instant alert ─────────────────────────────────────────────────────────

export function buildBounceAlert(args: {
  kind: "bounced" | "complained";
  toEmail: string;
  subject: string;
  reason: string | null;
  sentAt: Date;
  workspaceName: string | null;
  timeZone?: string;
}): { subject: string; html: string; text: string } {
  const tz = args.timeZone ?? "UTC";
  const what = args.kind === "bounced" ? "bounced" : "was marked as spam";
  const next =
    args.kind === "bounced"
      ? "The address is probably wrong or the mailbox is gone. Check it with them another way, fix it on their record, and send again."
      : "They reported it as spam. Do not email them again from the app until you have talked to them.";
  const label = args.workspaceName ? `Production Engine · ${args.workspaceName}` : "Production Engine";
  const subject = `Email ${what}: ${args.toEmail}`;
  const rows = [
    ["To", args.toEmail],
    ["Email", args.subject],
    ["Sent", when(args.sentAt, tz)],
    ...(args.reason ? [["Reason", args.reason]] : []),
  ];
  const table =
    `<table style="border-collapse:collapse;margin:0 0 24px;font-size:14px">` +
    rows
      .map(
        ([k, v]) =>
          `<tr><td style="padding:4px 16px 4px 0;color:#999;vertical-align:top">${escapeHtml(k)}</td><td style="padding:4px 0;color:#fff">${escapeHtml(v)}</td></tr>`,
      )
      .join("") +
    `</table>`;
  const html = shell(label, `Email ${what}`, table + `<p style="line-height:1.6">${escapeHtml(next)}</p>`);
  const text = [`Email ${what}.`, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", next].join("\n");
  return { subject, html, text };
}

/** Called by the events webhook. Sends once, on the move into bounced/complained. */
export async function maybeSendBounceAlert(event: AppliedEmailEvent): Promise<void> {
  const kind = event.status === "bounced" || event.status === "complained" ? event.status : null;
  if (!kind || event.previousStatus === event.status) return;
  if (event.route.startsWith(ALERT_ROUTE)) return;
  try {
    const audience = await audienceFor(event.tenantId);
    if (audience.to.length === 0) return;
    const built = buildBounceAlert({
      kind,
      toEmail: event.toEmail,
      subject: event.subject,
      reason: event.failReason,
      sentAt: event.sentAt,
      workspaceName: audience.workspaceName,
      timeZone: audience.timeZone,
    });
    await sendEmail({ from: FROM, to: audience.to, ...built }, { route: `${ALERT_ROUTE}/bounce` });
  } catch (error) {
    logError({ route: `${ALERT_ROUTE}/bounce` }, error);
  }
}

// ─── Morning digest ────────────────────────────────────────────────────────

export interface DigestRow {
  toEmail: string;
  subject: string;
  sentAt: Date;
  status: string;
  openedAt: Date | null;
  openCount: number;
  clickedAt: Date | null;
  clickCount: number;
  failReason: string | null;
}

function needsAttention(row: DigestRow): boolean {
  return row.status === "bounced" || row.status === "complained";
}

export function buildDigest(args: {
  rows: DigestRow[];
  workspaceName: string | null;
  day: string;
  timeZone?: string;
}): { subject: string; html: string; text: string } {
  const tz = args.timeZone ?? "UTC";
  const rows = [...args.rows].sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime());
  const bad = rows.filter(needsAttention);
  const delivered = rows.filter((r) => ["delivered"].includes(r.status) || r.openedAt).length;
  const opened = rows.filter((r) => r.openedAt).length;
  const clicked = rows.filter((r) => r.clickedAt).length;
  const counts = `${rows.length} sent · ${delivered} delivered · ${opened} opened · ${clicked} clicked · ${bad.length} bounced or spam`;
  const label = args.workspaceName ? `Production Engine · ${args.workspaceName}` : "Production Engine";
  const subject = bad.length
    ? `Email report ${args.day}: ${bad.length} need${bad.length === 1 ? "s" : ""} attention`
    : `Email report ${args.day}: ${rows.length} sent, ${opened} opened`;

  const status = (r: DigestRow) => {
    const base = describeEmailSend(r);
    const extra = [r.openCount > 1 ? `${r.openCount} opens` : "", r.clickCount > 1 ? `${r.clickCount} clicks` : ""]
      .filter(Boolean)
      .join(", ");
    return extra ? `${base} (${extra})` : base;
  };
  const line = (r: DigestRow) =>
    `<tr>` +
    `<td style="padding:8px 12px 8px 0;border-top:1px solid #262626;color:#999;white-space:nowrap;vertical-align:top">${escapeHtml(when(r.sentAt, tz))}</td>` +
    `<td style="padding:8px 12px 8px 0;border-top:1px solid #262626;vertical-align:top"><div style="color:#fff">${escapeHtml(r.toEmail)}</div><div style="color:#999;font-size:12px">${escapeHtml(r.subject)}</div></td>` +
    `<td style="padding:8px 0;border-top:1px solid #262626;vertical-align:top;color:${needsAttention(r) ? "#fff;font-weight:bold" : "#e0e0e0"}">${escapeHtml(status(r))}</td>` +
    `</tr>`;
  const table = (list: DigestRow[]) =>
    `<table style="border-collapse:collapse;width:100%;font-size:13px;margin:0 0 24px">${list.map(line).join("")}</table>`;

  let body = `<p style="line-height:1.6;color:#999;margin:0 0 24px">${escapeHtml(counts)}</p>`;
  if (bad.length) {
    body +=
      `<h2 style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#fff;margin:0 0 8px">Needs attention</h2>` +
      table(bad);
  }
  const rest = rows.filter((r) => !needsAttention(r));
  if (rest.length) {
    body +=
      `<h2 style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#fff;margin:0 0 8px">Everything else</h2>` +
      table(rest);
  }
  const html = shell(label, `Email report, ${args.day}`, body);
  const text = [
    `Email report, ${args.day}`,
    counts,
    "",
    ...(bad.length ? ["NEEDS ATTENTION", ...bad.map((r) => `${when(r.sentAt, tz)}  ${r.toEmail}  ${r.subject}  ${status(r)}`), ""] : []),
    ...rest.map((r) => `${when(r.sentAt, tz)}  ${r.toEmail}  ${r.subject}  ${status(r)}`),
  ].join("\n");
  return { subject, html, text };
}

/**
 * One digest per sending workspace, covering mail sent or updated in the last
 * 24 hours. A workspace that sent nothing gets nothing.
 */
const DIGEST_PAGE = 1000;

export async function runEmailDigest(now: Date): Promise<{ digests: number; rows: number }> {
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  // Read every row in pages: the counts in each report are totals, so a cap
  // across all workspaces would quietly undercount a busy day.
  const where = {
    NOT: { route: { startsWith: ALERT_ROUTE } },
    OR: [{ sentAt: { gte: since } }, { lastEventAt: { gte: since } }],
  };
  const rows: Awaited<ReturnType<typeof prisma.emailSend.findMany>> = [];
  for (let cursor: string | undefined; ; ) {
    const page = await prisma.emailSend.findMany({
      where,
      orderBy: [{ sentAt: "desc" }, { id: "desc" }],
      take: DIGEST_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    rows.push(...page);
    if (page.length < DIGEST_PAGE) break;
    cursor = page[page.length - 1]!.id;
  }
  const groups = new Map<string | null, typeof rows>();
  for (const row of rows) {
    const key = row.senderTenantId ?? null;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  let digests = 0;
  for (const [tenantId, list] of groups) {
    try {
      const audience = await audienceFor(tenantId);
      if (audience.to.length === 0) continue;
      const day = since.toLocaleDateString("en-US", {
        timeZone: audience.timeZone,
        weekday: "short",
        month: "short",
        day: "numeric",
      });
      const built = buildDigest({
        rows: list,
        workspaceName: audience.workspaceName,
        day,
        timeZone: audience.timeZone,
      });
      const sent = await sendEmail({ from: FROM, to: audience.to, ...built }, { route: `${ALERT_ROUTE}/digest` });
      if (sent.id) digests += 1;
    } catch (error) {
      logError({ route: `${ALERT_ROUTE}/digest`, tenantId }, error);
    }
  }
  return { digests, rows: rows.length };
}

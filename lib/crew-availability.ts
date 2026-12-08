/**
 * Crew availability request: the first touch of a crew member on a project.
 *
 * Everything in here is pure. The routes own the database and Resend; this
 * module owns the rules and the rendered strings, so they can be tested under
 * the node-environment test runner without a browser or a database.
 *
 * The flow this serves, end to end:
 *   1. Producer taps "Ask avail" on a Crew & Pay roster line.
 *   2. Crew member gets an email (and/or a text the producer sends from their
 *      own phone via an `sms:` deep link) with the dates, role, and rate.
 *   3. They open /avail/[token] and answer. `available` flips the roster line
 *      to `held` and offers them a tentative calendar hold (.ics).
 *   4. Producer sends the crew deal memo. Signing it flips the line to
 *      `booked`, which happens on the document completion path, not here.
 */
import type { CrewBookingStatus } from "@/lib/production-types";
import type { WorkspaceBrand } from "@/lib/tenant-branding";
import { renderEmailBrandHeader } from "@/lib/email-brand-header";

export const CREW_AVAILABILITY_RESPONSES = [
  "available",
  "unavailable",
  "tentative",
] as const;

export type CrewAvailabilityAnswer =
  (typeof CREW_AVAILABILITY_RESPONSES)[number];

export function isCrewAvailabilityAnswer(
  value: unknown,
): value is CrewAvailabilityAnswer {
  return (
    typeof value === "string" &&
    (CREW_AVAILABILITY_RESPONSES as readonly string[]).includes(value)
  );
}

/**
 * Shoot dates are stored at midnight UTC, so they are read back in UTC. Doing
 * this in the producer's local zone would name the previous day.
 */
const DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  month: "short",
  day: "numeric",
});

const DATE_WITH_YEAR_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});

/**
 * "Tue, Sep 9 to Thu, Sep 11, 2026", or a single day, or "Dates TBD".
 * The year rides on the last date only, so the common one-day case reads short.
 */
export function formatWorkDates(
  start: Date | string | null | undefined,
  end: Date | string | null | undefined,
): string {
  const from = toDate(start);
  const to = toDate(end);
  if (!from && !to) return "Dates TBD";
  if (from && to && from.getTime() !== to.getTime()) {
    return `${DATE_FORMATTER.format(from)} to ${DATE_WITH_YEAR_FORMATTER.format(to)}`;
  }
  return DATE_WITH_YEAR_FORMATTER.format((from ?? to) as Date);
}

/**
 * Whole dollars render bare ($650); anything fractional always gets two
 * decimals ($1,200.50, never $1,200.5). Matches the Crew & Pay table so the
 * rate the crew member reads is character-for-character the rate the producer
 * typed. Callers pass dollars (the wire alias), never cents.
 */
export function formatRate(value: number | null | undefined): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  const fractional = !Number.isInteger(value);
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: fractional ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * What an answer does to the roster line's booking status.
 *
 * Only `available` writes, and only from a line that has not been advanced
 * past the ask: a crew member who is already `booked` or `paid` answering a
 * stale link must not be walked backwards to `held`, and `cancelled` is a
 * producer decision that an inbound answer does not get to reverse.
 *
 * `unavailable` and `tentative` deliberately write nothing. The response is
 * surfaced on the roster and the producer decides whether to replace them;
 * auto-cancelling would throw away a line they may want to re-ask.
 *
 * Returns null when the status should be left exactly as it is.
 */
export function nextBookingStatusForResponse(
  current: CrewBookingStatus | null,
  answer: CrewAvailabilityAnswer,
): CrewBookingStatus | null {
  if (answer !== "available") return null;
  if (current === null || current === "suggested") return "held";
  return null;
}

export interface AvailabilityMessageInput {
  /** Crew member's name, used for the greeting. */
  name: string;
  role: string;
  projectTitle: string;
  clientName?: string | null;
  locationName?: string | null;
  startDate?: Date | string | null;
  endDate?: Date | string | null;
  dayRate?: number | null;
  kitFee?: number | null;
  /** Optional producer note. */
  message?: string | null;
  /** Absolute URL of the public /avail/[token] page. */
  url: string;
  /** Workspace identity printed in the footer. TenantConfig.companyName. */
  workspaceName: string;
  /**
   * Sanitized workspace brand (logo/accent) for the header at the top of the
   * email. Optional so callers that have not yet resolved it degrade to no
   * header rather than throwing.
   */
  brand?: Pick<WorkspaceBrand, "companyName" | "logoUrl" | "accentColor">;
}

/** Greeting name. Falls back to "there" so an empty name never renders "Hi ,". */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "there";
}

/**
 * The one-line facts the crew member needs to answer yes or no, in the order
 * they need them: what the job is, when it is, where it is, what it pays.
 */
function detailLines(input: AvailabilityMessageInput): [string, string][] {
  const lines: [string, string][] = [
    ["Role", input.role],
    ["Dates", formatWorkDates(input.startDate, input.endDate)],
  ];
  if (input.locationName) lines.push(["Location", input.locationName]);
  const rate = formatRate(input.dayRate);
  if (rate) lines.push(["Day rate", `${rate}/day`]);
  const kit = formatRate(input.kitFee);
  if (kit) lines.push(["Kit fee", `${kit}/day`]);
  return lines;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildAvailabilityEmail(input: AvailabilityMessageInput): {
  subject: string;
  html: string;
  text: string;
} {
  const dates = formatWorkDates(input.startDate, input.endDate);
  const subject = `Availability check: ${input.projectTitle} (${dates})`;
  const details = detailLines(input);
  const workspaceName = input.workspaceName.trim() || "Production Engine";

  const rows = details
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 16px 6px 0;color:#949494;font-size:13px;white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:6px 0;color:#111111;font-size:15px;font-weight:600;">${escapeHtml(value)}</td></tr>`,
    )
    .join("");

  const note = input.message
    ? `<p style="margin:0 0 20px;color:#333333;font-size:15px;line-height:1.6;white-space:pre-wrap;">${escapeHtml(input.message)}</p>`
    : "";

  const client = input.clientName
    ? `<p style="margin:0 0 20px;color:#666666;font-size:14px;">Client: ${escapeHtml(input.clientName)}</p>`
    : "";

  const brandHeader = input.brand ? renderEmailBrandHeader(input.brand) : "";

  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f5f5f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e2e2;border-radius:6px;padding:32px;">
    ${brandHeader}
    <p style="margin:0 0 4px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#949494;">Availability check</p>
    <h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#111111;">${escapeHtml(input.projectTitle)}</h1>
    <p style="margin:0 0 20px;color:#333333;font-size:15px;line-height:1.6;">Hi ${escapeHtml(firstName(input.name))}, checking if you are free for this one.</p>
    ${note}
    <table style="border-collapse:collapse;margin:0 0 24px;">${rows}</table>
    ${client}
    <a href="${escapeHtml(input.url)}" style="display:inline-block;background:#0A0A0A;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:4px;font-size:14px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Answer in one tap</a>
    <p style="margin:24px 0 0;color:#949494;font-size:13px;line-height:1.6;">Saying yes puts a tentative hold on your calendar. It is not a booking: we follow up with a deal memo to confirm.</p>
    <p style="margin:16px 0 0;color:#949494;font-size:12px;word-break:break-all;">${escapeHtml(input.url)}</p>
    <p style="margin:24px 0 0;color:#949494;font-size:13px;">${escapeHtml(workspaceName)}</p>
  </div>
</body></html>`;

  const text = [
    `Hi ${firstName(input.name)}, checking if you are free for this one.`,
    "",
    input.message ? `${input.message}\n` : "",
    `Production: ${input.projectTitle}`,
    ...details.map(([label, value]) => `${label}: ${value}`),
    input.clientName ? `Client: ${input.clientName}` : "",
    "",
    `Answer here: ${input.url}`,
    "",
    "Saying yes puts a tentative hold on your calendar. It is not a booking: we follow up with a deal memo to confirm.",
    "",
    workspaceName,
  ]
    .filter((line) => line !== "")
    .join("\n");

  return { subject, html, text };
}

/**
 * Body for the producer's own text message. Short on purpose: it is read on a
 * lock screen, and the link carries the rest.
 */
export function buildAvailabilitySmsBody(
  input: Pick<
    AvailabilityMessageInput,
    "name" | "role" | "projectTitle" | "startDate" | "endDate" | "dayRate" | "url"
  >,
): string {
  const rate = formatRate(input.dayRate);
  return [
    `Hi ${firstName(input.name)}, are you free for ${input.projectTitle}?`,
    `${input.role}, ${formatWorkDates(input.startDate, input.endDate)}${rate ? `, ${rate}/day` : ""}.`,
    `Answer here: ${input.url}`,
  ].join(" ");
}

/**
 * Build an `sms:` deep link that opens the producer's OWN Messages app,
 * pre-filled. Same reasoning as the call sheet chase: no SMS provider, no
 * carrier registration, and the text arrives from a number the crew member
 * already recognizes. The link still drives all view and answer tracking.
 */
export function buildAvailabilitySmsHref(
  phone: string | null | undefined,
  body: string,
): string {
  const number = (phone ?? "").replace(/[^\d+]/g, "");
  return `sms:${number}?&body=${encodeURIComponent(body)}`;
}

export interface HoldIcsInput {
  /** Stable identifier for the event, so a re-download updates rather than duplicates. */
  uid: string;
  projectTitle: string;
  role: string;
  locationName?: string | null;
  startDate?: Date | string | null;
  endDate?: Date | string | null;
  url: string;
  /** Injectable for tests; defaults to now. */
  stamp?: Date;
}

/** RFC 5545 escaping for TEXT values. Order matters: backslash first. */
function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function icsDate(date: Date): string {
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}

function icsStamp(date: Date): string {
  return `${date.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
}

/**
 * An all-day VEVENT with STATUS:TENTATIVE, which is what a hold IS: it lands on
 * the crew member's calendar and reads as not-yet-confirmed. DTEND is exclusive
 * for all-day events, so a single-day hold ends the following day.
 *
 * Returns null when there are no dates to hold; the caller renders no download.
 */
export function buildHoldIcs(input: HoldIcsInput): string | null {
  const start = toDate(input.startDate) ?? toDate(input.endDate);
  if (!start) return null;
  const lastDay = toDate(input.endDate) ?? start;
  const exclusiveEnd = new Date(lastDay.getTime() + 24 * 60 * 60 * 1000);

  const description = [
    `${input.role} on ${input.projectTitle}.`,
    "Tentative hold, not a booking. A deal memo confirms it.",
    input.url,
  ].join("\n");

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Production Engine//Crew Hold//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(input.uid)}`,
    `DTSTAMP:${icsStamp(input.stamp ?? new Date())}`,
    `DTSTART;VALUE=DATE:${icsDate(start)}`,
    `DTEND;VALUE=DATE:${icsDate(exclusiveEnd)}`,
    `SUMMARY:${escapeIcsText(`HOLD: ${input.projectTitle} (${input.role})`)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    ...(input.locationName
      ? [`LOCATION:${escapeIcsText(input.locationName)}`]
      : []),
    `URL:${escapeIcsText(input.url)}`,
    "STATUS:TENTATIVE",
    "TRANSP:TRANSPARENT",
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  // RFC 5545 requires CRLF line endings.
  return `${lines.join("\r\n")}\r\n`;
}

function toDate(input: Date | string | null | undefined): Date | null {
  if (!input) return null;
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.valueOf()) ? null : date;
}

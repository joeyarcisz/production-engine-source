/**
 * The private calendar feed a member subscribes to from Apple Calendar,
 * Google Calendar or Outlook.
 *
 * WHAT GOES OUT
 * Every shoot day the member can see, as an all-day event, plus the events
 * added on the Calendar page. A hold is a promise about a whole day, so shoot
 * days go out all-day with call and wrap in the notes, the way the crew hold
 * (lib/crew-availability.ts buildHoldIcs) already does. The tier leads the
 * title ("1st Hold · Northstar") because on a phone the title is all anyone
 * reads. Confirmed days drop the prefix. Released days are left out, so a
 * hold that was let go disappears from the phone instead of lingering.
 *
 * WHAT STAYS OUT
 * The outside calendars the workspace subscribes to (CalendarFeedEvent):
 * they came FROM a calendar app and would echo straight back into it. Days on
 * deleted projects. For a field producer, anything outside their assigned
 * projects, which the tenant-scope extension enforces from the same
 * accessibleProjectIds the app itself runs with.
 *
 * One-way on purpose. Changes are made in Production Engine and the calendar
 * app picks them up on its next poll.
 */
import type { ScheduleDayHoldStatus } from "@prisma/client";
import { prisma } from "./prisma";
import { canAccessSection } from "./section-permissions";
import { requireTenant, withTenant } from "./tenant-context";

/** How far back the feed reaches. Older days are history, not schedule. */
export const FEED_LOOKBACK_DAYS = 60;

/** Hard ceiling per section so one feed can never become a bulk export. */
const FEED_ROW_LIMIT = 2000;

const DAY_MS = 24 * 60 * 60 * 1000;

const HOLD_TITLE_PREFIX: Record<ScheduleDayHoldStatus, string | null> = {
  pencil: "Pencil",
  first_hold: "1st Hold",
  second_hold: "2nd Hold",
  confirmed: null,
  released: null,
};

/** "1st Hold · Northstar". A confirmed day is just the project. */
export function shootDayTitle(
  holdStatus: ScheduleDayHoldStatus,
  projectName: string,
): string {
  const prefix = HOLD_TITLE_PREFIX[holdStatus];
  return prefix ? `${prefix} · ${projectName}` : projectName;
}

export interface FeedShootDay {
  id: string;
  projectId: string;
  projectName: string;
  date: Date;
  holdStatus: ScheduleDayHoldStatus;
  label: string | null;
  startTime: string;
  wrapTime: string | null;
  locationName: string | null;
  locationAddress: string | null;
  notes: string | null;
  updatedAt: Date;
}

export interface FeedNativeEvent {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  startAt: Date;
  endAt: Date | null;
  allDay: boolean;
  projectId: string | null;
  updatedAt: Date;
}

export interface SubscriptionFeedInput {
  calendarName: string;
  now: Date;
  shootDays: FeedShootDay[];
  events: FeedNativeEvent[];
  /** Absolute link back to a project in the app, for the event notes. */
  projectUrl: (projectId: string) => string;
}

function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** A calendar DATE from the UTC day, the same day the Calendar grid draws. */
function icsDate(date: Date): string {
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}

function icsDateTime(date: Date): string {
  return `${date.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
}

function utcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/**
 * RFC 5545 caps a content line at 75 octets and continues it on the next line
 * after one space. Split on characters, never inside a multi-byte one.
 */
function foldLine(line: string): string {
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, "utf8");
    if (bytes + size > 75) {
      parts.push(current);
      current = " ";
      bytes = 1;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n");
}

function shootDayLines(day: FeedShootDay, stamp: string, projectUrl: string): string[] {
  const start = utcDay(day.date);
  const place = [day.locationName, day.locationAddress].filter(Boolean).join(", ");
  const notes = [
    ...(day.label ? [day.label] : []),
    day.wrapTime ? `Call ${day.startTime}, wrap ${day.wrapTime}` : `Call ${day.startTime}`,
    ...(day.notes ? ["", day.notes] : []),
    "",
    projectUrl,
  ].join("\n");
  const confirmed = day.holdStatus === "confirmed";
  return [
    "BEGIN:VEVENT",
    `UID:pe-shoot-${day.id}@production-engine.com`,
    `DTSTAMP:${stamp}`,
    `LAST-MODIFIED:${icsDateTime(day.updatedAt)}`,
    `DTSTART;VALUE=DATE:${icsDate(start)}`,
    `DTEND;VALUE=DATE:${icsDate(new Date(start.getTime() + DAY_MS))}`,
    `SUMMARY:${escapeText(shootDayTitle(day.holdStatus, day.projectName))}`,
    `DESCRIPTION:${escapeText(notes)}`,
    ...(place ? [`LOCATION:${escapeText(place)}`] : []),
    `URL:${escapeText(projectUrl)}`,
    // A hold is not a booking: tentative and free until it is confirmed.
    `STATUS:${confirmed ? "CONFIRMED" : "TENTATIVE"}`,
    `TRANSP:${confirmed ? "OPAQUE" : "TRANSPARENT"}`,
    "END:VEVENT",
  ];
}

function nativeEventLines(event: FeedNativeEvent, stamp: string, projectUrl: string | null): string[] {
  let timing: string[];
  if (event.allDay) {
    const start = utcDay(event.startAt);
    const last = event.endAt && utcDay(event.endAt) > start ? utcDay(event.endAt) : start;
    timing = [
      `DTSTART;VALUE=DATE:${icsDate(start)}`,
      `DTEND;VALUE=DATE:${icsDate(new Date(last.getTime() + DAY_MS))}`,
    ];
  } else {
    // An event saved without an end reads as one hour, not as zero minutes.
    const end = event.endAt && event.endAt > event.startAt
      ? event.endAt
      : new Date(event.startAt.getTime() + 60 * 60 * 1000);
    timing = [`DTSTART:${icsDateTime(event.startAt)}`, `DTEND:${icsDateTime(end)}`];
  }
  const notes = [event.description, projectUrl].filter(Boolean).join("\n\n");
  return [
    "BEGIN:VEVENT",
    `UID:pe-event-${event.id}@production-engine.com`,
    `DTSTAMP:${stamp}`,
    `LAST-MODIFIED:${icsDateTime(event.updatedAt)}`,
    ...timing,
    `SUMMARY:${escapeText(event.title)}`,
    ...(notes ? [`DESCRIPTION:${escapeText(notes)}`] : []),
    ...(event.location ? [`LOCATION:${escapeText(event.location)}`] : []),
    ...(projectUrl ? [`URL:${escapeText(projectUrl)}`] : []),
    "END:VEVENT",
  ];
}

/** The whole VCALENDAR. Pure: every input is passed in. */
export function buildSubscriptionIcs(input: SubscriptionFeedInput): string {
  const stamp = icsDateTime(input.now);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Production Engine//Calendar Feed//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(input.calendarName)}`,
    "X-WR-CALDESC:Shoot days and holds from Production Engine",
    // Polling hints. Apple and Outlook honor them; Google keeps its own pace.
    "REFRESH-INTERVAL;VALUE=DURATION:PT15M",
    "X-PUBLISHED-TTL:PT15M",
  ];
  for (const day of input.shootDays) {
    if (day.holdStatus === "released") continue;
    lines.push(...shootDayLines(day, stamp, input.projectUrl(day.projectId)));
  }
  for (const event of input.events) {
    const url = event.projectId ? input.projectUrl(event.projectId) : null;
    lines.push(...nativeEventLines(event, stamp, url));
  }
  lines.push("END:VCALENDAR");
  // RFC 5545 requires CRLF line endings.
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

export interface SubscriptionFeedData {
  calendarName: string;
  shootDays: FeedShootDay[];
  events: FeedNativeEvent[];
}

/**
 * Read what this member may see, or null when they may no longer see it.
 *
 * Runs inside the subscription's tenant scope (the caller resolved it from the
 * token). The membership is re-read on every poll, so a member who is removed
 * or loses the Production section stops receiving the schedule on their
 * phone on the next refresh, without anybody having to reset their link.
 */
export async function loadSubscriptionFeed(
  userId: string,
  now: Date,
): Promise<SubscriptionFeedData | null> {
  const membership = await prisma.membership.findFirst({
    where: { clerkUserId: userId, status: "ACTIVE" },
    select: { role: true, permissions: true },
  });
  if (!membership) return null;
  if (!canAccessSection(membership.role, membership.permissions, "production")) {
    return null;
  }
  const accessibleProjectIds =
    membership.role === "FIELD_PRODUCER"
      ? (
          await prisma.projectMember.findMany({
            where: { userId },
            select: { projectId: true },
          })
        ).map((row) => row.projectId)
      : null;

  const { tenantId } = requireTenant();
  const since = new Date(utcDay(now).getTime() - FEED_LOOKBACK_DAYS * DAY_MS);

  return withTenant({ tenantId, userId, role: membership.role, accessibleProjectIds }, async () => {
    const [tenant, days, events] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
      prisma.scheduleDay.findMany({
        where: {
          date: { gte: since },
          holdStatus: { not: "released" },
          project: { deletedAt: null },
        },
        select: {
          id: true,
          projectId: true,
          date: true,
          holdStatus: true,
          label: true,
          startTime: true,
          wrapTime: true,
          locationName: true,
          locationAddress: true,
          notes: true,
          updatedAt: true,
          project: { select: { name: true } },
        },
        orderBy: { date: "asc" },
        take: FEED_ROW_LIMIT,
      }),
      prisma.calendarEvent.findMany({
        where: {
          AND: [
            { OR: [{ endAt: { gte: since } }, { endAt: null, startAt: { gte: since } }] },
            { OR: [{ projectId: null }, { project: { is: { deletedAt: null } } }] },
          ],
        },
        select: {
          id: true,
          title: true,
          description: true,
          location: true,
          startAt: true,
          endAt: true,
          allDay: true,
          projectId: true,
          updatedAt: true,
        },
        orderBy: { startAt: "asc" },
        take: FEED_ROW_LIMIT,
      }),
    ]);

    return {
      calendarName: `${tenant?.name ?? "Production Engine"} · Production Engine`,
      shootDays: days.map(({ project, ...day }) => ({ ...day, projectName: project.name })),
      events,
    };
  });
}

export interface SubscriptionLinks {
  /** The feed itself. Outlook and anything else takes this form. */
  feedUrl: string;
  /** Opens Apple Calendar's subscribe sheet on a Mac, iPhone or iPad. */
  webcalUrl: string;
  /** Opens Google Calendar's "add by URL" with the feed filled in. */
  googleUrl: string;
}

/** The public path the feed is served under; the token follows it. */
export const FEED_PATH = "/api/calendar/feed";

/** The three ways into the same feed, from its absolute https URL. */
export function subscriptionLinks(feedUrl: string): SubscriptionLinks {
  const webcalUrl = feedUrl.replace(/^https?:/, "webcal:");
  return {
    feedUrl,
    webcalUrl,
    googleUrl: `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcalUrl)}`,
  };
}

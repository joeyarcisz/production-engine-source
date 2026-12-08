/**
 * Cal.com forwards booking details as query parameters when an event type
 * uses "Redirect on booking". Nothing here is trusted.
 *
 * /demo/booked is a public URL. Anyone can hand-write its query string, so
 * every value is treated as attacker-controlled text: parsed against a strict
 * shape, bounded in length, and dropped when it does not match. Nothing read
 * here ever drives navigation, a database read, or markup. The page renders
 * the same confirmation with or without these values, so a rejected parameter
 * costs the reader one line of detail, not a broken page.
 *
 * The parameter names Cal.com sends are not a contract we control, so several
 * spellings are accepted for the same fact and every one of them is optional.
 */

/** Cal sends ISO-8601. An explicit offset (Z or +HH:MM) is required: without
 * one, the instant is ambiguous and rendering it would risk showing a time
 * that is off by hours, which is worse than showing no time at all. */
const ISO_INSTANT =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d{1,6})?(Z|[+-]\d{2}:?\d{2})$/;

/** IANA zone names ("America/New_York", "UTC", "Etc/GMT+5"). The character
 * class is deliberately narrow so nothing exotic reaches Intl. */
const TIME_ZONE_SHAPE = /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/;

/** Cal booking uids are short url-safe tokens. */
const REFERENCE_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;

const START_KEYS = ["startTime", "start_time", "startsAt", "start"];
const TIME_ZONE_KEYS = [
  "attendeeTimezone",
  "attendeeTimeZone",
  "timeZone",
  "timezone",
  "tz",
];
const REFERENCE_KEYS = ["bookingUid", "uid", "bookingId"];

/** Next hands page components this shape; a repeated parameter arrives as an
 * array and an absent one as undefined. */
export type RawSearchParams = Record<string, string | string[] | undefined>;

export interface BookedMeeting {
  /** The instant Cal reported, already validated. */
  startsAt: Date;
  /** IANA zone the time should be shown in. "UTC" when Cal sent no zone,
   * never a guess at the reader's own zone. */
  timeZone: string;
  /** True when timeZone came from the URL rather than the UTC fallback. */
  timeZoneFromCal: boolean;
  /** Cal's booking uid, when it sent a well-formed one. */
  reference: string | null;
}

function firstValue(params: RawSearchParams, keys: string[]): string | null {
  for (const key of keys) {
    const raw = params[key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    // 200 is far longer than any value below needs and short enough that a
    // padded string never reaches a regex engine or Intl.
    if (trimmed.length === 0 || trimmed.length > 200) continue;
    return trimmed;
  }
  return null;
}

function parseInstant(value: string | null): Date | null {
  if (!value || !ISO_INSTANT.test(value)) return null;
  const parsed = new Date(value);
  const time = parsed.getTime();
  if (!Number.isFinite(time)) return null;
  // A booking is a near-future calendar event. Anything outside this window
  // is either a typo or someone playing with the URL.
  const year = parsed.getUTCFullYear();
  if (year < 2020 || year > 2100) return null;
  return parsed;
}

function parseTimeZone(value: string | null): string | null {
  if (!value || !TIME_ZONE_SHAPE.test(value)) return null;
  try {
    // The only authority on whether a zone exists is the runtime's own zone
    // database. An unknown zone throws RangeError here.
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return null;
  }
}

function parseReference(value: string | null): string | null {
  if (!value || !REFERENCE_SHAPE.test(value)) return null;
  return value;
}

/**
 * Returns the meeting Cal described, or null when it described nothing usable.
 * Null is the normal case: it is what a direct visit to /demo/booked produces,
 * and the page is written to read well in exactly that state.
 */
export function parseBookedMeeting(
  params: RawSearchParams,
): BookedMeeting | null {
  const startsAt = parseInstant(firstValue(params, START_KEYS));
  if (!startsAt) return null;
  const timeZone = parseTimeZone(firstValue(params, TIME_ZONE_KEYS));
  return {
    startsAt,
    timeZone: timeZone ?? "UTC",
    timeZoneFromCal: timeZone !== null,
    reference: parseReference(firstValue(params, REFERENCE_KEYS)),
  };
}

/**
 * "Tuesday, August 11, 2026 at 2:00 PM CDT". The zone name is always printed,
 * because a bare wall-clock time on a booking confirmation is the detail a
 * reader is most likely to get wrong.
 */
export function formatMeetingTime(meeting: BookedMeeting): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
    timeZone: meeting.timeZone,
  }).format(meeting.startsAt);
}

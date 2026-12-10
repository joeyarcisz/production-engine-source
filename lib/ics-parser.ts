import { safePublicFetch, UnsafeUrlError } from "@/lib/safe-public-fetch";

// Minimal RFC 5545 (iCalendar) parser. Extracts VEVENT blocks with the
// fields the Calendar UI needs: UID, SUMMARY, DESCRIPTION, LOCATION,
// DTSTART, DTEND. Handles line folding, escaped characters, all-day
// events (VALUE=DATE), and floating-time vs UTC vs TZID dates.
//
// Intentionally NOT a full RFC 5545 implementation: no RRULE expansion,
// no VTIMEZONE math, no alarms. Recurring events appear once at their
// first occurrence; that's a known limit we accept for v1.

export interface ParsedIcsEvent {
  uid: string;
  title: string;
  description: string | null;
  location: string | null;
  startAt: Date;
  endAt: Date | null;
  allDay: boolean;
}

// Unfold continuation lines (RFC 5545 § 3.1): any line beginning with
// a space or tab is a continuation of the previous logical line.
function unfold(raw: string): string[] {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && out.length) {
      out[out.length - 1] += line.slice(1);
    } else {
      out.push(line);
    }
  }
  return out;
}

// Unescape text values per RFC 5545 § 3.3.11.
function unescapeText(value: string): string {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

// Parse a DATE or DATE-TIME value. Returns {date, allDay}.
// Formats handled:
//   YYYYMMDD                  → all-day (UTC midnight)
//   YYYYMMDDTHHMMSSZ          → UTC
//   YYYYMMDDTHHMMSS           → floating-local; treat as UTC for storage
//   (TZID=...) YYYYMMDDTHHMMSS → convert from the named IANA zone to UTC
function zonedDateToUtc(
  parts: { y: number; mo: number; d: number; h: number; mi: number; s: number },
  timeZone: string,
): Date {
  const target = Date.UTC(
    parts.y,
    parts.mo - 1,
    parts.d,
    parts.h,
    parts.mi,
    parts.s,
  );
  let candidate = target;
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    // Two passes account for an offset change close to a DST boundary.
    for (let pass = 0; pass < 2; pass += 1) {
      const values = Object.fromEntries(
        formatter
          .formatToParts(new Date(candidate))
          .map((part) => [part.type, part.value]),
      );
      const displayed = Date.UTC(
        Number(values.year),
        Number(values.month) - 1,
        Number(values.day),
        Number(values.hour),
        Number(values.minute),
        Number(values.second),
      );
      candidate += target - displayed;
    }
    return new Date(candidate);
  } catch {
    // Unknown TZIDs remain deterministic and storable.
    return new Date(target);
  }
}

function parseIcsDate(
  raw: string,
  timeZone?: string,
): { date: Date; allDay: boolean } | null {
  const value = raw.trim();
  // All-day: YYYYMMDD
  if (/^\d{8}$/.test(value)) {
    const y = Number(value.slice(0, 4));
    const m = Number(value.slice(4, 6)) - 1;
    const d = Number(value.slice(6, 8));
    return { date: new Date(Date.UTC(y, m, d)), allDay: true };
  }
  // Date-time: YYYYMMDDTHHMMSS[Z]
  const m = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (z === "Z") {
    return {
      date: new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)),
      allDay: false,
    };
  }
  if (timeZone) {
    return {
      date: zonedDateToUtc(
        { y: +y, mo: +mo, d: +d, h: +h, mi: +mi, s: +s },
        timeZone,
      ),
      allDay: false,
    };
  }
  // Floating time has no authoritative zone, so store it deterministically as UTC.
  return {
    date: new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)),
    allDay: false,
  };
}

// Split "DTSTART;TZID=America/New_York:20260516T140000" into
// { name: "DTSTART", params: { TZID: "America/New_York" }, value: "20260516T140000" }.
function splitProperty(line: string): {
  name: string;
  params: Record<string, string>;
  value: string;
} | null {
  const colon = line.indexOf(":");
  if (colon < 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const [name, ...rawParams] = head.split(";");
  const params = Object.fromEntries(
    rawParams.flatMap((param) => {
      const equals = param.indexOf("=");
      return equals > 0
        ? [[param.slice(0, equals).toUpperCase(), param.slice(equals + 1)]]
        : [];
    }),
  );
  return { name: name.toUpperCase(), params, value };
}

export function parseIcs(raw: string): ParsedIcsEvent[] {
  const lines = unfold(raw);
  const events: ParsedIcsEvent[] = [];

  let inEvent = false;
  let current: {
    uid?: string;
    title?: string;
    description?: string;
    location?: string;
    startAt?: Date;
    endAt?: Date;
    allDay?: boolean;
  } = {};

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      current = {};
      continue;
    }
    if (line === "END:VEVENT") {
      if (inEvent && current.uid && current.title && current.startAt) {
        events.push({
          uid: current.uid,
          title: current.title,
          description: current.description ?? null,
          location: current.location ?? null,
          startAt: current.startAt,
          endAt: current.endAt ?? null,
          allDay: current.allDay ?? false,
        });
      }
      inEvent = false;
      current = {};
      continue;
    }
    if (!inEvent) continue;

    const prop = splitProperty(line);
    if (!prop) continue;

    switch (prop.name) {
      case "UID":
        current.uid = prop.value.trim();
        break;
      case "SUMMARY":
        current.title = unescapeText(prop.value).trim();
        break;
      case "DESCRIPTION":
        current.description = unescapeText(prop.value).trim() || undefined;
        break;
      case "LOCATION":
        current.location = unescapeText(prop.value).trim() || undefined;
        break;
      case "DTSTART": {
        const parsed = parseIcsDate(prop.value, prop.params.TZID);
        if (parsed) {
          current.startAt = parsed.date;
          current.allDay = parsed.allDay;
        }
        break;
      }
      case "DTEND": {
        const parsed = parseIcsDate(prop.value, prop.params.TZID);
        if (parsed) {
          current.endAt = parsed.date;
        }
        break;
      }
      // DURATION, RRULE, etc. intentionally ignored in v1.
    }
  }

  return events;
}

// Feeds are admin-supplied URLs fetched server-side, so this is an SSRF sink.
// lib/safe-public-fetch.ts does the work: private hosts in any spelling are
// refused, a name is resolved once by the socket and refused if any address is
// private (no second resolution to rebind), and every redirect hop is checked
// again. The messages below are what a feed shows as its last sync error.
const FEED_FETCH_TIMEOUT_MS = 10_000;
const FEED_MAX_BYTES = 5 * 1024 * 1024;

function feedError(error: UnsafeUrlError): Error {
  switch (error.code) {
    case "invalid_url":
      return new Error("Invalid feed URL");
    case "bad_protocol":
    case "credentials":
      return new Error("Feed URL must use http or https");
    case "private_host":
      return new Error("Feed URL host is not allowed");
    case "not_found":
      return new Error("Feed URL host could not be resolved");
    case "too_many_redirects":
      return new Error("Feed redirected too many times");
    case "too_large":
      return new Error("Feed exceeds maximum size");
    case "http_status":
      return new Error(`Feed responded ${error.status} ${error.statusText ?? ""}`.trim());
    default:
      return new Error("Feed request failed");
  }
}

export async function fetchAndParseIcs(url: string): Promise<ParsedIcsEvent[]> {
  // Many calendar providers serve ICS via `webcal://`. Normalize to https.
  const httpUrl = url.replace(/^webcal:\/\//i, "https://");
  let body: Buffer;
  try {
    ({ body } = await safePublicFetch(httpUrl, {
      accept: "text/calendar, text/plain, */*",
      maxBytes: FEED_MAX_BYTES,
      timeoutMs: FEED_FETCH_TIMEOUT_MS,
      userAgent: "ProductionEngine-Calendar/1.0",
    }));
  } catch (error) {
    throw error instanceof UnsafeUrlError ? feedError(error) : error;
  }
  return parseIcs(new TextDecoder().decode(body));
}

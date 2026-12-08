import dns from "node:dns/promises";
import net from "node:net";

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
// Block loopback, link-local (includes the 169.254.169.254 cloud-metadata
// endpoint), RFC1918, CGNAT, and IPv6 ULA/link-local before any request goes
// out. Redirects are followed manually so every destination is revalidated;
// legitimate provider redirects still work without opening a private-network hop.
const FEED_FETCH_TIMEOUT_MS = 10_000;
const FEED_MAX_BYTES = 5 * 1024 * 1024;

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const o = ip.split(".").map(Number);
    if (o[0] === 0 || o[0] === 10 || o[0] === 127) return true;
    if (o[0] === 169 && o[1] === 254) return true; // link-local + metadata
    if (o[0] === 172 && o[1] >= 16 && o[1] <= 31) return true;
    if (o[0] === 192 && o[1] === 168) return true;
    if (o[0] === 100 && o[1] >= 64 && o[1] <= 127) return true; // CGNAT
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return true;
    if (
      lower.startsWith("fe8") ||
      lower.startsWith("fe9") ||
      lower.startsWith("fea") ||
      lower.startsWith("feb") || // fe80::/10 link-local
      lower.startsWith("fc") ||
      lower.startsWith("fd") // fc00::/7 unique-local
    ) {
      return true;
    }
    const mapped = lower.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return false;
  }
  return false;
}

async function assertSafeFeedUrl(httpUrl: string): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(httpUrl);
  } catch {
    throw new Error("Invalid feed URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Feed URL must use http or https");
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error("Feed URL host is not allowed");
    return;
  }
  let addrs: { address: string }[];
  try {
    addrs = await dns.lookup(host, { all: true });
  } catch {
    throw new Error("Feed URL host could not be resolved");
  }
  if (addrs.some((a) => isPrivateIp(a.address))) {
    throw new Error("Feed URL host is not allowed");
  }
}

// Read the response body with a hard byte ceiling so a hostile or runaway
// feed cannot exhaust memory. Streams and aborts the moment the cap is hit.
async function readBodyCapped(
  res: Response,
  maxBytes: number,
): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return res.text();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Feed exceeds maximum size");
      }
      chunks.push(value);
    }
  }
  return new TextDecoder().decode(
    chunks.length === 1 ? chunks[0] : Buffer.concat(chunks),
  );
}

export async function fetchAndParseIcs(url: string): Promise<ParsedIcsEvent[]> {
  // Many calendar providers serve ICS via `webcal://`. Normalize to https.
  const httpUrl = url.replace(/^webcal:\/\//i, "https://");
  let currentUrl = httpUrl;
  let res: Response | null = null;
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    await assertSafeFeedUrl(currentUrl);
    res = await fetch(currentUrl, {
      headers: { Accept: "text/calendar, text/plain, */*" },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(FEED_FETCH_TIMEOUT_MS),
    });
    if (![301, 302, 303, 307, 308].includes(res.status)) break;
    const location = res.headers.get("location");
    if (!location || redirects === 3)
      throw new Error("Feed redirected too many times");
    currentUrl = new URL(location, currentUrl).toString();
  }
  if (!res) throw new Error("Feed request failed");
  if (!res.ok) {
    throw new Error(`Feed responded ${res.status} ${res.statusText}`);
  }
  const body = await readBodyCapped(res, FEED_MAX_BYTES);
  return parseIcs(body);
}

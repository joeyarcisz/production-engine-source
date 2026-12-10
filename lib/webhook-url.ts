/**
 * The URLs Production Engine will send a webhook to. Import-free, so the
 * app's settings route, lib/webhooks.ts and the REST API's request schemas
 * (lib/api-v1/schemas.ts) all apply the one rule.
 */
import type { WebhookKind } from "@/lib/webhook-events";

/** The four octets of a dotted IPv4 address, or null. */
function ipv4Octets(value: string): number[] | null {
  const match = value.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return null;
  const octets = match.slice(1).map(Number);
  return octets.every((octet) => octet <= 255) ? octets : null;
}

function isPrivateIpv4([a, b, c]: number[]): boolean {
  return (
    a === 0 || // "this network"
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) || // IETF protocol assignments
    (a === 192 && b === 0 && c === 2) || // documentation
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51 && c === 100) || // documentation
    (a === 203 && b === 0 && c === 113) || // documentation
    a >= 224 // multicast, reserved and broadcast
  );
}

/** The eight 16-bit groups of an IPv6 address, or null. Accepts `::` and a trailing dotted IPv4. */
function ipv6Groups(value: string): number[] | null {
  let text = value;
  const tail: number[] = [];
  const dotted = text.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted) {
    const octets = ipv4Octets(dotted[2]);
    if (!octets) return null;
    tail.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
    text = dotted[1].endsWith("::") ? dotted[1] : dotted[1].slice(0, -1);
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string) => (part === "" ? [] : part.split(":").map((group) => (/^[0-9a-f]{1,4}$/.test(group) ? parseInt(group, 16) : NaN)));
  const head = parse(halves[0]);
  const rest = halves.length === 2 ? parse(halves[1]) : [];
  const missing = 8 - head.length - rest.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array(Math.max(missing, 0)).fill(0), ...rest, ...tail];
  return groups.length === 8 && groups.every((group) => Number.isInteger(group)) ? groups : null;
}

function isPrivateIpv6(g: number[]): boolean {
  const embedded = (hi: number, lo: number) => isPrivateIpv4([hi >> 8, hi & 0xff, lo >> 8, lo & 0xff]);
  if (g.slice(0, 6).every((group) => group === 0)) return true; // ::, ::1 and IPv4-compatible ::a.b.c.d
  if (g.slice(0, 5).every((group) => group === 0) && g[5] === 0xffff) return true; // IPv4-mapped
  if (g[0] === 0x64 && g[1] === 0xff9b) return true; // NAT64, 64:ff9b::/96 and 64:ff9b:1::/48
  if (g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // discard
  if ((g[0] & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true; // link-local, site-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && (g[1] === 0 || g[1] === 0xdb8)) return true; // Teredo, documentation
  if (g[0] === 0x2002) return embedded(g[1], g[2]); // 6to4 carries an IPv4 address
  return false;
}

/**
 * True for a literal IP address that is not a public unicast address: the
 * test the send applies to whatever a name resolves to
 * (lib/webhook-transport.ts). Anything that is not an IP address is false.
 */
export function isPrivateAddress(address: string): boolean {
  const host = address.replace(/^\[|\]$/g, "").toLowerCase();
  const v4 = ipv4Octets(host);
  if (v4) return isPrivateIpv4(v4);
  if (!host.includes(":")) return false;
  const v6 = ipv6Groups(host.replace(/%.*$/, ""));
  // An address that cannot be read is refused rather than trusted.
  return v6 ? isPrivateIpv6(v6) : true;
}

/**
 * True for a hostname that must never be fetched or sent to: localhost and the
 * private suffixes, or a literal private, loopback or reserved address in any
 * spelling (IPv4-mapped and other IPv6 forms included). Names are not resolved
 * here; the connection's lookup does that (lib/webhook-transport.ts).
 */
export function isPrivateHost(hostname: string): boolean {
  // "localhost." and "localhost" are one host: drop the root dot before comparing.
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.+$/, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) return true;
  return isPrivateAddress(host);
}

/**
 * Null when the URL is acceptable for the kind, else the reason. HTTPS only,
 * no private, loopback or reserved hosts written as literals, and a Slack
 * endpoint must be a Slack incoming webhook. A public name that resolves to a
 * private address is caught at send time, where the connection is pinned to
 * a checked address (lib/webhook-transport.ts); redirects are refused there
 * too.
 */
export function webhookUrlProblem(kind: WebhookKind, value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "Enter a full URL starting with https://";
  }
  if (url.protocol !== "https:") return "The URL must start with https://";
  if (url.username || url.password) return "The URL cannot contain a username or password";
  if (isPrivateHost(url.hostname)) return "The URL must point at a public address";
  if (kind === "slack" && (url.hostname !== "hooks.slack.com" || !url.pathname.startsWith("/services/"))) {
    return "Paste the Slack incoming webhook URL (https://hooks.slack.com/services/...)";
  }
  return null;
}

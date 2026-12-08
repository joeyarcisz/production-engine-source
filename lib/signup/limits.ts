/**
 * Per-person limits on self-serve signup, as pure helpers and named constants.
 *
 * Two things stand in for "one person": the mailbox (an alias of an address is
 * the same inbox) and the network (an address range one household or server
 * controls). The database checks that use these live in service.ts.
 */
import { isIP } from "node:net";
import { PLATFORM_INTAKE_EMAIL } from "@/lib/platform/mail";

/** Workspaces one network may open inside the window. */
export const SIGNUP_NETWORK_LIMIT = 3;
export const SIGNUP_NETWORK_WINDOW_DAYS = 30;

export const NETWORK_LIMIT_MESSAGE = `Several workspaces were started from this network in the last ${SIGNUP_NETWORK_WINDOW_DAYS} days. Ask a teammate to invite you to their workspace, or email ${PLATFORM_INTAKE_EMAIL} and we will set one up.`;

/** Gmail ignores dots in the local part and treats googlemail.com as gmail.com. */
const GMAIL_DOMAINS = new Set(["gmail.com", "googlemail.com"]);

/**
 * The mailbox an address delivers to: lowercase, with any "+tag" dropped, and
 * for Gmail with dots removed too. Two addresses with the same result are one
 * person's inbox, so they may hold one login between them.
 */
export function normalizeSignupEmail(email: string): string {
  const lower = email.trim().toLowerCase();
  const at = lower.indexOf("@");
  if (at < 0) return lower;
  let local = lower.slice(0, at);
  let domain = lower.slice(at + 1);
  const plus = local.indexOf("+");
  if (plus >= 0) local = local.slice(0, plus);
  if (GMAIL_DOMAINS.has(domain)) {
    local = local.replaceAll(".", "");
    domain = "gmail.com";
  }
  return `${local}@${domain}`;
}

/** Eight 16-bit groups from any valid IPv6 text, or null if it does not parse. */
function ipv6Groups(address: string): number[] | null {
  let text = address.split("%")[0].toLowerCase();
  // A trailing dotted IPv4 is the last two groups.
  const dot = text.lastIndexOf(".");
  if (dot >= 0) {
    const colon = text.lastIndexOf(":");
    const octets = text.slice(colon + 1).split(".").map(Number);
    if (octets.length !== 4 || octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
      return null;
    }
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    text = `${text.slice(0, colon + 1)}${hi}:${lo}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0 || (halves.length === 1 && head.length !== 8)) return null;
  const groups = [...head, ...Array<string>(fill).fill("0"), ...tail].map((g) =>
    Number.parseInt(g, 16),
  );
  if (groups.length !== 8 || groups.some((g) => !Number.isInteger(g) || g < 0 || g > 0xffff)) {
    return null;
  }
  return groups;
}

/**
 * The network a request came from, as one string, or null when the address is
 * unknown (which is never limited, because it identifies nobody).
 *
 * IPv4-mapped IPv6 is the IPv4 underneath. Any other IPv6 address collapses to
 * its /64, the block one household or server is handed, so rotating through the
 * addresses inside it does not look like a new network.
 */
export function signupNetworkKey(ip: string | null | undefined): string | null {
  const text = ip?.trim();
  if (!text || text.toLowerCase() === "unknown") return null;
  const family = isIP(text.split("%")[0]);
  if (family === 4) return text;
  if (family === 6) {
    const groups = ipv6Groups(text);
    if (groups) {
      const mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
      if (mapped) {
        return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join(".");
      }
      return groups
        .slice(0, 4)
        .map((g) => g.toString(16))
        .join(":");
    }
  }
  // Not an address we can read: keep it as typed so repeats still count.
  return text.toLowerCase();
}

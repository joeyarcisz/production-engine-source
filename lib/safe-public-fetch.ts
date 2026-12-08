/**
 * Fetch a user-supplied public URL from the server without opening an SSRF
 * hole. Same rules as the calendar feed fetcher in lib/ics-parser.ts: block
 * loopback, link-local (the 169.254.169.254 metadata endpoint), RFC1918, CGNAT
 * and IPv6 ULA/link-local, follow redirects by hand so every hop is
 * revalidated, and cap the body so a hostile host cannot exhaust memory.
 */
import dns from "node:dns/promises";
import net from "node:net";

export class UnsafeUrlError extends Error {}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const o = ip.split(".").map(Number);
    if (o[0] === 0 || o[0] === 10 || o[0] === 127) return true;
    if (o[0] === 169 && o[1] === 254) return true;
    if (o[0] === 172 && o[1] >= 16 && o[1] <= 31) return true;
    if (o[0] === 192 && o[1] === 168) return true;
    if (o[0] === 100 && o[1] >= 64 && o[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return true;
    if (/^fe[89ab]/.test(lower) || /^f[cd]/.test(lower)) return true;
    const mapped = lower.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return false;
  }
  return false;
}

async function assertPublicUrl(raw: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new UnsafeUrlError("That address is not a valid URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new UnsafeUrlError("The address must start with http or https.");
  }
  if (parsed.username || parsed.password) {
    throw new UnsafeUrlError("The address cannot include a username or password.");
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new UnsafeUrlError("That host is not allowed.");
    return parsed;
  }
  let addrs: { address: string }[];
  try {
    addrs = await dns.lookup(host, { all: true });
  } catch {
    throw new UnsafeUrlError("That website could not be found.");
  }
  if (addrs.length === 0 || addrs.some((a) => isPrivateIp(a.address))) {
    throw new UnsafeUrlError("That host is not allowed.");
  }
  return parsed;
}

export type SafeFetchResult = {
  finalUrl: string;
  contentType: string;
  body: Buffer;
};

export async function safePublicFetch(
  url: string,
  options: { accept: string; maxBytes: number; timeoutMs?: number },
): Promise<SafeFetchResult> {
  let current = url;
  for (let redirects = 0; ; redirects += 1) {
    const parsed = await assertPublicUrl(current);
    const res = await fetch(parsed, {
      headers: {
        Accept: options.accept,
        "User-Agent": "ProductionEngine-BrandImport/1.0",
      },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(options.timeoutMs ?? 8_000),
    });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get("location");
      if (!location || redirects >= 4) {
        throw new UnsafeUrlError("The website redirected too many times.");
      }
      current = new URL(location, parsed).toString();
      continue;
    }
    if (!res.ok) {
      throw new UnsafeUrlError(`The website answered with ${res.status}.`);
    }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > options.maxBytes) {
          await reader.cancel();
          throw new UnsafeUrlError("The file is too large.");
        }
        chunks.push(value);
      }
    }
    return {
      finalUrl: parsed.toString(),
      contentType: (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(),
      body: Buffer.concat(chunks),
    };
  }
}

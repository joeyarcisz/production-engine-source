/**
 * Resolve the client IP used as a per-IP rate-limit bucket key.
 *
 * The forwarding headers are trusted only when something in front of the app
 * sets them: Vercel (`VERCEL=1`) strips any client-supplied value and writes
 * the verified client IP, or the operator opts in with `TRUST_PROXY_HEADERS=1`.
 * Set TRUST_PROXY_HEADERS=1 only behind a reverse proxy that overwrites
 * X-Real-IP or X-Forwarded-For. Otherwise any client could pick its own IP and
 * dodge every per-IP limit.
 *
 * When the headers are not trusted this returns "unknown", so every caller
 * shares one bucket and the limits get stricter, never looser.
 *
 * Order when trusted: x-real-ip, then the first x-forwarded-for value.
 * The env vars are read at call time so tests can set them.
 */
export function clientIpFromHeaders(headers: {
  get(name: string): string | null;
}): string {
  const trusted =
    process.env.VERCEL === "1" || process.env.TRUST_PROXY_HEADERS === "1";
  if (!trusted) return "unknown";
  return (
    headers.get("x-real-ip") ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

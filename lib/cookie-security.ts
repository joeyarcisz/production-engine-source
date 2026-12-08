/**
 * Whether the app's cookies get the Secure flag.
 *
 * Production builds mark them Secure, with one exception: the app's own URL
 * (NEXT_PUBLIC_APP_URL) is plain http on this machine, as in `docker compose up`
 * at http://localhost:3000. Safari never sends a Secure cookie over plain http,
 * so with the flag set nobody could sign in there. production-engine.com, any
 * https deployment and a production build with no app URL keep the flag.
 */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function secureCookies(env: Record<string, string | undefined> = process.env): boolean {
  if (env.NODE_ENV !== "production") return false;
  const appUrl = env.NEXT_PUBLIC_APP_URL?.trim();
  if (!appUrl) return true;
  try {
    const url = new URL(appUrl);
    return !(url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname));
  } catch {
    return true;
  }
}

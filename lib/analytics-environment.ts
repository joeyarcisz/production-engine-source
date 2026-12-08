/**
 * One gate for every PostHog emitter in this repo: only a real production
 * deployment may send events.
 *
 * There was no gate at all before this, on any of the three paths, and the
 * consequence was measured rather than theorised. PostHog project 399034
 * received `growth_landing_view` events from `localhost:3222` and
 * `localhost:54359` on 2026-08-06, indistinguishable from real landing-page
 * traffic in every insight built on that project.
 *
 * The growth path is the one that actually leaked, and it is the one that
 * needed no configuration to do it: `GrowthAnalytics` falls back to a
 * hardcoded production project key, so `npm run dev` with an empty
 * environment still reached the live project. `instrumentation-client.ts` and
 * the server shim leak the same way whenever a key is present in the shell.
 *
 * Two different signals, because the two runtimes can prove different things.
 *
 * Server: VERCEL_ENV. Vercel sets it on deployments and nothing sets it on a
 * developer machine, so it is undefined under `npm run dev`. Strict equality
 * with "production" also excludes preview deployments. This fails closed.
 *
 * Browser: the hostname, primarily. VERCEL_ENV is server-only, and its
 * client-visible twin NEXT_PUBLIC_VERCEL_ENV only exists when the project has
 * "Automatically expose System Environment Variables" switched on. Requiring
 * it would silently kill live analytics on a project that has that setting
 * off, so it is used only to exclude (a value that is present and is not
 * "production"), never to admit. The hostname is always readable in a browser
 * and is what actually separates a developer machine from the live site.
 */

/**
 * Hostnames that are always a developer machine, never production. Compared
 * against `window.location.hostname`, which carries no port and no scheme.
 */
const LOCAL_HOSTNAMES = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
]);

/**
 * Suffixes that are never the live site. `.vercel.app` covers every preview
 * deployment URL; `.local` and `.localhost` cover Bonjour and loopback
 * aliases used when testing from a phone on the same network.
 */
const NON_PRODUCTION_HOST_SUFFIXES = [".local", ".localhost", ".vercel.app"];

/** Private IPv4 ranges, used when a device on the LAN points at a dev server. */
const PRIVATE_IPV4_PATTERN = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;

/**
 * True when the hostname belongs to a developer machine, a LAN device, or a
 * Vercel preview rather than the live site.
 */
export function isLocalAnalyticsHost(
  hostname: string | null | undefined,
): boolean {
  if (!hostname) return true;
  const normalized = hostname.trim().toLowerCase();
  if (normalized.length === 0) return true;
  if (LOCAL_HOSTNAMES.has(normalized)) return true;
  if (NON_PRODUCTION_HOST_SUFFIXES.some((s) => normalized.endsWith(s))) {
    return true;
  }
  return PRIVATE_IPV4_PATTERN.test(normalized);
}

/**
 * Server-side gate. Takes the value rather than reading `process.env` through
 * a default parameter, because a default swallows an explicitly passed
 * `undefined` and re-reads the environment, which makes the predicate
 * untestable for the one case that matters: a developer machine with no
 * VERCEL_ENV.
 */
export function shouldEmitServerAnalytics(
  environment: string | undefined,
): boolean {
  return environment === "production";
}

/**
 * Browser gate. The hostname decides; NEXT_PUBLIC_VERCEL_ENV can only veto.
 * See the note at the top of this file for why it cannot be required.
 */
export function shouldEmitClientAnalytics(input: {
  hostname: string | null | undefined;
  vercelEnv?: string | undefined;
}): boolean {
  if (isLocalAnalyticsHost(input.hostname)) return false;
  const declared = input.vercelEnv?.trim();
  if (declared && declared !== "production") return false;
  return true;
}

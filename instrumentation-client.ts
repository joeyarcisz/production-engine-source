import { ensureBrowserAnalytics } from "./lib/analytics-client";
import { modeForPathname } from "./lib/analytics-client-config";

/**
 * Runs before any React code. The mode comes from the URL: a signed-in
 * product path gets the full capture profile from the first paint, a public
 * page gets the hardened marketing profile. lib/analytics-client.ts owns the
 * key read, the deployment gate and the /ingest proxy host, so this entry
 * cannot drift from the component paths that initialise the same client.
 *
 * Nothing here imports posthog-js. A product page starts fetching it now; a
 * public page waits until it has loaded and gone idle. See that module.
 */
if (typeof window !== "undefined") {
  ensureBrowserAnalytics(modeForPathname(window.location.pathname));
}

/**
 * Browser error monitoring, gated twice.
 *
 * NEXT_PUBLIC_SENTRY_CLIENT is computed in next.config.ts and is therefore
 * always defined, which is what makes it inline to a literal. With no DSN this
 * compiles to `if ("0" === "1")` and the minifier drops the branch and the
 * dynamic import behind it, so the Sentry browser SDK is not emitted into any
 * chunk. Unconfigured monitoring costs visitors zero bytes rather than merely
 * being inert. Testing NEXT_PUBLIC_SENTRY_DSN here instead does not work; see
 * the comment in next.config.ts for the measurement.
 *
 * The NODE_ENV check keeps `next dev` silent even if a DSN reaches .env.local.
 */
if (
  process.env.NEXT_PUBLIC_SENTRY_CLIENT === "1" &&
  process.env.NODE_ENV === "production"
) {
  void import("./lib/observability/client-init").then((monitoring) => {
    monitoring.initClientMonitoring(process.env.NEXT_PUBLIC_SENTRY_DSN as string);
  });
}

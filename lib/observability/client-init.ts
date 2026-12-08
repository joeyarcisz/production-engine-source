/**
 * Browser error monitoring. Loaded ONLY through a dynamic import that
 * instrumentation-client.ts guards on NEXT_PUBLIC_SENTRY_DSN.
 *
 * The guard is the point. NEXT_PUBLIC_* values are inlined at build time, so
 * with no DSN the guard becomes `if (undefined)`, this module is unreachable,
 * and neither it nor the Sentry SDK is emitted into any client chunk. Visitors
 * download nothing for a feature the owner has not turned on. The measured
 * cost of turning it on is recorded in the pull request.
 *
 * Being in its own module also keeps the scrubber out of the default bundle:
 * nothing here is statically imported from instrumentation-client.ts.
 */
import * as Sentry from "@sentry/nextjs";
import { baseOptions } from "./config";

export function initClientMonitoring(dsn: string): void {
  Sentry.init({
    ...baseOptions(dsn),
    integrations: (defaults) =>
      defaults.filter(
        (integration) =>
          // DOM breadcrumbs record the text content of whatever was clicked.
          // On this product that is a client name, a crew rate, or an invoice
          // total, so they are the single largest browser-side leak vector.
          integration.name !== "Breadcrumbs" &&
          // Console breadcrumbs would re-capture anything the app logged.
          integration.name !== "Console" &&
          // Session replay records the screen. Never, on a product holding
          // client contacts and financials.
          integration.name !== "Replay" &&
          integration.name !== "ReplayCanvas",
      ),
  });
}

/** Used by app/global-error.tsx to report a client render failure. */
export function captureClientError(error: unknown): string | undefined {
  try {
    return Sentry.captureException(error);
  } catch {
    return undefined;
  }
}

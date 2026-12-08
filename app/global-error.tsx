"use client";

import { useEffect } from "react";

/**
 * Last-resort boundary. Next renders this in place of the root layout when an
 * error escapes every other boundary, including one thrown while rendering the
 * layout itself, so it owns the html and body tags.
 *
 * Two jobs beyond apologising:
 *
 * 1. Report. A client-side render failure never reaches the server, so
 *    instrumentation.ts cannot see it. This is the only place it can be
 *    captured. Import is dynamic and gated on the public DSN, so with
 *    monitoring unconfigured this file pulls in nothing.
 * 2. Show the reference. error.digest is the id Next assigns to the underlying
 *    server error and logs on the server side; instrumentation.ts tags the
 *    monitoring event with the same value. Printing it is what turns "the app
 *    broke" into a support message the owner can actually look up.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // NEXT_PUBLIC_SENTRY_CLIENT is computed in next.config.ts so it inlines to
    // a literal and the minifier can drop this branch along with the import.
    // See next.config.ts for why the DSN variable itself cannot do that job.
    if (
      process.env.NEXT_PUBLIC_SENTRY_CLIENT !== "1" ||
      process.env.NODE_ENV !== "production"
    ) {
      return;
    }
    void import("@/lib/observability/client-init").then((monitoring) => {
      monitoring.captureClientError(error);
    });
  }, [error]);

  return (
    <html lang="en">
      <body className="bg-black">
        <div className="flex min-h-screen items-center justify-center p-8">
          <div className="max-w-md text-center">
            <h1 className="mb-6 font-heading text-4xl font-bold text-steel">
              Something went wrong
            </h1>
            <p className="mb-8 text-chrome">
              This page could not be loaded. The failure has been recorded.
            </p>
            <button
              onClick={reset}
              className="rounded-lg bg-steel px-6 py-2.5 text-sm font-medium text-black transition-colors hover:bg-white"
            >
              Try again
            </button>
            {error.digest ? (
              <p className="mt-6 text-xs text-muted">
                Reference: {error.digest}
              </p>
            ) : null}
          </div>
        </div>
      </body>
    </html>
  );
}

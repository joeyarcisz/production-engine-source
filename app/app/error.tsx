"use client";

import Link from "next/link";
import { useEffect } from "react";

/**
 * The shared fallback for the authenticated workspace.
 *
 * Seven segments carried their own error.tsx (production, financials, wrap,
 * estimates/new, project-engine intake-review, and two project detail routes).
 * Everything else, roughly two dozen sections, fell through to Next's built-in
 * error page: a bare screen outside the app shell, no nav, and crucially no
 * error id, so a producer reporting the failure had nothing to quote and the
 * owner had nothing to search for. This is the floor under all of them; a
 * segment that wants more specific copy still overrides it by adding its own.
 *
 * It does NOT catch a failure in app/app/layout.tsx. A segment's error.tsx sits
 * inside its own layout, so a layout throw passes it and lands on
 * app/global-error.tsx, which is why that file still exists.
 *
 * STATUS HONESTY. Adding this file does not soften any status code. An
 * error.tsx is a React error boundary, not a Suspense boundary: it does not
 * flush a shell, so the response line is still decided by the render that
 * failed. Measured on this build, `/app/system/status-probe?mode=throw`
 * answers 500 with this file present exactly as it did without it, and
 * tests/e2e/authenticated-status-codes.spec.ts keeps proving it over real HTTP.
 * The rule that still matters is the one about loading.tsx, enforced by
 * tests/platform/authenticated-status-honesty.test.ts.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // A digest means the failure happened during a server render: Next hashed
    // it, logged it, and handed the hash down. instrumentation.ts already
    // captured that one, so reporting here would double-count a single
    // incident. No digest means the error was thrown in the browser, which the
    // server never saw, and this is the only chance to record it.
    if (error.digest) return;
    // NEXT_PUBLIC_SENTRY_CLIENT is computed in next.config.ts so it inlines to
    // a literal and the minifier drops this branch with the import behind it.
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
    <div className="admin-paper">
      <div className="mx-auto max-w-xl px-6 py-24">
        <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
          Error
        </p>
        <h1 className="mt-3 font-[family-name:var(--font-heading)] text-2xl uppercase tracking-[0.12em] text-white">
          This section could not be loaded
        </h1>
        <p className="mt-4 text-sm leading-relaxed text-chrome">
          Something failed while building this view. You are still signed in and
          nothing was changed. Try again, and if it keeps failing, send the error
          id below.
        </p>
        {process.env.NODE_ENV !== "production" && error.message && (
          <pre className="mt-6 overflow-auto whitespace-pre-wrap break-words rounded-sm border border-card-border/40 bg-card p-3 text-left text-xs text-muted">
            {error.message}
          </pre>
        )}
        <div className="mt-8 grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={reset}
            className="rounded-sm border border-card-border/40 px-3 py-2 text-center font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-white/25 hover:text-steel"
          >
            Try again
          </button>
          <Link
            href="/app"
            className="rounded-sm border border-card-border/40 px-3 py-2 text-center font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-white/25 hover:text-steel"
          >
            Back to the workspace
          </Link>
        </div>
        {error.digest && (
          <p className="mt-6 text-xs text-muted">Error ID: {error.digest}</p>
        )}
      </div>
    </div>
  );
}

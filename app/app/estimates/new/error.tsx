"use client";

import Link from "next/link";

export default function NewEstimateError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="admin-paper flex min-h-[60vh] items-center justify-center p-8">
      <div className="max-w-md text-center">
        <div className="mb-6 text-4xl font-heading font-bold text-steel">
          Something went wrong
        </div>
        <p className="mb-6 text-chrome">
          An unexpected error occurred while starting a new estimate. Try
          again, or jump back to the estimates list.
        </p>
        {process.env.NODE_ENV !== "production" && error.message && (
          <pre className="mb-6 rounded border border-card-border bg-card p-3 text-left text-xs text-muted overflow-auto whitespace-pre-wrap break-words">
            {error.message}
          </pre>
        )}
        <div className="flex items-center justify-center gap-4">
          <button
            onClick={reset}
            className="rounded-lg bg-steel px-6 py-2.5 text-sm font-medium text-black transition-colors hover:bg-white"
          >
            Try again
          </button>
          <Link
            href="/app/estimates"
            className="rounded-lg border border-card-border px-6 py-2.5 text-sm font-medium text-chrome transition-colors hover:text-white hover:border-chrome"
          >
            Estimates
          </Link>
        </div>
        {error.digest && (
          <p className="mt-6 text-xs text-muted">Error ID: {error.digest}</p>
        )}
      </div>
    </div>
  );
}

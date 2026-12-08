"use client";

import Link from "next/link";

export default function ProjectDetailError({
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
          Something went wrong on this project
        </div>
        <p className="mb-6 text-chrome">
          An unexpected error occurred while loading this project. Try again,
          or go back to the projects list.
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
            href="/app/production/projects"
            className="rounded-lg border border-card-border px-6 py-2.5 text-sm font-medium text-chrome transition-colors hover:text-white hover:border-chrome"
          >
            Projects
          </Link>
        </div>
        {error.digest && (
          <p className="mt-6 text-xs text-muted">Error ID: {error.digest}</p>
        )}
      </div>
    </div>
  );
}

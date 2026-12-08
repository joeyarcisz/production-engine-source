"use client";

export default function PortalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center bg-black p-8">
      <div className="max-w-md text-center">
        <div className="mb-6 text-4xl font-heading font-bold text-steel">
          Something went wrong
        </div>
        <p className="mb-8 text-chrome">
          An unexpected error occurred in the portal. Try refreshing the page.
        </p>
        <button
          onClick={reset}
          className="rounded-lg bg-steel px-6 py-2.5 text-sm font-medium text-black transition-colors hover:bg-white"
        >
          Try again
        </button>
        {error.digest && (
          <p className="mt-6 text-xs text-muted">Error ID: {error.digest}</p>
        )}
      </div>
    </div>
  );
}

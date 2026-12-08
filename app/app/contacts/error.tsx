"use client";

export default function ContactsError({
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
          Something went wrong in Contacts
        </div>
        <p className="mb-8 text-chrome">
          An unexpected error occurred loading this section. Try refreshing.
        </p>
        <button
          onClick={reset}
          className="rounded-lg bg-steel px-6 py-2.5 text-sm font-medium text-black transition-colors hover:bg-white"
        >
          Try again
        </button>
        {error.digest ? (
          <p className="mt-6 text-xs text-muted">Error ID: {error.digest}</p>
        ) : null}
      </div>
    </div>
  );
}

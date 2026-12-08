"use client";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="admin-paper p-6">
      <h1 className="text-xl text-steel">Money page unavailable</h1>
      <p className="mt-2 text-sm text-muted">
        The financial data could not be loaded.
      </p>
      <button
        onClick={reset}
        className="mt-4 bg-steel px-3 py-2 text-xs uppercase tracking-widest text-black"
      >
        Try again
      </button>
      {error.digest && (
        <p className="mt-6 text-xs text-muted">Error ID: {error.digest}</p>
      )}
    </div>
  );
}

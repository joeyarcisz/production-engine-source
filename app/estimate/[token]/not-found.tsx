
export default function EstimateNotFound() {
  return (
    <main
      id="main-content"
      className="min-h-screen bg-black text-white flex items-center justify-center px-4"
    >
      <div className="max-w-md text-center">
        <h1 className="text-3xl font-[family-name:var(--font-heading)] mb-4">
          Estimate Not Found
        </h1>
        <p className="text-sm text-muted">
          This estimate link is no longer active. It may have been turned off
          or replaced with a new one. Ask the person who sent it for a current
          link.
        </p>
      </div>
    </main>
  );
}

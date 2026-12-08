/**
 * Without this boundary, notFound() on /d/[token] rendered a 404 with an empty
 * body: a signer who mistyped or followed a revoked link got a white screen.
 * Wording mirrors the library link surface (app/library/[token]/route.ts).
 */
export default function PublicDocumentNotFound() {
  return (
    <main
      id="main-content"
      className="min-h-screen bg-black px-6 py-20 text-steel"
    >
      <div className="mx-auto max-w-xl border border-card-border bg-card/40 p-8 text-center">
        <h1 className="font-heading text-2xl uppercase tracking-wider text-white">
          Link not found
        </h1>
        <p className="mt-4 text-sm leading-6 text-chrome">
          This document link is not valid. It may have been revoked or retyped
          incorrectly. Contact the producer who sent it for a current link.
        </p>
      </div>
    </main>
  );
}

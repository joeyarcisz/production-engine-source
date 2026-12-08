/**
 * Without this boundary, notFound() on /w9/[token] rendered a 404 with an empty
 * body. Wording mirrors the library link surface (app/library/[token]/route.ts).
 */
export default function W9NotFound() {
  return (
    <main id="main-content" className="min-h-screen bg-black px-4 py-10 text-steel">
      <div className="mx-auto max-w-xl">
        <section className="border border-card-border bg-card/40 p-5 text-center">
          <h1 className="font-heading text-xl uppercase tracking-widest text-white">
            Link not found
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-chrome">
            This W-9 link is not valid. It may have been revoked or retyped
            incorrectly. Reply to the email that sent this link to request a
            fresh one.
          </p>
        </section>
      </div>
    </main>
  );
}

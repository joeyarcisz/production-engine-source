/**
 * Without this boundary, notFound() on /start/[token] rendered a 404 with an
 * empty body. Wording mirrors app/w9/[token]/not-found.tsx.
 */
export default function CrewStartPacketNotFound() {
  return (
    <main id="main-content" className="min-h-screen bg-black px-4 py-10 text-steel">
      <div className="mx-auto max-w-xl">
        <section className="border border-card-border bg-card/40 p-5 text-center">
          <h1 className="font-heading text-xl uppercase tracking-widest text-white">
            Link not found
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-chrome">
            This link is not valid. It may have been retyped incorrectly. Ask
            your producer to resend it.
          </p>
        </section>
      </div>
    </main>
  );
}

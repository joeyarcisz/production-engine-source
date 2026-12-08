import Link from "next/link";

/**
 * The 404 a signed-in producer actually lands on.
 *
 * Without this file every notFound() inside /app fell through to Next's
 * built-in page, which says "This page could not be found" on a bare white
 * background, outside the app shell, with no way back. A correct status code
 * attached to a dead end is still a dead end. This renders inside the
 * authenticated shell, so the nav is right there.
 */
export default function AppNotFound() {
  return (
    <div className="admin-paper">
      <div className="mx-auto max-w-xl px-6 py-24">
        <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
          404
        </p>
        <h1 className="mt-3 font-[family-name:var(--font-heading)] text-2xl uppercase tracking-[0.12em] text-white">
          This record is gone
        </h1>
        <p className="mt-4 text-sm leading-relaxed text-chrome">
          Nothing here matches that link. Either the record was deleted, or the
          link came from somewhere outside this workspace. You are still signed
          in, so pick up where you left off.
        </p>
        <div className="mt-8 grid gap-2 sm:grid-cols-2">
          <Link
            href="/app"
            className="rounded-sm border border-card-border/40 px-3 py-2 text-center font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-white/25 hover:text-steel"
          >
            Back to the workspace
          </Link>
          <Link
            href="/app/production/projects"
            className="rounded-sm border border-card-border/40 px-3 py-2 text-center font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-white/25 hover:text-steel"
          >
            Projects
          </Link>
        </div>
      </div>
    </div>
  );
}

import Link from "next/link";

/**
 * Compact notification strip for unreviewed crew-profile submissions
 * (crew-intake-completion loop, item 5). The /app/people page renders this
 * ONLY when count > 0, so it collapses to nothing when there is nothing to
 * review (NO-DASHBOARD-THEATER rules 1, 3, 5). Links to the review list.
 */
export default function CrewIntakeBanner({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <Link
      href="/app/people/intake"
      className="flex items-center justify-between gap-3 rounded-sm border border-card-border bg-card px-4 py-2.5 hover:border-steel/50 transition-colors"
    >
      <span className="flex items-center gap-2 text-sm">
        <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
        <span className="text-steel">
          {count} new crew {count === 1 ? "profile" : "profiles"} submitted
        </span>
      </span>
      <span className="text-xs uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        Review
      </span>
    </Link>
  );
}

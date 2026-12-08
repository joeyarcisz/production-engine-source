"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { GUIDANCE_TOPICS } from "@/lib/product-guidance";
import { useJevSearch } from "@/lib/search/use-jev-search";

type Topic = (typeof GUIDANCE_TOPICS)[number];

function searchText(topic: Topic) {
  return [
    topic.title,
    topic.purpose,
    topic.placement,
    topic.primaryAction.label,
    topic.warning,
    topic.contextualTip,
    ...topic.workflow,
    ...topic.searchTerms,
  ]
    .join(" ")
    .toLowerCase();
}

const detailLabel =
  "font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted sm:w-24 sm:shrink-0";

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:gap-4">
      <p className={detailLabel}>{label}</p>
      <div className="min-w-0 flex-1 text-[13px] leading-relaxed text-chrome">
        {children}
      </div>
    </div>
  );
}

/**
 * The catalogue reads as an index, not as sixty-three essays laid end to end.
 *
 * Every entry used to render its whole written page at once: purpose,
 * placement, the numbered sequence and the caveat, in a card roughly four
 * hundred pixels tall. Sixty-three of those is a document nobody scrolls, and
 * the one thing a reader actually comes here to do, find the entry for the
 * screen they are stuck on, was the one thing the layout made hardest.
 *
 * So a collapsed row is one line: the title, and the purpose beside it. The
 * written page opens in place when it is asked for. The whole catalogue now
 * fits in about two screens instead of twenty-five.
 *
 * `available` is the topic list this viewer may actually open. It defaults to
 * every topic for callers that have no session to ask, and /app/help passes a
 * filtered list: two entries document platform-owner surfaces that answer 404
 * for a workspace member, and listing them offered a dead end to every beta
 * user who opened the guide.
 */
export function GuidanceLibrary({
  available = GUIDANCE_TOPICS,
}: {
  available?: readonly Topic[];
} = {}) {
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();
  const searchResults = useJevSearch(
    query,
    available.map((topic) => ({
      id: topic.id,
      title: topic.title,
      description: topic.purpose,
    })),
  );
  const topics = useMemo(
    () =>
      searchResults.filter(
        available,
        (topic) => topic.id,
        (topic) => !normalized || searchText(topic).includes(normalized),
      ),
    [normalized, available, searchResults],
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 border-t border-card-border pt-4">
        <label htmlFor="product-guidance-search" className="sr-only">
          Search product guidance
        </label>
        <input
          id="product-guidance-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Estimate, rate, project, gear, invoice…"
          className="min-w-0 flex-1 rounded-sm border border-card-border bg-transparent px-3 py-1.5 text-sm text-chrome placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
        />
        {normalized ? (
          <>
            <p
              className="shrink-0 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted"
              aria-live="polite"
            >
              {topics.length} {topics.length === 1 ? "match" : "matches"}
            </p>
            <button
              type="button"
              onClick={() => setQuery("")}
              className="shrink-0 rounded-sm border border-card-border px-2.5 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel"
            >
              Clear
            </button>
          </>
        ) : null}
      </div>

      {topics.length > 0 ? (
        <div className="border border-card-border">
          {topics.map((topic) => (
            <details
              key={topic.id}
              className="group border-b border-card-border/60 last:border-b-0"
            >
              <summary className="flex cursor-pointer list-none items-baseline gap-3 px-4 py-2 transition-colors hover:text-steel [&::-webkit-details-marker]:hidden">
                <span
                  aria-hidden="true"
                  className="shrink-0 text-[9px] text-muted transition-transform group-open:rotate-90"
                >
                  ▶
                </span>
                <span className="shrink-0 text-sm font-medium text-chrome sm:w-52">
                  {topic.title}
                </span>
                <span className="hidden min-w-0 flex-1 truncate text-[13px] text-muted sm:block">
                  {topic.purpose}
                </span>
              </summary>

              <div className="space-y-2.5 border-t border-card-border/60 px-4 py-3 sm:pl-11">
                <DetailRow label="What it is">{topic.purpose}</DetailRow>
                <DetailRow label="Where it sits">{topic.placement}</DetailRow>
                <DetailRow label="Sequence">
                  <ol className="space-y-1">
                    {topic.workflow.map((step, index) => (
                      <li key={step} className="flex gap-2">
                        <span className="shrink-0 text-muted">{index + 1}.</span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </DetailRow>
                <DetailRow label="Watch for">
                  <span className="text-muted">{topic.warning}</span>
                </DetailRow>
                <div className="flex sm:pl-28">
                  <Link
                    href={topic.primaryAction.href}
                    className="rounded-sm border border-card-border px-2.5 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel"
                  >
                    {topic.primaryAction.label} →
                  </Link>
                </div>
              </div>
            </details>
          ))}
        </div>
      ) : (
        <div
          className="flex flex-col gap-2 border border-card-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          role="status"
        >
          <p className="text-sm text-muted">
            No guide matched “{query.trim()}”.
          </p>
          <button
            type="button"
            onClick={() => setQuery("")}
            className="self-start rounded-sm border border-card-border px-2.5 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel sm:self-auto"
          >
            Clear
          </button>
        </div>
      )}
    </div>
  );
}

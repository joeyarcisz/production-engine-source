"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { locationFallbackImage } from "@/lib/resource-intelligence";
import { PRIMARY_LOCATION_MARKET_FILTER_VALUE } from "@/lib/location-market-priority";
import type { LocationMapPoint } from "./LocationMap";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";

// maplibre-gl is ~800kb and browser-only; load it only when the map view opens.
const LocationMap = dynamic(() => import("./LocationMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[70vh] min-h-[520px] w-full items-center justify-center rounded-sm border border-card-border/60 bg-card text-sm text-muted">
      Loading map…
    </div>
  ),
});

/**
 * One card for one listing on the current page, already classified on the
 * server. The browser never receives a whole LocationListing row: the scrape
 * payload, the images JSON, and the description / shortDescription /
 * amenities columns all stay server-side. Handing this component the Prisma
 * row type is exactly how they used to leak.
 */
export type LocationScoutCard = {
  id: string;
  title: string;
  environment: string;
  market: string;
  budget: string;
  price: string;
  fits: string[];
  strengths: string[];
  watch: string[];
  recommendation: string;
  heroUrl: string | null;
};

/** Facet values derived across the WHOLE library, not the current page. */
export type LocationFacets = {
  markets: string[];
  environments: string[];
  fits: string[];
  budgets: string[];
  cities: string[];
  rawTypes: string[];
};

type ScoutShape = {
  query: string;
  market: string;
  environment: string;
  fit: string;
  budget: string;
  city: string;
  rawType: string;
  tier: string;
  filmOnly: boolean;
  photoOnly: boolean;
  view: "list" | "map";
};

interface LocationListingsPageClientProps {
  cards: LocationScoutCard[];
  facets: LocationFacets;
  mapPoints: LocationMapPoint[];
  /** Rows in the whole library, for the "Library" figure and empty state. */
  libraryTotal: number;
  /** Rows matching the current scout shape across the whole library. */
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** Featured cards lead page one only. */
  featuredCount: number;
  view: "list" | "map";
  preferredRegion: string | null;
  initialQuery: string;
  initialMarket: string;
  initialEnvironment: string;
  initialFit: string;
  initialBudget: string;
  initialCity: string;
  initialRawType: string;
  initialTier: string;
  initialFilmOnly: boolean;
  initialPhotoOnly: boolean;
}

/**
 * Every filter lives in the URL and is applied by the server across the whole
 * library. Filtering here would only narrow the current page, and a scout
 * shape would stop being a link a producer can send.
 */
function buildHref(pathname: string, shape: ScoutShape, page: number): string {
  const params = new URLSearchParams();
  if (page > 1) params.set("page", String(page));
  if (shape.query) params.set("q", shape.query);
  if (shape.market) params.set("market", shape.market);
  if (shape.environment) params.set("env", shape.environment);
  if (shape.fit) params.set("fit", shape.fit);
  if (shape.budget) params.set("budget", shape.budget);
  if (shape.city) params.set("city", shape.city);
  if (shape.rawType) params.set("type", shape.rawType);
  if (shape.tier) params.set("tier", shape.tier);
  if (shape.filmOnly) params.set("film", "1");
  if (shape.photoOnly) params.set("photo", "1");
  if (shape.view === "map") params.set("view", "map");
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

function selectClass(active: boolean): string {
  return active
    ? "border-steel bg-steel text-black"
    : "border-card-border/60 bg-white/[0.025] text-muted hover:border-white/30 hover:text-steel";
}

export default function LocationListingsPageClient({
  cards,
  facets,
  mapPoints,
  libraryTotal,
  total,
  page,
  pageSize,
  totalPages,
  featuredCount,
  view,
  preferredRegion,
  initialQuery,
  initialMarket,
  initialEnvironment,
  initialFit,
  initialBudget,
  initialCity,
  initialRawType,
  initialTier,
  initialFilmOnly,
  initialPhotoOnly,
}: LocationListingsPageClientProps) {
  const router = useRouter();
  const currentPathname = usePathname();
  const pathname = currentPathname ?? "/app/locations";

  const [search, setSearch] = useState(initialQuery);

  const shape: ScoutShape = useMemo(
    () => ({
      query: initialQuery,
      market: initialMarket,
      environment: initialEnvironment,
      fit: initialFit,
      budget: initialBudget,
      city: initialCity,
      rawType: initialRawType,
      tier: initialTier,
      filmOnly: initialFilmOnly,
      photoOnly: initialPhotoOnly,
      view,
    }),
    [
      initialQuery,
      initialMarket,
      initialEnvironment,
      initialFit,
      initialBudget,
      initialCity,
      initialRawType,
      initialTier,
      initialFilmOnly,
      initialPhotoOnly,
      view,
    ],
  );

  // Any scout-shape change resets to page one: page three of the old result
  // set is not page three of the new one.
  function go(next: Partial<ScoutShape>) {
    router.replace(buildHref(pathname, { ...shape, ...next }, 1), {
      scroll: false,
    });
  }

  // Debounce the search box, then push it to the URL so the server re-queries
  // the whole library. Selects, pills and toggles push immediately.
  useEffect(() => {
    if (search === initialQuery) return;
    const handle = setTimeout(() => {
      router.replace(
        buildHref(pathname, { ...shape, query: search }, 1),
        { scroll: false },
      );
    }, 300);
    return () => clearTimeout(handle);
    // Only the typed query should re-arm the debounce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // The server remounts this component on every scout-shape change (see the
  // `key` in app/app/locations/page.tsx), so the box picks up initialQuery
  // from a link, a pasted URL, or browser Back without a sync effect.

  const hasFilters = Boolean(
    initialQuery ||
      initialMarket ||
      initialEnvironment ||
      initialFit ||
      initialBudget ||
      initialCity ||
      initialRawType ||
      initialTier ||
      initialFilmOnly ||
      initialPhotoOnly,
  );

  const clearHref = buildHref(
    pathname,
    {
      query: "",
      market: "",
      environment: "",
      fit: "",
      budget: "",
      city: "",
      rawType: "",
      tier: "",
      filmOnly: false,
      photoOnly: false,
      view,
    },
    1,
  );

  const featured = cards.slice(0, featuredCount);
  const stream = cards.slice(featuredCount);
  const showingFrom = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const showingTo = Math.min(page * pageSize, total);
  const ungeocodedCount = Math.max(0, total - mapPoints.length);

  const prevHref = page > 1 ? buildHref(pathname, shape, page - 1) : null;
  const nextHref = page < totalPages ? buildHref(pathname, shape, page + 1) : null;

  return (
    <AdminPaperPage width="wide">
      <header className="grid gap-6 border-b border-card-border/35 pb-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-end">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-3xl uppercase tracking-[0.14em] text-white">
            Locations
          </h1>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-chrome">
            Scout, compare, and shortlist locations: photos, what each one is good for, parking and power, cost, and backups.
          </p>
        </div>
        <dl className="grid grid-cols-3 gap-3 text-right">
          <div>
            <dt className="text-[10px] uppercase tracking-widest text-muted">Library</dt>
            <dd className="mt-1 font-[family-name:var(--font-heading)] text-xl text-steel tabular-nums">
              {libraryTotal.toLocaleString()}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-widest text-muted">In Scout</dt>
            <dd className="mt-1 font-[family-name:var(--font-heading)] text-xl text-amber-300 tabular-nums">
              {total.toLocaleString()}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-widest text-muted">Best Fit</dt>
            <dd className="mt-1 font-[family-name:var(--font-heading)] text-xl text-green-300 tabular-nums">
              {featured.length}
            </dd>
          </div>
        </dl>
      </header>

      <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="space-y-7">
          <div className="space-y-4 border-b border-card-border/30 pb-5">
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_180px_220px_200px]">
              <input
                aria-label="Search scout fit..."
                type="search"
                placeholder="Search scout fit..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="rounded-sm border border-card-border/70 bg-white/[0.025] px-3 py-2.5 text-sm text-steel outline-none placeholder:text-muted focus:border-steel/70"
              />
              <select
                aria-label="Filter by market"
                value={initialMarket}
                onChange={(event) => go({ market: event.target.value })}
                className="rounded-sm border border-card-border/70 bg-card px-3 py-2.5 text-sm text-steel outline-none focus:border-steel/70"
              >
                <option value="">All markets</option>
                {facets.markets.map((market) => (
                  <option key={market} value={market}>
                    {market === PRIMARY_LOCATION_MARKET_FILTER_VALUE
                      ? (preferredRegion ?? "Primary market")
                      : market}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by environment"
                value={initialEnvironment}
                onChange={(event) => go({ environment: event.target.value })}
                className="rounded-sm border border-card-border/70 bg-card px-3 py-2.5 text-sm text-steel outline-none focus:border-steel/70"
              >
                <option value="">All environments</option>
                {facets.environments.map((environment) => (
                  <option key={environment} value={environment}>
                    {environment}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by fit"
                value={initialFit}
                onChange={(event) => go({ fit: event.target.value })}
                className="rounded-sm border border-card-border/70 bg-card px-3 py-2.5 text-sm text-steel outline-none focus:border-steel/70"
              >
                <option value="">All fits</option>
                {facets.fits.map((fit) => (
                  <option key={fit} value={fit}>
                    {fit}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {["Commercial", "Creator", "Interviews", "Multicam", "Lifestyle", "Tactical"].map((fit) => (
                <button
                  key={fit}
                  type="button"
                  onClick={() => go({ fit: initialFit === fit ? "" : fit })}
                  aria-pressed={initialFit === fit}
                  className={`rounded-sm border px-3 py-1.5 text-[10px] uppercase tracking-widest transition-colors font-[family-name:var(--font-heading)] ${selectClass(initialFit === fit)}`}
                >
                  {fit}
                </button>
              ))}
              <div className="ml-auto flex items-center gap-3">
                {hasFilters && (
                  <Link
                    href={clearHref}
                    scroll={false}
                    className="text-[10px] uppercase tracking-widest text-muted underline-offset-4 hover:text-steel hover:underline font-[family-name:var(--font-heading)]"
                  >
                    Clear scout
                  </Link>
                )}
                <div className="inline-flex overflow-hidden rounded-sm border border-card-border/70">
                  {(["list", "map"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => go({ view: mode })}
                      aria-pressed={view === mode}
                      className={`px-3 py-1.5 text-[10px] uppercase tracking-widest transition-colors font-[family-name:var(--font-heading)] ${
                        view === mode ? "bg-steel text-black" : "bg-transparent text-muted hover:text-steel"
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {view === "map" ? (
            <div className="space-y-3">
              {/* Points cover every match across the library, not just this page. */}
              <LocationMap points={mapPoints} />
              <p className="text-xs text-muted">
                {mapPoints.length.toLocaleString()} mapped
                {ungeocodedCount > 0
                  ? ` · ${ungeocodedCount.toLocaleString()} match${ungeocodedCount === 1 ? "" : "es"} not geocoded yet`
                  : ""}
              </p>
            </div>
          ) : (
            <>
              {cards.length === 0 ? (
                <EmptyScoutState total={libraryTotal} />
              ) : (
                featured.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex items-end justify-between gap-4">
                      <div>
                        <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                          Featured / Shortlisted / Best Match
                        </p>
                        <h2 className="mt-2 font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
                          Scout Candidates
                        </h2>
                      </div>
                      <p className="text-right text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        {total.toLocaleString()} fit match{total === 1 ? "" : "es"}
                      </p>
                    </div>
                    <div className="grid gap-4 lg:grid-cols-3">
                      {featured.map((card, index) => (
                        <FeaturedLocation key={card.id} card={card} rank={index + 1} />
                      ))}
                    </div>
                  </section>
                )
              )}

              {stream.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-end justify-between gap-4 border-b border-card-border/30 pb-3">
                    <div>
                      <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        Scouting Stream
                      </p>
                      <h2 className="mt-2 font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
                        Fit Review
                      </h2>
                    </div>
                    <p className="text-right text-xs text-muted">
                      Showing {showingFrom.toLocaleString()}-{showingTo.toLocaleString()} of {total.toLocaleString()}
                    </p>
                  </div>
                  <div className="grid gap-3">
                    {stream.map((card) => (
                      <ScoutRow key={card.id} card={card} />
                    ))}
                  </div>
                </section>
              )}

              {/* Pagination */}
              <div className="flex items-center justify-between">
                <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
                  {total === 0
                    ? "no results"
                    : `page ${page} of ${totalPages} · ${total.toLocaleString()} match${total === 1 ? "" : "es"}`}
                </span>
                <div className="flex items-center gap-3">
                  {prevHref ? (
                    <Link
                      href={prevHref}
                      scroll={false}
                      className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
                    >
                      ← Prev
                    </Link>
                  ) : (
                    <span className="text-[10px] uppercase tracking-widest paper-inert font-[family-name:var(--font-heading)]">
                      ← Prev
                    </span>
                  )}
                  {nextHref ? (
                    <Link
                      href={nextHref}
                      scroll={false}
                      className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
                    >
                      Next →
                    </Link>
                  ) : (
                    <span className="text-[10px] uppercase tracking-widest paper-inert font-[family-name:var(--font-heading)]">
                      Next →
                    </span>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        <aside className="space-y-6 xl:sticky xl:top-6 xl:self-start">
          <section className="border-y border-card-border/35 py-5">
            <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Scout Operations
            </p>
            <div className="mt-4 space-y-4">
              <OperationLine title="Shortlist" detail="Move best matches into the creative scout packet before client selects." tone="text-green-300" />
              <OperationLine title="Permit Path" detail="Flag permit-heavy, address-approximate, and quote-required locations before holds." tone="text-amber-300" />
              <OperationLine title="Backup Scout" detail="Keep one cheaper, one easier-load-in, and one weather-safe option visible." tone="text-steel" />
            </div>
          </section>

          <details className="border-y border-card-border/35 py-5">
            <summary className="cursor-pointer list-none text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel font-[family-name:var(--font-heading)]">
              Advanced Scout Filters
            </summary>
            <div className="mt-4 space-y-3">
              <select
                aria-label="Filter by city"
                value={initialCity}
                onChange={(event) => go({ city: event.target.value })}
                className="w-full rounded-sm border border-card-border/70 bg-card px-3 py-2 text-sm text-steel outline-none focus:border-steel/70"
              >
                <option value="">All cities</option>
                {facets.cities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by budget range"
                value={initialBudget}
                onChange={(event) => go({ budget: event.target.value })}
                className="w-full rounded-sm border border-card-border/70 bg-card px-3 py-2 text-sm text-steel outline-none focus:border-steel/70"
              >
                <option value="">All budget ranges</option>
                {facets.budgets.map((budget) => (
                  <option key={budget} value={budget}>
                    {budget}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by source"
                value={initialTier}
                onChange={(event) => go({ tier: event.target.value })}
                className="w-full rounded-sm border border-card-border/70 bg-card px-3 py-2 text-sm text-steel outline-none focus:border-steel/70"
              >
                <option value="">All sources</option>
                <option value="1">Vetted local</option>
                <option value="2">Regional</option>
                <option value="3">National</option>
              </select>
              <select
                aria-label="Filter by internal type"
                value={initialRawType}
                onChange={(event) => go({ rawType: event.target.value })}
                className="w-full rounded-sm border border-card-border/70 bg-card px-3 py-2 text-sm text-steel outline-none focus:border-steel/70"
              >
                <option value="">Internal type hidden</option>
                {facets.rawTypes.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
              <label className="flex items-center justify-between gap-3 text-xs text-muted">
                <span>Commercial film confirmed</span>
                <input
                  type="checkbox"
                  checked={initialFilmOnly}
                  onChange={(event) => go({ filmOnly: event.target.checked })}
                  className="accent-steel"
                />
              </label>
              <label className="flex items-center justify-between gap-3 text-xs text-muted">
                <span>Commercial photo confirmed</span>
                <input
                  type="checkbox"
                  checked={initialPhotoOnly}
                  onChange={(event) => go({ photoOnly: event.target.checked })}
                  className="accent-steel"
                />
              </label>
            </div>
          </details>

          <section className="border-y border-card-border/35 py-5">
            <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Location Types
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {facets.environments.slice(0, 12).map((environment) => (
                <button
                  key={environment}
                  type="button"
                  onClick={() =>
                    go({
                      environment:
                        initialEnvironment === environment ? "" : environment,
                    })
                  }
                  className={`rounded-sm border px-2 py-1 text-[10px] uppercase tracking-widest transition-colors font-[family-name:var(--font-heading)] ${selectClass(initialEnvironment === environment)}`}
                  aria-pressed={initialEnvironment === environment}
                >
                  {environment}
                </button>
              ))}
            </div>
          </section>
        </aside>
      </section>
    </AdminPaperPage>
  );
}

function FeaturedLocation({ card, rank }: { card: LocationScoutCard; rank: number }) {
  return (
    <Link
      href={`/app/locations/${encodeURIComponent(card.id)}`}
      className="group overflow-hidden rounded-sm border border-card-border/45 bg-white/[0.025] transition-colors hover:border-white/30"
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={card.heroUrl ?? locationFallbackImage(card.id)}
          alt={card.title}
          decoding="async"
          className="h-full w-full object-cover opacity-85 transition-transform duration-500 group-hover:scale-[1.03]"
        />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/55 to-transparent p-4">
          <p className="text-[10px] uppercase tracking-widest text-amber-200 font-[family-name:var(--font-heading)]">
            Best match {rank}
          </p>
          <h3 className="mt-1 line-clamp-2 text-lg font-medium leading-tight text-white">
            {card.title}
            <ExampleRecordTag recordId={card.id} />
          </h3>
        </div>
      </div>
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap gap-2">
          <Chip>{card.environment}</Chip>
          <Chip>{card.market}</Chip>
          <Chip>{card.price}</Chip>
        </div>
        <p className="text-sm leading-relaxed text-chrome">{card.recommendation}</p>
        <SignalBlock label="Good For" items={card.fits.slice(0, 3)} />
        <SignalBlock label="Strong" items={card.strengths.slice(0, 3)} />
        <SignalBlock label="Watch" items={card.watch.slice(0, 2)} tone="text-amber-300" />
      </div>
    </Link>
  );
}

function ScoutRow({ card }: { card: LocationScoutCard }) {
  return (
    <Link
      href={`/app/locations/${encodeURIComponent(card.id)}`}
      className="group grid gap-4 rounded-sm border border-card-border/35 bg-white/[0.015] p-3 transition-colors hover:border-white/25 md:grid-cols-[180px_minmax(0,1fr)_220px]"
    >
      <div className="aspect-[16/10] overflow-hidden rounded-sm bg-card md:aspect-[4/3]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={card.heroUrl ?? locationFallbackImage(card.id)}
          alt={card.title}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover opacity-80 transition-transform duration-500 group-hover:scale-[1.03]"
        />
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap gap-2">
          <Chip>{card.environment}</Chip>
          <Chip>{card.budget}</Chip>
        </div>
        <h3 className="mt-3 text-base font-medium text-steel group-hover:text-white">
          {card.title}
          <ExampleRecordTag recordId={card.id} />
        </h3>
        <p className="mt-1 text-xs uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          {card.market} / {card.price}
        </p>
        <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-chrome">{card.recommendation}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3 md:grid-cols-1">
        <SignalBlock label="Good For" items={card.fits.slice(0, 2)} />
        <SignalBlock label="Strong" items={card.strengths.slice(0, 2)} />
        <SignalBlock label="Watch" items={card.watch.slice(0, 1)} tone="text-amber-300" />
      </div>
    </Link>
  );
}

function SignalBlock({ label, items, tone = "text-steel" }: { label: string; items: string[]; tone?: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">{label}</p>
      <div className="mt-1 space-y-1">
        {items.map((item) => (
          <p key={item} className={`text-xs leading-relaxed ${tone}`}>
            {item}
          </p>
        ))}
      </div>
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-sm border border-card-border/45 bg-black/35 px-2 py-1 text-[10px] uppercase tracking-widest text-chrome font-[family-name:var(--font-heading)]">
      {children}
    </span>
  );
}

function OperationLine({ title, detail, tone }: { title: string; detail: string; tone: string }) {
  return (
    <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-3 border-l border-card-border/40 pl-3">
      <p className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${tone}`}>{title}</p>
      <p className="text-xs leading-relaxed text-muted">{detail}</p>
    </div>
  );
}

function EmptyScoutState({ total }: { total: number }) {
  return (
    <div className="border-y border-card-border/35 py-10">
      <p className="font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
        No scout candidates match this production shape.
      </p>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
        The location library still has {total.toLocaleString()} records available. Clear the current scout shape or start a backup path with a broader market, environment, or fit.
      </p>
    </div>
  );
}

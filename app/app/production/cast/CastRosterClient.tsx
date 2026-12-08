"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import TierBadge from "@/components/admin/production/TierBadge";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import {
  INFLUENCER_TIER_CONFIG,
  SOCIAL_PLATFORM_CONFIG,
  UNION_STATUS_CONFIG,
} from "@/lib/cast-types";

export interface CastMemberRow {
  id: string;
  name: string;
  photoUrl: string | null;
  instagramHandle: string | null;
  tiktokHandle: string | null;
  youtubeHandle: string | null;
  xHandle: string | null;
  primaryPlatform: string | null;
  followerCount: number | null;
  influencerTier: string;
  unionStatus: string;
  deletedAt: string | null;
  _count: { projectCasts: number };
}

function formatFollowers(count: number | null): string {
  if (!count) return "";
  if (count >= 1_000_000)
    return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(0)}K`;
  return String(count);
}

function platformShortLabel(platform: string | null): string {
  switch (platform) {
    case "INSTAGRAM":
      return "IG";
    case "TIKTOK":
      return "TT";
    case "YOUTUBE":
      return "YT";
    case "X":
      return "X";
    case "LINKEDIN":
      return "LI";
    default:
      return "";
  }
}

function getHandle(member: CastMemberRow): string | null {
  if (member.instagramHandle) return `@${member.instagramHandle}`;
  if (member.tiktokHandle) return `@${member.tiktokHandle}`;
  if (member.youtubeHandle) return `@${member.youtubeHandle}`;
  if (member.xHandle) return `@${member.xHandle}`;
  return null;
}

function nameHash(name: string): string {
  // Deterministic color from name for avatar fallback
  const colors = [
    "#4CAF50",
    "#2196F3",
    "#F5A623",
    "#9C27B0",
    "#FF5722",
    "#00BCD4",
    "#607D8B",
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) & 0xffff;
  }
  return colors[hash % colors.length];
}

interface CastRosterClientProps {
  /**
   * Field producers don't get a network view (admin-tier capability), so
   * we hide the Network tab entirely for them. The server page also enforces
   * this, so a manual ?scope=network URL still resolves to "mine".
   */
  hideNetworkTab: boolean;
  /** One server-filtered, server-paginated page of the roster. */
  cast: CastMemberRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  initialQuery: string;
  initialTier: string;
  initialPlatform: string;
  initialUnion: string;
  initialArchived: boolean;
  scope: "mine" | "network";
}

/**
 * Every filter lives in the URL and is applied by the server across the whole
 * roster. Filtering here would only narrow the current page, which is what the
 * pre-pagination version did.
 */
function buildHref(opts: {
  pathname: string;
  page: number;
  query: string;
  tier: string;
  platform: string;
  union: string;
  archived: boolean;
  scope: "mine" | "network";
}): string {
  const params = new URLSearchParams();
  if (opts.page > 1) params.set("page", String(opts.page));
  if (opts.query) params.set("q", opts.query);
  if (opts.tier) params.set("tier", opts.tier);
  if (opts.platform) params.set("platform", opts.platform);
  if (opts.union) params.set("union", opts.union);
  if (opts.archived) params.set("archived", "1");
  if (opts.scope === "network") params.set("scope", "network");
  const qs = params.toString();
  return qs ? `${opts.pathname}?${qs}` : opts.pathname;
}

export default function CastRosterClient({
  hideNetworkTab,
  cast,
  total,
  page,
  pageSize,
  totalPages,
  initialQuery,
  initialTier,
  initialPlatform,
  initialUnion,
  initialArchived,
  scope,
}: CastRosterClientProps) {
  const router = useRouter();
  const currentPathname = usePathname();
  const pathname = currentPathname ?? "/app/production/cast";

  const [search, setSearch] = useState(initialQuery);

  const filterState = {
    pathname,
    query: initialQuery,
    tier: initialTier,
    platform: initialPlatform,
    union: initialUnion,
    archived: initialArchived,
    scope,
  };

  function go(next: Partial<Omit<typeof filterState, "pathname">>) {
    // Any filter change resets to page 1: page 3 of the old result set is not
    // page 3 of the new one.
    router.replace(buildHref({ ...filterState, ...next, page: 1 }), {
      scroll: false,
    });
  }

  // Debounce the search box, then push it to the URL so the server re-queries
  // the whole roster. Selects and toggles push immediately: discrete clicks.
  useEffect(() => {
    if (search === initialQuery) return;
    const handle = setTimeout(() => {
      router.replace(
        buildHref({ ...filterState, query: search, page: 1 }),
        { scroll: false },
      );
    }, 300);
    return () => clearTimeout(handle);
    // Only the typed query should re-arm the debounce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // The server remounts this component on every filter change (see the `key`
  // in app/app/production/cast/page.tsx), so the box picks up initialQuery
  // from a link, a pasted URL, or browser Back without a sync effect.

  const showingFrom = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const showingTo = Math.min(page * pageSize, total);

  const prevHref = useMemo(
    () => (page > 1 ? buildHref({ ...filterState, page: page - 1 }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page, pathname, initialQuery, initialTier, initialPlatform, initialUnion, initialArchived, scope],
  );
  const nextHref = useMemo(
    () =>
      page < totalPages ? buildHref({ ...filterState, page: page + 1 }) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page, totalPages, pathname, initialQuery, initialTier, initialPlatform, initialUnion, initialArchived, scope],
  );

  const hasFilters =
    Boolean(initialQuery || initialTier || initialPlatform || initialUnion) ||
    initialArchived;

  const inputClasses =
    "bg-black/60 border border-card-border text-white text-sm px-4 py-2.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const selectClasses =
    "bg-black/60 border border-card-border text-white text-sm px-4 py-2.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";

  return (
    <AdminPaperPage>
      <AdminPaperHeader
        title="Cast & Talent"
        meta={total}
        action={
          <>
            <Link
              href="/app/production/cast/pipeline"
              className="text-[10px] uppercase tracking-widest text-muted hover:text-steel transition-colors font-[family-name:var(--font-heading)]"
            >
              Pipeline →
            </Link>
            <Link
              href="/app/production/cast/new"
              className="text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-1.5 rounded hover:bg-white transition-colors font-[family-name:var(--font-heading)]"
            >
              + New
            </Link>
          </>
        }
      />

      {/* Scope tabs: switches between this tenant's own cast and the
          shared network of cast published by other tenants. Hidden for
          field producers. */}
      {!hideNetworkTab && (
        <div className="flex border-b border-card-border -mx-4 sm:-mx-6 px-4 sm:px-6">
          <ScopeTab
            label="My cast"
            active={scope === "mine"}
            onClick={() => go({ scope: "mine" })}
          />
          <ScopeTab
            label="Network"
            active={scope === "network"}
            onClick={() => go({ scope: "network" })}
          />
        </div>
      )}

      {/* Filter bar */}
      <div className="flex flex-col sm:flex-row flex-wrap gap-3">
        <input
          aria-label="Search by name or handle..."
          type="text"
          placeholder="Search by name or handle..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`${inputClasses} flex-1 min-w-[180px]`}
        />
        <select
          aria-label="Filter by tier"
          value={initialTier}
          onChange={(e) => go({ tier: e.target.value })}
          className={`${selectClasses} sm:w-40`}
        >
          <option value="">All Tiers</option>
          {INFLUENCER_TIER_CONFIG.filter(
            (t) => t.value !== "NOT_APPLICABLE",
          ).map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by platform"
          value={initialPlatform}
          onChange={(e) => go({ platform: e.target.value })}
          className={`${selectClasses} sm:w-40`}
        >
          <option value="">All Platforms</option>
          {SOCIAL_PLATFORM_CONFIG.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by union status"
          value={initialUnion}
          onChange={(e) => go({ union: e.target.value })}
          className={`${selectClasses} sm:w-44`}
        >
          <option value="">All Union Status</option>
          {UNION_STATUS_CONFIG.map((u) => (
            <option key={u.value} value={u.value}>
              {u.label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-muted text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={initialArchived}
            onChange={(e) => go({ archived: e.target.checked })}
            className="accent-steel"
          />
          Archived
        </label>
      </div>

      {/* Card grid: one server-filtered page of the roster. */}
      {cast.length === 0 ? (
        // A filtered roster that reads "nobody is here" is a different
        // sentence from a workspace with no cast in it. Only the second one
        // needs teaching; the first needs the filter cleared.
        hasFilters ? (
          <div className="p-8 text-center">
            <p className="text-muted text-sm">
              No cast members match these filters.
            </p>
          </div>
        ) : (
          <div className="p-8">
            <EmptyState
              title="No cast members yet."
              detail="The roster is your own list of talent, held across projects rather than on one job: name, agency, union status, sizes, socials, and the releases you hold. Add a person once here, then book them onto a project's Cast tab and onto talent call sheets."
              action={{
                label: "Add a cast member",
                href: "/app/production/cast/new",
              }}
            />
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {cast.map((member) => {
            const handle = getHandle(member);
            const platLabel = platformShortLabel(member.primaryPlatform);
            const followersFormatted = formatFollowers(member.followerCount);
            const avatarColor = nameHash(member.name);
            const initial = member.name.charAt(0).toUpperCase();

            return (
              <Link
                key={member.id}
                href={`/app/production/cast/${member.id}`}
                className="dashboard-card block hover:border-steel/40 transition-colors"
              >
                <div className="dashboard-card-body flex items-start gap-3">
                  {/* Avatar */}
                  <div className="flex-shrink-0">
                    {member.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={member.photoUrl}
                        alt={member.name}
                        loading="lazy"
                        decoding="async"
                        width={48}
                        height={48}
                        className="w-12 h-12 rounded-full object-cover"
                      />
                    ) : (
                      <div
                        className="w-12 h-12 rounded-full flex items-center justify-center text-lg font-bold text-white font-[family-name:var(--font-heading)]"
                        style={{ backgroundColor: avatarColor }}
                      >
                        {initial}
                      </div>
                    )}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-white text-sm font-semibold font-[family-name:var(--font-heading)] truncate">
                        {member.name}
                      </span>
                      <ExampleRecordTag recordId={member.id} />
                      <TierBadge tier={member.influencerTier} />
                    </div>

                    {handle && (
                      <p className="text-chrome text-xs mt-0.5 truncate">
                        {handle}
                      </p>
                    )}

                    <div className="flex items-center gap-3 mt-2 flex-wrap">
                      {platLabel && followersFormatted && (
                        <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
                          {platLabel} {followersFormatted}
                        </span>
                      )}
                      <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
                        {member._count.projectCasts}{" "}
                        {member._count.projectCasts === 1
                          ? "project"
                          : "projects"}
                      </span>
                    </div>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      <div className="flex items-center justify-between">
        <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
          {total === 0
            ? "no results"
            : `${showingFrom}-${showingTo} of ${total} · page ${page} of ${totalPages}`}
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
    </AdminPaperPage>
  );
}

function ScopeTab({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        "text-[11px] uppercase tracking-widest font-[family-name:var(--font-heading)] px-4 py-3 -mb-px border-b-2 transition-colors " +
        (active
          ? "border-steel text-white"
          : "border-transparent text-muted hover:text-chrome")
      }
    >
      {label}
    </button>
  );
}


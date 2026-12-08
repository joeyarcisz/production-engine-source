"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import Image from "next/image";
import TierBadge from "@/components/admin/production/TierBadge";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError } from "@/lib/safe-error";
import { useDialogA11y } from "@/lib/use-dialog-a11y";
import { useJevSearch } from "@/lib/search/use-jev-search";

export interface CastMemberOption {
  id: string;
  name: string;
  instagramHandle: string | null;
  tiktokHandle: string | null;
  influencerTier: string;
  followerCount: number | null;
  photoUrl: string | null;
}

interface CastSelectorProps {
  onSelect?: (castMember: CastMemberOption) => void;
  onSelectMultiple?: (castMembers: CastMemberOption[]) => void;
  excludeIds?: string[];
  onClose: () => void;
}

function formatFollowers(count: number | null): string {
  if (!count) return "";
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(0)}K`;
  return count.toString();
}

function Avatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  if (photoUrl) {
    return (
      <Image
        src={photoUrl}
        alt={name}
        width={32}
        height={32}
        unoptimized
        className="w-8 h-8 rounded-full object-cover shrink-0"
      />
    );
  }
  return (
    <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center shrink-0">
      <span className="text-xs text-muted font-[family-name:var(--font-heading)] uppercase">
        {name.charAt(0)}
      </span>
    </div>
  );
}

export default function CastSelector({
  onSelect,
  onSelectMultiple,
  excludeIds = [],
  onClose,
}: CastSelectorProps) {
  const [castMembers, setCastMembers] = useState<CastMemberOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const isMultiMode = !!onSelectMultiple;
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(dialogRef, onClose);

  // A picker that lists nothing reads as "you have no cast", which is the
  // onboarding truth for a new tenant and a lie for everyone else. The 500
  // branch was silent too: only the throw reached the catch.
  const fetchCast = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/production/cast");
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Cast members could not be loaded."),
        );
      }
      setCastMembers(await res.json());
    } catch (error) {
      setLoadError(loadFailureMessage(error, "cast members"));
    } finally {
      setLoading(false);
    }
  }, []);

  // Deferred one microtask, not called straight from the effect body.
  // react-hooks/set-state-in-effect resolves a zero-dependency useCallback and
  // inlines it, so a plain `void fetchCast()` reads as a synchronous setState
  // inside the effect and fails `npm run lint`. Handing fetchCast to a promise
  // callback is the shape the rule sanctions, and the mount render finishes
  // before any of this state lands.
  useEffect(() => {
    void Promise.resolve().then(fetchCast);
  }, [fetchCast]);

  const searchResults = useJevSearch(
    search,
    castMembers.map((member) => ({ id: member.id, title: member.name })),
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return searchResults.filter(
      castMembers,
      (member) => member.id,
      (member) => {
        const primaryHandle = member.instagramHandle ?? member.tiktokHandle ?? "";
        return !q || member.name.toLowerCase().includes(q) || primaryHandle.toLowerCase().includes(q);
      },
    );
  }, [castMembers, search, searchResults]);

  function toggleSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function handleAddSelected() {
    if (!onSelectMultiple) return;
    const items = castMembers.filter((c) => selectedIds.has(c.id));
    onSelectMultiple(items);
    setSelectedIds(new Set());
    onClose();
  }

  function handleRowClick(member: CastMemberOption) {
    if (excludeIds.includes(member.id)) return;
    if (isMultiMode) {
      toggleSelected(member.id);
    } else if (onSelect) {
      onSelect(member);
      onClose();
    }
  }

  const selectedCount = selectedIds.size;
  const primaryHandle = (m: CastMemberOption) =>
    m.instagramHandle ?? m.tiktokHandle ?? null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cast-selector-title"
        className="relative w-full max-w-2xl max-h-[80vh] bg-card border border-card-border rounded-lg flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-card-border flex items-center justify-between">
          <h3
            id="cast-selector-title"
            className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]"
          >
            {isMultiMode ? "Select Cast Members" : "Select Cast Member"}
          </h3>
          <button
            onClick={onClose}
            className="text-muted hover:text-white transition-colors text-lg leading-none"
            aria-label="Close cast selector"
          >
            &times;
          </button>
        </div>

        {/* Search */}
        <div className="px-4 py-3 border-b border-card-border">
          <input aria-label="Search by name or handle..."
            type="text"
            placeholder="Search by name or handle..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
            autoFocus
          />
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="px-4 py-8 text-center text-muted text-sm">
              Loading cast...
            </div>
          ) : loadError ? (
            <LoadFailureNotice
              compact
              what="cast members"
              detail={loadError}
              onRetry={() => void fetchCast()}
              className="px-4 py-6"
            />
          ) : filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-muted text-sm">
              No cast members found
            </div>
          ) : (
            <div className="divide-y divide-card-border/50">
              {filtered.map((member) => {
                const isExcluded = excludeIds.includes(member.id);
                const isChecked = selectedIds.has(member.id);
                const handle = primaryHandle(member);

                return (
                  <div
                    key={member.id}
                    role="button"
                    tabIndex={isExcluded ? -1 : 0}
                    aria-disabled={isExcluded || undefined}
                    onClick={() => handleRowClick(member)}
                    onKeyDown={(e) => {
                      // Only act when the row itself is focused, not a nested
                      // control (the multi-select checkbox handles its own keys).
                      if (e.target !== e.currentTarget || isExcluded) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleRowClick(member);
                      }
                    }}
                    className={[
                      "w-full px-4 py-3 flex items-center gap-3 text-left transition-colors",
                      "focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60",
                      isExcluded
                        ? "opacity-40 cursor-not-allowed"
                        : "hover:bg-white/5 cursor-pointer",
                    ].join(" ")}
                  >
                    {/* Checkbox: only shown in multi-select mode */}
                    {isMultiMode && (
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={isExcluded}
                        onChange={() => {
                          if (!isExcluded) toggleSelected(member.id);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="shrink-0 accent-steel w-4 h-4 cursor-pointer disabled:cursor-not-allowed"
                      />
                    )}

                    {/* Avatar */}
                    <Avatar name={member.name} photoUrl={member.photoUrl} />

                    {/* Name + Handle */}
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-white">{member.name}</div>
                      <div className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        {isExcluded ? (
                          <span className="text-muted/60">Already assigned</span>
                        ) : handle ? (
                          `@${handle}`
                        ) : (
                          "No handle"
                        )}
                      </div>
                    </div>

                    {/* Tier Badge */}
                    {!isExcluded && (
                      <div className="shrink-0">
                        <TierBadge tier={member.influencerTier} />
                      </div>
                    )}

                    {/* Follower Count */}
                    {member.followerCount != null && !isExcluded && (
                      <div className="text-sm text-steel shrink-0 hidden sm:block">
                        {formatFollowers(member.followerCount)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer: only shown in multi-select mode */}
        {isMultiMode && (
          <div className="px-4 py-3 border-t border-card-border flex items-center justify-between bg-card">
            <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              {selectedCount > 0
                ? `${selectedCount} selected`
                : "None selected"}
            </span>
            <button
              onClick={handleAddSelected}
              disabled={selectedCount === 0}
              className="px-4 py-2 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] bg-steel text-black transition-opacity disabled:opacity-30 disabled:cursor-not-allowed hover:opacity-80"
            >
              Add Selected ({selectedCount})
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

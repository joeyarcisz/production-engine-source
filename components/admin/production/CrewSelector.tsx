"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError } from "@/lib/safe-error";
import { useDialogA11y } from "@/lib/use-dialog-a11y";
import { useJevSearch } from "@/lib/search/use-jev-search";

interface CrewMember {
  id: string;
  name: string;
  role: string;
  dayRate: number | null;
  kitFee?: number | null;
  phone: string | null;
  email: string | null;
}

interface SelectedCrewItem {
  id: string;
  name: string;
  role: string;
  dayRate: number | null;
  kitFee?: number | null;
  phone: string | null;
  email: string | null;
}

interface CrewSelectorProps {
  onSelect?: (crew: {
    id: string;
    name: string;
    role: string;
    dayRate: number | null;
  }) => void;
  onSelectMultiple?: (items: SelectedCrewItem[]) => void | boolean | Promise<void | boolean>;
  waitForSelection?: boolean;
  selectionError?: string | null;
  onClose: () => void;
  onAddManually?: () => void;
  excludeIds?: string[];
}

export default function CrewSelector({
  onSelect,
  onSelectMultiple,
  waitForSelection = false,
  selectionError,
  onClose,
  onAddManually,
  excludeIds = [],
}: CrewSelectorProps) {
  const [crew, setCrew] = useState<CrewMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const [roleFilter, setRoleFilter] = useState("All");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selecting, setSelecting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const selectionPending = useRef(false);

  const isMultiMode = !!onSelectMultiple;
  const dialogRef = useRef<HTMLDivElement>(null);
  const handleClose = useCallback(() => {
    if (!selectionPending.current) onClose();
  }, [onClose]);
  useDialogA11y(dialogRef, handleClose);

  // A picker that lists nothing reads as "you have no crew", which is the
  // onboarding truth for a new tenant and a lie for everyone else. The 500
  // branch was silent too: only the throw reached the catch.
  const fetchCrew = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/people/crew");
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Crew members could not be loaded."),
        );
      }
      setCrew(await res.json());
    } catch (error) {
      setLoadError(loadFailureMessage(error, "crew members"));
    } finally {
      setLoading(false);
    }
  }, []);

  // Deferred one microtask, not called straight from the effect body.
  // react-hooks/set-state-in-effect resolves a zero-dependency useCallback and
  // inlines it, so a plain `void fetchCrew()` reads as a synchronous setState
  // inside the effect and fails `npm run lint`. Handing fetchCrew to a promise
  // callback is the shape the rule sanctions, and the mount render finishes
  // before any of this state lands.
  useEffect(() => {
    void Promise.resolve().then(fetchCrew);
  }, [fetchCrew]);

  const roles = useMemo(() => {
    const roleSet = new Set(crew.map((c) => c.role));
    return Array.from(roleSet).sort();
  }, [crew]);

  const roleFiltered = useMemo(
    () => roleFilter === "All" ? crew : crew.filter((member) => member.role === roleFilter),
    [crew, roleFilter],
  );
  const searchResults = useJevSearch(
    search,
    roleFiltered.map((member) => ({ id: member.id, title: member.name, description: member.role })),
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return searchResults.filter(
      roleFiltered,
      (member) => member.id,
      (member) => !q || member.name.toLowerCase().includes(q) || member.role.toLowerCase().includes(q),
    );
  }, [roleFiltered, search, searchResults]);

  function toggleSelected(id: string) {
    if (selectionPending.current) return;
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

  async function handleAddSelected() {
    if (!onSelectMultiple || selectionPending.current || selectedIds.size === 0) return;
    const items = crew.filter((c) => selectedIds.has(c.id)).map((c) => ({
      id: c.id,
      name: c.name,
      role: c.role,
      dayRate: c.dayRate,
      // Only carry a kit fee the directory row has; legacy callers keep their exact item shape.
      ...(c.kitFee != null ? { kitFee: c.kitFee } : {}),
      phone: c.phone,
      email: c.email,
    }));
    if (!waitForSelection) {
      onSelectMultiple(items);
      setSelectedIds(new Set());
      onClose();
      return;
    }
    selectionPending.current = true;
    setSelecting(true);
    setSubmitError(null);
    try {
      const accepted = await onSelectMultiple(items);
      if (accepted === false) return;
      setSelectedIds(new Set());
      onClose();
    } catch {
      setSubmitError("The crew addition could not be confirmed. Your selection is still here.");
    } finally {
      selectionPending.current = false;
      setSelecting(false);
    }
  }

  function handleRowClick(member: CrewMember) {
    if (selectionPending.current || excludeIds.includes(member.id)) return;
    if (isMultiMode) {
      toggleSelected(member.id);
    } else if (onSelect) {
      onSelect({
        id: member.id,
        name: member.name,
        role: member.role,
        dayRate: member.dayRate,
      });
      onClose();
    }
  }

  function handleAddManually() {
    if (selectionPending.current) return;
    onClose();
    onAddManually?.();
  }

  const selectedCount = selectedIds.size;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/70" onClick={handleClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="crew-selector-title"
        className="relative w-full max-w-2xl max-h-[80vh] bg-card border border-card-border rounded-lg flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-card-border flex items-center justify-between">
          <h3
            id="crew-selector-title"
            className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]"
          >
            {isMultiMode ? "Select Crew Members" : "Select Crew Member"}
          </h3>
          <button
            onClick={handleClose}
            disabled={selecting}
            aria-label="Close crew selector"
            className="text-muted hover:text-white transition-colors text-lg leading-none"
          >
            &times;
          </button>
        </div>

        {/* Search */}
        <div className="px-4 py-3 border-b border-card-border flex flex-col sm:flex-row gap-3">
          <input ref={searchRef} aria-label="Search by name or role..."
            type="text"
            placeholder="Search by name or role..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-w-0 flex-1 bg-black/60 border border-card-border text-white text-sm px-4 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
            autoFocus
          />
          <select
            aria-label="Filter crew by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer"
          >
            <option value="All">All Roles</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        {(selectionError || submitError) && (
          <p role="alert" className="mx-4 my-3 border border-red-500/35 bg-red-500/[0.06] px-3 py-2 text-xs leading-relaxed text-red-300">
            {selectionError || submitError}
          </p>
        )}

        {/* List */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="px-4 py-8 text-center text-muted text-sm">
              Loading crew...
            </div>
          ) : loadError ? (
            <LoadFailureNotice
              compact
              what="crew members"
              detail={loadError}
              onRetry={() => void fetchCrew()}
              className="px-4 py-6"
            />
          ) : filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-muted text-sm">
              <p>{crew.length === 0 ? "No crew in your directory yet." : "No crew match these filters."}</p>
              {crew.length > 0 && (
                <button type="button" onClick={() => { setSearch(""); setRoleFilter("All"); searchRef.current?.focus(); }} className="mt-3 px-3 py-2 text-steel underline">
                  Clear filters
                </button>
              )}
              {crew.length === 0 && <p className="mt-2">{onAddManually ? "Add someone manually, or save crew in your directory to reuse them." : "Save crew in your directory to select them here."}</p>}
            </div>
          ) : (
            <div className="divide-y divide-card-border/50">
              {filtered.map((member) => {
                const isExcluded = excludeIds.includes(member.id);
                const isChecked = selectedIds.has(member.id);

                return (
                  <div
                    key={member.id}
                    role="button"
                    tabIndex={isExcluded || selecting ? -1 : 0}
                    aria-disabled={isExcluded || selecting || undefined}
                    onClick={() => handleRowClick(member)}
                    onKeyDown={(e) => {
                      // Only act when the row itself is focused, not a nested
                      // control (the multi-select checkbox handles its own keys).
                      if (e.target !== e.currentTarget || isExcluded || selecting) return;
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
                        disabled={isExcluded || selecting}
                        onChange={() => {
                          if (!isExcluded) toggleSelected(member.id);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="shrink-0 accent-steel w-4 h-4 cursor-pointer disabled:cursor-not-allowed"
                      />
                    )}

                    {/* Name + Role */}
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-white">{member.name}</div>
                      <div className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        {isExcluded ? (
                          <span className="text-muted/60">Already assigned</span>
                        ) : (
                          member.role
                        )}
                      </div>
                    </div>

                    {/* Phone */}
                    {member.phone && !isExcluded && (
                      <div className="text-xs text-muted shrink-0 hidden sm:block">
                        {member.phone}
                      </div>
                    )}

                    {/* Email */}
                    {member.email && !isExcluded && (
                      <div className="text-xs text-muted shrink-0 hidden md:block truncate max-w-[160px]">
                        {member.email}
                      </div>
                    )}

                    {/* Day Rate */}
                    {member.dayRate != null && (
                      <div className="text-sm text-steel shrink-0">
                        ${member.dayRate}/day
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {onAddManually && (
          <div className="px-4 py-2 border-t border-card-border">
            <button type="button" onClick={handleAddManually} disabled={selecting} className="py-2 text-sm text-steel hover:underline disabled:opacity-40">
              Add crew manually
            </button>
          </div>
        )}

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
              disabled={selectedCount === 0 || selecting}
              className="px-4 py-2 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] bg-steel text-black transition-opacity disabled:opacity-30 disabled:cursor-not-allowed hover:opacity-80"
            >
              {selecting ? "Adding…" : `Add Selected (${selectedCount})`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

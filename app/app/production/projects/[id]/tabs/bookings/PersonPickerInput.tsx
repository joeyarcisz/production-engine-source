"use client";

/**
 * Phase 5: searchable Person picker for the BookPerson form.
 *
 * Renders a text input plus a dropdown of matching Persons fetched
 * from /api/production/people/picker. Selecting a Person calls
 * `onSelect` with the full picker result (including the active
 * Standing rate card and the bookable projection IDs).
 *
 * Role-context chips above the input let the producer narrow the
 * picker to crew-only or cast-only. Default is "any" (both shown).
 *
 * Default state per Rule 5: closed. The dropdown opens only after
 * the producer focuses the input. Empty input shows nothing until
 * the producer types.
 */
import { useEffect, useRef, useState } from "react";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";
import PersonRoleBadges from "@/components/admin/PersonRoleBadges";

export interface PickerResult {
  /** Stable list key. Person id when linked, else `crew:<crewMemberId>`. */
  key: string;
  /** Legacy alias of personId, still read by the project-metadata search. */
  id: string | null;
  /** Null for a crew row with no Person yet; one is created at booking time. */
  personId: string | null;
  displayName: string;
  primaryEmail: string | null;
  phoneMobile: string | null;
  projectionCounts: {
    contacts: number;
    crewMembers: number;
    castMembers: number;
    talent: number;
    vendorContacts: number;
  };
  bookableAs: {
    crew: { id: string; role: string | null } | null;
    cast: { id: string; role: string | null } | null;
  };
  activeRateCard: {
    id: string;
    dayRateCents: number | null;
    halfDayRateCents: number | null;
    unit: string;
  } | null;
}

type RoleFilter = "any" | "crew" | "cast";

interface Props {
  onSelect: (person: PickerResult) => void;
  selected: PickerResult | null;
  defaultRole?: RoleFilter;
}

export default function PersonPickerInput({
  onSelect,
  selected,
  defaultRole = "any",
}: Props) {
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<RoleFilter>(defaultRole);
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<PickerResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    const myReq = ++reqRef.current;
    const params = new URLSearchParams({ q: trimmed, role });
    const url = `/api/production/people/picker?${params.toString()}`;
    const controller = new AbortController();

    (async () => {
      setLoading(true);
      setError(null);
      try {
        const r = await fetch(url, {
          credentials: "include",
          signal: controller.signal,
        });
        if (!r.ok) throw new ApiMessageError(await readApiError(r, "People search failed. Try again."));
        const data = (await r.json()) as { results: PickerResult[] };
        if (myReq !== reqRef.current) return;
        setResults(data.results);
      } catch (err) {
        if (myReq !== reqRef.current || controller.signal.aborted) return;
        setError(displayErrorMessage(err, "People search failed. Try again."));
      } finally {
        if (myReq === reqRef.current) setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [query, role, open]);

  function handleSelect(p: PickerResult) {
    onSelect(p);
    setOpen(false);
    setQuery("");
  }

  return (
    <div className="space-y-2">
      {!selected ? (
        <div className="flex items-center gap-1.5">
          <RoleChip active={role === "any"} onClick={() => setRole("any")} label="Any" />
          <RoleChip active={role === "crew"} onClick={() => setRole("crew")} label="Crew" />
          <RoleChip active={role === "cast"} onClick={() => setRole("cast")} label="Talent" />
        </div>
      ) : null}

      {selected ? (
        <div className="flex items-center justify-between gap-3 border border-steel/40 bg-steel/5 px-3 py-2 rounded-sm">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm text-white font-[family-name:var(--font-heading)] uppercase tracking-wide truncate">
                {selected.displayName}
              </span>
              <PersonRoleBadges counts={selected.projectionCounts} hideWhenEmpty />
            </div>
            {selected.primaryEmail || selected.phoneMobile ? (
              <div className="text-[12px] text-chrome truncate">
                {selected.primaryEmail ?? ""}
                {selected.primaryEmail && selected.phoneMobile ? " | " : ""}
                {selected.phoneMobile ?? ""}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => {
              onSelect({
                key: "",
                id: null,
                personId: null,
                displayName: "",
                primaryEmail: null,
                phoneMobile: null,
                projectionCounts: { contacts: 0, crewMembers: 0, castMembers: 0, talent: 0, vendorContacts: 0 },
                bookableAs: { crew: null, cast: null },
                activeRateCard: null,
              });
              setOpen(true);
            }}
            className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
          >
            Change
          </button>
        </div>
      ) : (
        <input aria-label="Search people and crew..."
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setOpen(true)}
          placeholder="Search people and crew..."
          className="w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
        />
      )}

      {open && !selected ? (
        <div className="border border-card-border bg-card rounded-sm max-h-72 overflow-y-auto">
          {loading ? (
            <div className="px-3 py-3 text-[11px] text-muted">Searching...</div>
          ) : error ? (
            <div className="px-3 py-3 text-[11px] text-red-300">{error}</div>
          ) : results.length === 0 ? (
            <div className="px-3 py-3 text-[11px] text-muted">
              {query.trim()
                ? `No matches for "${query.trim()}".`
                : "Start typing to search."}
            </div>
          ) : (
            <ul className="divide-y divide-card-border">
              {results.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    onClick={() => handleSelect(r)}
                    className="w-full text-left px-3 py-2 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13px] text-white font-[family-name:var(--font-heading)] uppercase tracking-wide truncate">
                        {r.displayName}
                      </span>
                      <PersonRoleBadges counts={r.projectionCounts} hideWhenEmpty />
                    </div>
                    <div className="text-[11px] text-chrome truncate">
                      {r.personId === null && r.bookableAs.crew?.role
                        ? `${r.bookableAs.crew.role} | `
                        : ""}
                      {r.primaryEmail ?? "no email"}
                      {r.phoneMobile ? ` | ${r.phoneMobile}` : ""}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

function RoleChip({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm font-[family-name:var(--font-heading)] transition-colors ${
        active
          ? "border-steel text-white bg-steel/10"
          : "border-card-border text-muted hover:text-chrome hover:border-chrome"
      }`}
    >
      {label}
    </button>
  );
}

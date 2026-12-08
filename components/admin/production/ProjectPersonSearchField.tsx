"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import PersonRoleBadges from "@/components/admin/PersonRoleBadges";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import type { PersonProjectionCounts } from "@/lib/production-types";

export type ProjectPersonSearchResult = {
  id: string;
  displayName: string;
  primaryEmail: string | null;
  phoneMobile: string | null;
  projectionCounts: PersonProjectionCounts;
};

interface ProjectPersonSearchFieldProps {
  id: string;
  label: string;
  value: string;
  selected?: ProjectPersonSearchResult | null;
  disabled?: boolean;
  onChange: (value: string) => void;
  onSelect: (person: ProjectPersonSearchResult) => void;
  onUnlink?: () => void;
  inputClassName: string;
  labelClassName: string;
  placeholder?: string;
  required?: boolean;
}

export default function ProjectPersonSearchField({
  id,
  label,
  value,
  selected = null,
  disabled = false,
  onChange,
  onSelect,
  onUnlink,
  inputClassName,
  labelClassName,
  placeholder,
  required = false,
}: ProjectPersonSearchFieldProps) {
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<ProjectPersonSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    const requestId = ++requestRef.current;

    if (!trimmed) {
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      const params = new URLSearchParams({ q: trimmed, scope: "all" });
      setLoading(true);
      setError(null);

      fetch(`/api/production/people/picker?${params.toString()}`, {
        credentials: "include",
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) {
            throw new ApiMessageError(
              await readApiError(
                res,
                "The search did not complete. Try again.",
              ),
            );
          }
          return (await res.json()) as { results: ProjectPersonSearchResult[] };
        })
        .then((body) => {
          if (requestId !== requestRef.current) return;
          setResults(body.results.map(normalizeSearchPerson));
        })
        .catch((err) => {
          if (requestId !== requestRef.current || controller.signal.aborted)
            return;
          setError(
            displayErrorMessage(err, "The search did not complete. Try again."),
          );
        })
        .finally(() => {
          if (requestId === requestRef.current) setLoading(false);
        });
    }, 150);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [open, query]);

  function handleInputChange(nextValue: string) {
    setQuery(nextValue);
    onChange(nextValue);
    if (!open) setOpen(true);
  }

  function handleSelect(person: ProjectPersonSearchResult) {
    onSelect(person);
    setQuery(person.displayName);
    setOpen(false);
  }

  return (
    <div className="relative">
      <label htmlFor={id} className={labelClassName}>
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={query}
        onChange={(event) => handleInputChange(event.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        disabled={disabled}
        placeholder={placeholder}
        required={required}
        autoComplete="off"
        className={inputClassName}
      />
      {selected ? (
        <div className="mt-1 flex min-h-5 items-center gap-2 text-[11px] text-chrome">
          <Link
            href={`/app/people/${selected.id}`}
            className="font-[family-name:var(--font-heading)] uppercase tracking-widest text-[#6DC3D6] transition-colors hover:text-white"
          >
            Linked
          </Link>
          <PersonRoleBadges counts={selected.projectionCounts} hideWhenEmpty />
          {onUnlink ? (
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={onUnlink}
              disabled={disabled}
              className="ml-auto font-[family-name:var(--font-heading)] uppercase tracking-widest text-muted transition-colors hover:text-white disabled:opacity-50"
            >
              Unlink
            </button>
          ) : null}
        </div>
      ) : null}
      {open && !disabled ? (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto border border-card-border bg-black shadow-[0_12px_30px_rgba(0,0,0,0.45)]">
          {!query.trim() ? (
            <div className="px-3 py-2 text-[11px] text-muted">
              Start typing to search.
            </div>
          ) : loading ? (
            <div className="px-3 py-2 text-[11px] text-muted">Searching...</div>
          ) : error ? (
            <div className="px-3 py-2 text-[11px] text-red-300">{error}</div>
          ) : results.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-muted">No matches.</div>
          ) : (
            <ul className="divide-y divide-card-border">
              {results.map((person) => (
                <li key={person.id}>
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => handleSelect(person)}
                    className="w-full px-3 py-2 text-left transition-colors hover:bg-white/[0.04]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-[family-name:var(--font-heading)] text-[12px] uppercase tracking-wide text-steel">
                        {person.displayName}
                      </span>
                      <PersonRoleBadges
                        counts={person.projectionCounts}
                        hideWhenEmpty
                      />
                    </div>
                    {person.primaryEmail || person.phoneMobile ? (
                      <div className="mt-0.5 truncate text-[11px] text-chrome">
                        {[person.primaryEmail, person.phoneMobile]
                          .filter(Boolean)
                          .join(" | ")}
                      </div>
                    ) : null}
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

function normalizeSearchPerson(
  person: ProjectPersonSearchResult,
): ProjectPersonSearchResult {
  return {
    ...person,
    projectionCounts: normalizeProjectionCounts(person.projectionCounts),
  };
}

function normalizeProjectionCounts(
  counts: Partial<PersonProjectionCounts> | undefined,
): PersonProjectionCounts {
  return {
    contacts: counts?.contacts ?? 0,
    crewMembers: counts?.crewMembers ?? 0,
    castMembers: counts?.castMembers ?? 0,
    talent: counts?.talent ?? 0,
    vendorContacts: counts?.vendorContacts ?? 0,
  };
}

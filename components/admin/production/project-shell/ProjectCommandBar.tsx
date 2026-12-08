"use client";

/**
 * Universal search + dropdown nav for the per-project shell.
 * Phase 1 redesign: replaces the legacy mode bar + tab strip + phase route
 * links with a single command-bar input. Type to filter project
 * destinations, ⌘K from anywhere to focus.
 *
 * Locked spec: `mockups/project-nav-redesign-PHASE1-locked-2026-05-16.html`.
 * Destination registry: `lib/project-nav.ts`.
 */

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { requestProjectNavigation } from "@/lib/treatment-navigation";
import {
  destinationHref,
  filterDestinations,
  groupedDestinations,
  resolveDestinationFromUrl,
  visibleProjectDestinations,
  type ProjectNavDestination,
} from "@/lib/project-nav";
import { useJevSearch } from "@/lib/search/use-jev-search";

interface ProjectCommandBarProps {
  projectId: string;
  isClosed?: boolean;
  /** The destination key currently rendered. Used to highlight the active row. */
  currentKey?: string;
}

export default function ProjectCommandBar({ projectId, currentKey, isClosed = false }: ProjectCommandBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Explicit prop wins. When unset (the layout-driven path), derive from
  // the URL so the dropdown still highlights the right row.
  const activeKey = currentKey ?? resolveDestinationFromUrl(pathname ?? "", searchParams?.toString())?.key;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [keyedIndex, setKeyedIndex] = useState(-1);

  // Stable id roots for combobox/listbox/option ARIA wiring. useId() keeps
  // multiple ProjectCommandBars on a page from colliding.
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const optionId = (idx: number) => `${baseId}-option-${idx}`;
  const groupLabelId = (group: string) =>
    `${baseId}-group-${group.replace(/\s+/g, "-").toLowerCase()}`;

  const visibleDestinations = useMemo(
    () => visibleProjectDestinations(isClosed),
    [isClosed],
  );
  const literalDestinationKeys = useMemo(
    () => new Set(filterDestinations(query, visibleDestinations).map((destination) => destination.key)),
    [query, visibleDestinations],
  );
  const searchResults = useJevSearch(
    query,
    visibleDestinations.map((destination) => ({
      id: destination.key,
      title: destination.name,
      description: destination.group,
    })),
  );
  const filtered = useMemo(
    () => searchResults.filter(
      visibleDestinations,
      (destination) => destination.key,
      (destination) => literalDestinationKeys.has(destination.key),
    ),
    [literalDestinationKeys, searchResults, visibleDestinations],
  );
  const groups = useMemo(() => groupedDestinations(filtered), [filtered]);

  // ⌘K / Ctrl+K opens and focuses the input from anywhere on the page.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const isMac = navigator.platform.toUpperCase().includes("MAC");
      if (((isMac && event.metaKey) || (!isMac && event.ctrlKey)) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
      if (event.key === "Escape") {
        setOpen(false);
        inputRef.current?.blur();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    function onClick(event: MouseEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  function navigate(dest: ProjectNavDestination) {
    requestProjectNavigation(destinationHref(dest, projectId), (href) => {
      router.push(href);
      setQuery("");
      setOpen(false);
      setKeyedIndex(-1);
    });
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setKeyedIndex((idx) => Math.min(filtered.length - 1, idx + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setKeyedIndex((idx) => Math.max(0, idx - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = filtered[Math.max(0, keyedIndex)];
      if (target) navigate(target);
    }
  }

  // Flat index for keyboard navigation across grouped panels.
  let globalIdx = -1;

  return (
    <section className="relative border-b border-card-border bg-black px-5 py-3">
      <div
        ref={wrapRef}
        className={`relative flex items-center min-w-0 border ${open ? "border-chrome" : "border-card-border"} bg-[#060606] transition-colors`}
      >
        <span className="px-3 text-muted">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-3.5 w-3.5">
            <circle cx={11} cy={11} r={7} />
            <path d="m21 21-4.3-4.3" />
          </svg>
        </span>
        <input
          ref={inputRef}
          type="text"
          autoComplete="off"
          value={query}
          placeholder="Search pages…"
          aria-label="Search this project"
          role="combobox"
          aria-controls={listboxId}
          aria-expanded={open}
          aria-autocomplete="list"
          aria-activedescendant={
            open && keyedIndex >= 0 && keyedIndex < filtered.length
              ? optionId(keyedIndex)
              : undefined
          }
          onChange={(event) => {
            setQuery(event.target.value);
            // Reset keyboard highlight when the filter changes so the first
            // result becomes the implicit target.
            setKeyedIndex(-1);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onInputKeyDown}
          className="flex-1 min-w-0 bg-transparent py-2.5 text-[13px] tracking-[0.01em] text-steel outline-none placeholder:text-muted"
        />
        <span className="mx-2 border border-card-border px-1.5 py-0.5 font-[family-name:var(--font-mono,monospace)] text-[10px] tracking-wider text-muted">
          ⌘ K
        </span>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex items-center gap-2 border-l border-card-border px-3.5 py-2.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.2em] text-chrome transition-colors hover:text-steel"
          aria-expanded={open}
        >
          {isClosed ? "Read-only pages" : "All Pages"}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={`h-2.5 w-2.5 transition-transform ${open ? "rotate-180" : ""}`}>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>

        {open ? (
          <div
            ref={panelRef}
            id={listboxId}
            role="listbox"
            aria-label="Navigate to project destination"
            className="absolute left-0 right-0 top-full z-50 max-h-[70vh] overflow-y-auto border border-card-border border-t-0 bg-[#060606] shadow-[0_24px_60px_rgba(0,0,0,.7)]"
          >
            {groups.length === 0 ? (
              <div className="px-5 py-8 text-center text-[12px] text-muted">
                No pages match &quot;<span className="text-steel">{query}</span>&quot;.
                {isClosed ? ' Try "book", "shoot", or "archive".' : ' Try "crew", "permits", or "invoices".'}
              </div>
            ) : (
              groups.map(({ group, items }) => (
                <div
                  key={group}
                  role="group"
                  aria-labelledby={groupLabelId(group)}
                  className="border-b border-card-border last:border-b-0"
                >
                  <div className="flex items-center justify-between px-4 pb-1.5 pt-3 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.22em] text-muted">
                    <span id={groupLabelId(group)}>{group}</span>
                    <span aria-hidden>{items.length}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:[grid-template-columns:repeat(auto-fill,minmax(160px,1fr))] md:[grid-template-columns:repeat(auto-fill,minmax(200px,1fr))] border-t border-card-border">
                    {items.map((dest) => {
                      globalIdx += 1;
                      const idxForThisRow = globalIdx;
                      const isActive = dest.key === activeKey;
                      const isKeyed = idxForThisRow === keyedIndex;
                      return (
                        <button
                          key={dest.key}
                          type="button"
                          role="option"
                          id={optionId(idxForThisRow)}
                          aria-selected={isKeyed}
                          aria-current={isActive ? "page" : undefined}
                          onClick={() => navigate(dest)}
                          onMouseEnter={() => setKeyedIndex(idxForThisRow)}
                          className={`flex min-h-[44px] flex-col gap-0.5 border-b border-r border-card-border px-4 py-2.5 text-left transition-colors ${
                            isKeyed
                              ? "bg-white/[0.06] outline outline-1 -outline-offset-1 outline-card-border"
                              : isActive
                                ? "bg-white/[0.04]"
                                : "hover:bg-white/[0.03]"
                          }`}
                        >
                          <span className="flex items-center gap-2 text-[13px] tracking-[0.01em] text-steel">
                            <StatusDot status={dest.status} />
                            {dest.name}
                            {isActive ? <span className="text-[10px] text-chrome">Current page</span> : null}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : null}
      </div>
      {isClosed ? (
        <p className="mt-2 text-[11px] text-muted">
          Closed project. Its pages are read-only; reopen it from{" "}
          <Link href={`/app/production/projects/${projectId}/wrap`} className="text-chrome underline underline-offset-2 hover:text-steel">
            Wrap
          </Link>{" "}
          to make changes.
        </p>
      ) : null}
    </section>
  );
}

function StatusDot({ status }: { status: ProjectNavDestination["status"] }) {
  // PR #1: the dot mirrors implementation status of the destination, not its
  // data-readiness. In a later PR the dot will reflect per-project readiness
  // (ready / caution / blocked) once the readiness payload is wired through.
  const cls =
    status === "existing"
      ? "bg-emerald-300/70"
      : status === "legacy-tab"
        ? "bg-amber-300/70"
        : "bg-muted/60";
  return <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${cls}`} aria-hidden />;
}

"use client";

import { dollarsToCents, formatCents } from "@/lib/money";
import { useState, useEffect, useRef, useCallback, type KeyboardEvent } from "react";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError } from "@/lib/safe-error";
import { useJevSearch } from "@/lib/search/use-jev-search";
import {
  CATEGORY_ORDER,
  CATEGORY_LABELS as SECTION_LABELS,
} from "@/lib/catalog-constants";

type CatalogItem = {
  id: string;
  name: string;
  department: string;
  category: string;
  rateType: string;
  baseRate: number;
  markupPercent: number;
  billRate: number;
  isOwnerLabor: boolean;
  _source?: "gear";
};

/** The dropdown shows this many rows; past it, the list says so. */
const RESULT_LIMIT = 50;

interface EstimateSearchProps {
  onSelect: (item: CatalogItem) => void;
}

export default function EstimateSearch({ onSelect }: EstimateSearchProps) {
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [showDropdown, setShowDropdown] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Two failures were invisible here. A network throw left the catalog empty,
  // so every search read "No items found" as though the tenant had no rate
  // card at all. A 500 was worse: the error body was parsed as the catalog and
  // handed to .filter(), which is not an array method the estimator survives.
  const loadCatalog = useCallback(async () => {
    setReloading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/estimates/catalog");
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The catalog could not be loaded."),
        );
      }
      const rows = (await res.json()) as CatalogItem[];
      setCatalog(Array.isArray(rows) ? rows : []);
    } catch (error) {
      setLoadError(loadFailureMessage(error, "the catalog"));
    } finally {
      setReloading(false);
    }
  }, []);

  useEffect(() => {
    // The loader owns its own in-flight and error state, so a retry can re-run it.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // One button per section the catalog actually has, in estimate order. The
  // old fixed list offered 5 of 26 sections; the rest could only be typed.
  const sections = CATEGORY_ORDER.filter((cat) =>
    catalog.some((item) => item.category === cat),
  );
  const categoryItems = categoryFilter === "All"
    ? catalog
    : catalog.filter((item) => item.category === categoryFilter);
  const searchResults = useJevSearch(
    query,
    categoryItems.map((item) => ({
      id: item.id,
      title: item.name,
      description: item.department,
    })),
  );
  const q = query.toLowerCase();
  const filtered = searchResults.filter(
    categoryItems,
    (item) => item.id,
    (item) =>
      !query.trim() ||
      item.name.toLowerCase().includes(q) ||
      item.department.toLowerCase().includes(q),
  );

  const shown = filtered.slice(0, RESULT_LIMIT);

  // The list stays open after a pick, so several lines go in without
  // searching again. Escape or a click outside closes it.
  function handleSelect(item: CatalogItem) {
    onSelect(item);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      setShowDropdown(false);
      return;
    }
    if (shown.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setShowDropdown(true);
      setActiveIndex((i) => Math.min(shown.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = shown[Math.min(activeIndex, shown.length - 1)];
      if (item) handleSelect(item);
    }
  }

  function formatRate(rate: number, rateType: string) {
    // Percent lines carry a percent, not dollars: 15 is "15%", never "$15.00".
    if (rateType.startsWith("PERCENT_OF_")) return `${rate}%`;
    if (rateType === "PER_MILE") return `$${(rate / 100).toFixed(2)}/mi`;
    const suffix = rateType === "HOUR" ? "/hr" : rateType === "DAY" ? "/day" : "";
    return `${formatCents(dollarsToCents(rate))}${suffix}`;
  }

  return (
    <div ref={wrapperRef} className="relative">
      {/* Category pills */}
      <div className="flex flex-wrap gap-1.5 mb-2">
        {["All", ...sections].map((cat) => (
          <button
            key={cat}
            onClick={() => setCategoryFilter(cat)}
            className={`text-[9px] uppercase tracking-widest px-2 py-0.5 rounded transition-colors ${
              categoryFilter === cat
                ? "bg-steel/20 text-white"
                : "text-muted hover:text-white hover:bg-white/5"
            }`}
          >
            {cat === "All" ? "All" : SECTION_LABELS[cat as keyof typeof SECTION_LABELS] || cat}
          </button>
        ))}
      </div>

      {/* Search input */}
      <div className="relative">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted"
        >
          <path d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <input aria-label="Search catalog items..."
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setShowDropdown(true);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls="estimate-catalog-results"
          aria-activedescendant={
            showDropdown && shown[activeIndex] ? `estimate-catalog-option-${activeIndex}` : undefined
          }
          onFocus={() => setShowDropdown(true)}
          placeholder="Search catalog items..."
          className="w-full bg-card border border-card-border rounded px-9 py-2 text-xs text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50"
        />
      </div>

      {/* The notice replaces the dropdown rather than sitting beside it: with
          no catalog there is nothing to search, and "No items found" under a
          failed load is a claim about the rate card that is not true. */}
      {loadError && (
        <LoadFailureNotice
          compact
          what="the catalog"
          detail={loadError}
          retrying={reloading}
          onRetry={() => void loadCatalog()}
          className="mt-2"
        />
      )}

      {/* Dropdown */}
      {!loadError && showDropdown && (query.trim() || categoryFilter !== "All") && (
        <div
          id="estimate-catalog-results"
          role="listbox"
          className="absolute z-50 top-full left-0 right-0 mt-1 max-h-72 overflow-y-auto bg-card border border-card-border rounded shadow-lg"
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-4 text-xs text-muted text-center">No items found</div>
          ) : (
            shown.map((item, index) => (
              <button
                key={item.id}
                id={`estimate-catalog-option-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => handleSelect(item)}
                className={`w-full text-left px-3 py-2 hover:bg-white/5 transition-colors flex items-center justify-between gap-2 ${
                  index === activeIndex ? "bg-white/5" : ""
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs text-white truncate flex items-center gap-1">
                    {item.isOwnerLabor && <span className="text-amber-700">&#9733;</span>}
                    {item._source === "gear" && (
                      <span className="text-[8px] uppercase tracking-widest bg-blue-500/10 text-blue-700 border border-blue-700/30 px-1 rounded shrink-0">
                        Gear
                      </span>
                    )}
                    <span className="truncate">{item.name}</span>
                  </div>
                  <div className="text-[10px] text-muted truncate">{item.department}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs text-white font-mono">{formatRate(item.billRate, item.rateType)}</div>
                </div>
              </button>
            ))
          )}
          {filtered.length > RESULT_LIMIT && (
            <div className="px-3 py-2 text-[10px] text-muted border-t border-card-border">
              Showing {RESULT_LIMIT} of {filtered.length}. Type to narrow.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

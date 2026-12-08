"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import type { RateType } from "@prisma/client";
import {
  CATEGORY_ORDER,
  CATEGORY_LABELS,
  RATE_TYPE_LABELS,
  RATE_TYPE_PLAIN_LABELS,
  PERCENT_RATE_TYPES,
  CATALOG_FIELD_HELP,
  CATALOG_FIELD_LABELS,
  formatRate,
  type CatalogFieldKey,
} from "@/lib/catalog-constants";
import {
  groupStarterRatesByCategory,
  remainingStarterRates,
  type StarterRate,
} from "@/lib/rate-catalog-starter";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";
import { formatDollars } from "@/lib/money";
import { formatMarketRateRange } from "@/lib/catalog-market-benchmarks";
// Imported from the dependency-free module rather than from lib/estimate-utils,
// which carries Prisma-facing helpers this client bundle has no business
// pulling in. Having no client-safe import was what produced a second copy.
import { catalogRateError, computeBillRate } from "@/lib/estimate-line-math";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { readApiError } from "@/lib/safe-error";
import { useJevSearch } from "@/lib/search/use-jev-search";

/**
 * Returns Response | null. The null is what forces every call site to branch;
 * a version returning the response regardless would leave them all ignoring
 * it while still looking converted.
 *
 * Plain function taking the setter rather than a hook, so the failure lives
 * in ordinary local state and fetchCatalog's effect stays legible to
 * react-hooks/set-state-in-effect.
 */
async function attemptWrite(
  report: (message: string | null) => void,
  what: string,
  run: () => Promise<Response>,
): Promise<Response | null> {
  report(null);
  try {
    const res = await run();
    if (res.ok) return res;
    report(await readApiError(res, `${what} did not save. Nothing was changed.`));
    return null;
  } catch (err) {
    console.error("[CatalogManager]", what, err);
    report(loadFailureMessage(err, what));
    return null;
  }
}

/**
 * Reads the catalog, or says why it could not.
 *
 * The catch lives here rather than in the component's fetchCatalog, because
 * fetch() can throw in the same tick the effect calls it, and a setState on
 * that path is what react-hooks/set-state-in-effect is looking for.
 */
async function readCatalog(): Promise<CatalogItem[] | string> {
  try {
    const res = await fetch("/api/estimates/catalog?includeExamples=true");
    if (!res.ok) return await readApiError(res, "The rate catalog could not be loaded.");
    const data = await res.json();
    return Array.isArray(data) ? (data as CatalogItem[]) : [];
  } catch (err) {
    console.error("[CatalogManager] readCatalog failed", err);
    return loadFailureMessage(err, "the rate catalog");
  }
}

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
  sortOrder: number;
  active: boolean;
  description: string | null;
  lowRate: number | null;
  highRate: number | null;
  regionalLowRate: number | null;
  regionalHighRate: number | null;
  nationalLowRate: number | null;
  nationalHighRate: number | null;
  benchmarkSource: string | null;
  benchmarkAsOf: string | null;
  unitLabel: string | null;
  referenceCategory: string | null;
  source: string | null;
};

type NewItem = {
  name: string;
  department: string;
  category: string;
  rateType: string;
  baseRate: string;
  markupPercent: string;
  isOwnerLabor: boolean;
  description: string;
  source: string;
  referenceCategory: string;
};

export default function CatalogManager() {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingCell, setEditingCell] = useState<{
    id: string;
    field: "baseRate" | "markupPercent";
  } | null>(null);
  const [editValue, setEditValue] = useState("");
  const [newItem, setNewItem] = useState<NewItem | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  /**
   * Four writes on this page carried the comment `// silent` where their
   * failure branch should have been. This is the rate card every estimate is
   * priced from, so a refused edit that looks like a saved one does not stop
   * at this screen: it goes out in a number to a client.
   */
  const [writeError, setWriteError] = useState<string | null>(null);
  const searchResults = useJevSearch(
    searchQuery,
    items.map((item) => ({
      id: item.id,
      title: item.name,
      description: item.description ?? item.department,
    })),
  );

  function toggleCategory(cat: string) {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  }

  function expandAll() {
    setExpandedCategories(new Set(CATEGORY_ORDER as unknown as string[]));
  }

  function collapseAll() {
    setExpandedCategories(new Set());
  }

  /**
   * A failed catalog read used to resolve to `[]`, and an empty catalog is
   * how this page decides a workspace is brand new. A production with three
   * hundred priced rates whose read 500s was shown the first-run intro and
   * the full starter list, offering to create lines it already has. Pricing
   * one from there writes a duplicate.
   *
   * So the empty case has to distinguish "nothing here" from "did not load",
   * and every first-run affordance is gated on the read having answered.
   */
  const fetchCatalog = useCallback(async () => {
    try {
      const result = await readCatalog();
      if (typeof result === "string") {
        setLoadError(result);
        return;
      }
      setItems(result);
      setLoadError(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCatalog();
  }, [fetchCatalog]);

  // Group items by department within each category, filtered by search query
  function getGroupedItems() {
    const grouped: Record<string, Record<string, CatalogItem[]>> = {};
    for (const cat of CATEGORY_ORDER) {
      grouped[cat] = {};
    }
    const q = searchQuery.trim().toLowerCase();
    const visibleItems = searchResults.filter(
      items,
      (item) => item.id,
      (item) =>
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.department.toLowerCase().includes(q),
    );
    for (const item of visibleItems) {
      if (!grouped[item.category]) grouped[item.category] = {};
      if (!grouped[item.category][item.department]) {
        grouped[item.category][item.department] = [];
      }
      grouped[item.category][item.department].push(item);
    }
    return grouped;
  }

  function startEdit(id: string, field: "baseRate" | "markupPercent", currentValue: number) {
    setEditingCell({ id, field });
    setEditValue(String(currentValue));
  }

  async function saveEdit(id: string) {
    if (!editingCell) return;
    const item = items.find((i) => i.id === id);
    if (!item) return;

    // An empty cell is not zero: Number("") is 0, which would save a blank
    // markup as none and a blank rate as free.
    const numValue = editValue.trim() === "" ? NaN : Number(editValue);
    const refused = catalogRateError(
      item.rateType,
      editingCell.field === "baseRate" ? numValue : item.baseRate,
      editingCell.field === "markupPercent" ? numValue : item.markupPercent,
    );
    if (refused) {
      // The cell stays open holding what they typed. Closing it used to put
      // the old number back with no word, which read as a saved edit.
      setWriteError(`${item.name} was not saved. ${refused}`);
      return;
    }

    const updates: Record<string, number> = {};
    updates[editingCell.field] = numValue;

    setSaving(id);
    const res = await attemptWrite(setWriteError, `The rate for ${item.name}`, () =>
      fetch(`/api/estimates/catalog/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      }),
    );
    setSaving(null);
    if (!res) {
      // Leaves the cell OPEN holding the typed number. Closing it drew the
      // old rate back in its place, which is what made a refused edit look
      // like a saved one on the numbers every estimate is priced from.
      return;
    }
    const updated = await res.json();
    setItems((prev) => prev.map((i) => (i.id === id ? updated : i)));
    setEditingCell(null);
  }

  function handleEditKeyDown(e: React.KeyboardEvent, id: string) {
    if (e.key === "Enter") {
      saveEdit(id);
    } else if (e.key === "Escape") {
      setEditingCell(null);
      setWriteError(null);
    }
  }

  async function toggleActive(item: CatalogItem) {
    setSaving(item.id);
    // A retired item that stays active keeps offering itself to every new
    // estimate, so the toggle refusing in silence is how a rate the producer
    // meant to stop using goes on being used.
    const what = item.active
      ? `Retiring ${item.name}`
      : `Bringing ${item.name} back`;
    if (item.active) {
      const res = await attemptWrite(setWriteError, what, () =>
        fetch(`/api/estimates/catalog/${item.id}`, { method: "DELETE" }),
      );
      if (res) {
        setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, active: false } : i)));
      }
    } else {
      const res = await attemptWrite(setWriteError, what, () =>
        fetch(`/api/estimates/catalog/${item.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ active: true }),
        }),
      );
      if (res) {
        const updated = await res.json();
        setItems((prev) => prev.map((i) => (i.id === item.id ? updated : i)));
      }
    }
    setSaving(null);
  }

  function startNewItem(category: string) {
    setNewItem({
      name: "",
      department: "",
      category,
      rateType: "DAY",
      baseRate: "",
      markupPercent: "0",
      isOwnerLabor: false,
      description: "",
      source: "",
      referenceCategory: "",
    });
  }

  async function saveNewItem() {
    if (!newItem || !newItem.name.trim() || !newItem.department.trim()) return;
    if (newRateError(newItem) !== null) return;
    setSaving("new");
    const res = await attemptWrite(setWriteError, `The rate for ${newItem.name.trim()}`, () =>
      fetch("/api/estimates/catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newItem.name.trim(),
          department: newItem.department.trim(),
          category: newItem.category,
          rateType: newItem.rateType,
          baseRate: Number(newItem.baseRate),
          markupPercent: Number(newItem.markupPercent),
          isOwnerLabor: newItem.isOwnerLabor,
          description: newItem.description.trim() || null,
          source: newItem.source.trim() || null,
          referenceCategory: newItem.referenceCategory || null,
        }),
      }),
    );
    setSaving(null);
    // Leaves the form open holding every field they filled in. Closing it on
    // a refusal makes them type the whole rate again.
    if (!res) return;
    const created = await res.json();
    setItems((prev) => [...prev, created]);
    setNewItem(null);
  }

  /**
   * Price one starter line. The starter list carries no amounts, so a row only
   * reaches the database once the owner types a number here: an empty or
   * non-positive entry writes nothing at all, which is what keeps an unpriced
   * line from ever reaching an estimate.
   */
  async function saveStarterRate(rate: StarterRate, rawValue: string) {
    const value = Number(rawValue);
    if (!rawValue.trim() || !Number.isFinite(value) || value <= 0) return;
    setSaving(rate.key);
    // A refused starter row used to vanish from the list as if it had been
    // priced, because the row disappears once the item exists. It does not
    // exist, so the workspace finishes onboarding with a gap it was shown no
    // reason to look for.
    const res = await attemptWrite(setWriteError, `The rate for ${rate.name}`, () =>
      fetch("/api/estimates/catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: rate.name,
          department: rate.department,
          category: rate.category,
          rateType: rate.rateType,
          baseRate: value,
          markupPercent: 0,
          isOwnerLabor: false,
        }),
      }),
    );
    setSaving(null);
    if (!res) return;
    const created = await res.json();
    setItems((prev) => [...prev, created]);
  }

  const grouped = getGroupedItems();
  // The same function the POST/PUT routes use to write `billRateCents`, so
  // this preview states the number the workspace will actually store.
  const previewBillRate =
    newItem && newItem.baseRate
      ? computeBillRate(
          Number(newItem.baseRate),
          Number(newItem.markupPercent) || 0,
          newItem.isOwnerLabor,
          newItem.rateType
        )
      : null;

  // Starter lines the workspace has not created yet. Computed from whatever
  // the catalog already holds, so a row disappears the moment it is priced.
  const starterRemaining = useMemo(
    () => remainingStarterRates(items),
    [items]
  );
  const catalogIsEmpty = items.length === 0;
  const searching = searchQuery.trim().length > 0;
  const visibleCount = CATEGORY_ORDER.reduce((sum, category) => {
    const departments = grouped[category];
    if (!departments) return sum;
    return (
      sum +
      Object.values(departments).reduce((inner, arr) => inner + arr.length, 0)
    );
  }, 0);

  return (
    <AdminPaperPage width="wide">
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-4">
          <h1 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Rate Catalog
          </h1>
          <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
            {items.filter((i) => i.active).length} active items
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
          <input aria-label="Search items..."
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search items..."
            className="bg-card border border-card-border rounded px-3 py-1.5 text-xs text-white placeholder:text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/40 w-48"
          />
          <button
            onClick={expandAll}
            className="text-[10px] uppercase tracking-widest text-muted hover:text-white transition-colors"
          >
            Expand All
          </button>
          <button
            onClick={collapseAll}
            className="text-[10px] uppercase tracking-widest text-muted hover:text-white transition-colors"
          >
            Collapse All
          </button>
          {/* The one create affordance that does not depend on a category
              already existing. Before this, the only "+ Add Item" button lived
              inside a category header, and categories were skipped when empty,
              so a new workspace had no way to add a first rate. */}
          <button
            onClick={() => startNewItem(newItem?.category ?? "CREW")}
            className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded hover:bg-white transition-colors"
          >
            + Add Rate
          </button>
        </div>
      </div>

      {writeError && (
        <p
          role="alert"
          className="border border-red-500/35 bg-red-500/[0.06] px-3 py-2 text-xs leading-relaxed text-red-300"
        >
          {writeError}
        </p>
      )}

      {loading ? (
        <div className="text-muted text-sm py-12 text-center">Loading catalog...</div>
      ) : loadError ? (
        <div className="space-y-4 py-6">
          <LoadFailureNotice
            what="the rate catalog"
            detail={loadError}
            onRetry={() => void fetchCatalog()}
          />
          <p className="max-w-xl text-xs leading-relaxed text-muted">
            Nothing was written and nothing was lost. Every rate is read on
            this one request, so until it answers there is nothing here to
            show. Adding rates is deliberately unavailable while the read is
            failing: an empty list is how this page decides a workspace is new,
            and pricing a starter line against a catalog it could not read
            writes a second copy of a rate you already have.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {newItem && (
            <NewRateForm
              newItem={newItem}
              previewBillRate={previewBillRate}
              saving={saving === "new"}
              onChange={setNewItem}
              onSave={saveNewItem}
              onCancel={() => setNewItem(null)}
            />
          )}

          {catalogIsEmpty && !searching && (
            <FirstRunIntro onAddRate={() => startNewItem("CREW")} />
          )}

          {searching && visibleCount === 0 && (
            <p className="text-muted text-sm py-6 text-center">
              No catalog items match &ldquo;{searchQuery.trim()}&rdquo;.
            </p>
          )}

          {CATEGORY_ORDER.map((category) => {
            const departments = grouped[category];
            const hasItems = departments && Object.keys(departments).length > 0;
            const isExpanded = expandedCategories.has(category);
            const totalItems = hasItems
              ? Object.values(departments).reduce((sum, arr) => sum + arr.length, 0)
              : 0;

            // A category with nothing in it stays collapsed out of the list.
            // That is fine now only because creating a rate no longer depends
            // on a category being rendered: the header's "+ Add Rate" button
            // and the starter worksheet below both work on an empty catalog.
            if (!hasItems) return null;

            return (
              <div key={category} className="border border-card-border rounded">
                {/* Collapsible category header */}
                <div
                  className="flex items-center justify-between px-4 py-2.5 cursor-pointer hover:bg-white/[0.03] transition-colors select-none"
                  onClick={() => toggleCategory(category)}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-chrome text-[10px] w-3 inline-block">
                      {isExpanded ? "▼" : "▶"}
                    </span>
                    <h2 className="text-[10px] uppercase tracking-widest text-chrome font-[family-name:var(--font-heading)]">
                      {CATEGORY_LABELS[category] || category}
                    </h2>
                    <span className="text-muted text-[9px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
                      {totalItems} {totalItems === 1 ? "item" : "items"}
                    </span>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      startNewItem(category);
                      if (!isExpanded) toggleCategory(category);
                    }}
                    className="text-[10px] uppercase tracking-widest text-muted hover:text-white transition-colors"
                  >
                    + Add Item
                  </button>
                </div>

                {/* Expanded content */}
                {isExpanded && (
                  <div className="border-t border-card-border overflow-x-auto">
                    <p className="px-3 pt-2 text-[10px] leading-snug text-muted">
                      Base rate is your cost. Bill rate is what the client pays,
                      and it is what an estimate pulls. Base rate and markup are
                      editable here; bill rate is recalculated from them.
                    </p>
                    <table className="w-full text-left">
                      <thead>
                        <tr className="border-b border-card-border text-[10px] uppercase tracking-widest text-muted">
                          <th scope="col" className="py-2 px-3 font-normal">Name</th>
                          <th scope="col" className="py-2 px-3 font-normal text-right" title={CATALOG_FIELD_HELP.baseRate}>Base Rate</th>
                          <th scope="col" className="py-2 px-3 font-normal text-right" title={CATALOG_FIELD_HELP.markupPercent}>Markup %</th>
                          <th scope="col" className="py-2 px-3 font-normal text-right">Bill Rate</th>
                          <th scope="col" className="py-2 px-3 font-normal">Type</th>
                          <th scope="col" className="py-2 px-3 font-normal text-center">Active</th>
                        </tr>
                      </thead>
                      <tbody>
                        {hasItems &&
                          Object.entries(departments)
                            .sort(([a], [b]) => a.localeCompare(b))
                            .map(([department, deptItems]) => (
                              <DepartmentSection
                                key={department}
                                department={department}
                                items={deptItems}
                                editingCell={editingCell}
                                editValue={editValue}
                                saving={saving}
                                onStartEdit={startEdit}
                                onEditValueChange={setEditValue}
                                onEditKeyDown={handleEditKeyDown}
                                onSaveEdit={saveEdit}
                                onToggleActive={toggleActive}
                              />
                            ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}

          {!searching && starterRemaining.length > 0 && (
            <StarterWorksheet
              rates={starterRemaining}
              catalogIsEmpty={catalogIsEmpty}
              saving={saving}
              onSave={saveStarterRate}
            />
          )}
        </div>
      )}
    </div>
    </AdminPaperPage>
  );
}

/**
 * First-run panel. States what is empty, why that matters for money, and the
 * two ways forward. Rendered only when the catalog holds nothing at all.
 */
function FirstRunIntro({ onAddRate }: { onAddRate: () => void }) {
  return (
    <section className="rounded border border-card-border bg-card p-6">
      <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
        Your rate catalog is empty
      </h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-chrome">
        Estimates and line items price from this catalog. Until you set rates
        here, nothing in the workspace knows what your company charges.
      </p>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
        The list below names the line items most production companies price. It
        ships with no amounts on purpose, because a wrong day rate on a
        client-facing estimate costs more than a blank one. Set a rate on the
        lines you use and skip the rest. Nothing is saved until you enter a
        number.
      </p>
      <button
        onClick={onAddRate}
        className="mt-4 inline-flex min-h-11 items-center justify-center rounded border border-card-border bg-steel px-4 py-2 text-xs uppercase tracking-widest text-[#0A0A0A] transition-colors hover:bg-white"
      >
        Add a rate of your own
      </button>
    </section>
  );
}

/**
 * The starter worksheet: one row per line item the workspace has not priced.
 *
 * Each row is a name and a blank rate box. There is no amount to mistake for a
 * real one because there is no amount, and no row reaches the database until
 * the owner types a number and saves it.
 */
function StarterWorksheet({
  rates,
  catalogIsEmpty,
  saving,
  onSave,
}: {
  rates: StarterRate[];
  catalogIsEmpty: boolean;
  saving: string | null;
  onSave: (rate: StarterRate, value: string) => void;
}) {
  const groups = groupStarterRatesByCategory(rates);
  return (
    <section className="rounded border border-card-border">
      {/* Folded by default. On an empty catalog this list is 44 suggested
          lines, so the page read "0 active items" above three screens of
          rows. The heading rides the summary, so closed it still says how
          many there are and that none of them price anything yet. */}
      <details className="card-band">
        <summary className="border-b border-card-border px-4 py-3">
          <h2 className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-chrome">
            {catalogIsEmpty ? "Standard line items" : "Not priced yet"}
          </h2>
          <p className="mt-1 text-xs text-muted">
            {rates.length} {rates.length === 1 ? "line" : "lines"} with no rate
            set. These are suggestions, not catalog items, and they are never
            used to price anything until you give one a number.
          </p>
        </summary>
      <div className="divide-y divide-card-border">
        {groups.map((group) => (
          <div key={group.category} className="px-4 py-3">
            <h3 className="mb-2 text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              {CATEGORY_LABELS[group.category] || group.category}
            </h3>
            <div className="space-y-1.5">
              {group.rates.map((rate) => (
                <StarterRow
                  key={rate.key}
                  rate={rate}
                  saving={saving === rate.key}
                  onSave={onSave}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      </details>
    </section>
  );
}

function StarterRow({
  rate,
  saving,
  onSave,
}: {
  rate: StarterRate;
  saving: boolean;
  onSave: (rate: StarterRate, value: string) => void;
}) {
  const [value, setValue] = useState("");
  const isPercent = PERCENT_RATE_TYPES.includes(rate.rateType);
  const unit = RATE_TYPE_LABELS[rate.rateType] || "";
  const canSave = value.trim() !== "" && Number(value) > 0;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {/* Full width on a phone so the name and its department never wrap into
          each other, then back to sharing the row once there is room. */}
      <span className="min-w-0 basis-full text-xs text-white sm:flex-1 sm:basis-auto">
        {rate.name}
        <span className="ml-2 whitespace-nowrap text-[10px] uppercase tracking-widest text-muted">
          {rate.department}
        </span>
      </span>
      <label className="sr-only" htmlFor={`starter-${rate.key}`}>
        Rate for {rate.name}
      </label>
      <input
        id={`starter-${rate.key}`}
        {...(isPercent ? { type: "number", inputMode: "numeric" as const } : MONEY_INPUT_PROPS)}
        min="0"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && canSave) onSave(rate, value);
        }}
        placeholder="Not set"
        className="w-24 rounded border border-dashed border-card-border bg-transparent px-2 py-1 text-right text-xs text-white placeholder:text-muted placeholder:italic focus:border-steel/50 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
      />
      <span className="w-16 text-[10px] uppercase tracking-widest text-muted">
        {isPercent ? "%" : unit}
      </span>
      <button
        onClick={() => onSave(rate, value)}
        disabled={!canSave || saving}
        className="rounded px-2 py-0.5 text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white disabled:opacity-40 disabled:hover:text-muted"
      >
        {saving ? "Saving" : "Set rate"}
      </button>
    </div>
  );
}

const NEW_RATE_LABEL_CLASSES =
  "mb-1 block text-[10px] uppercase tracking-widest text-chrome";
const NEW_RATE_HELP_CLASSES = "mt-1 text-[10px] leading-snug text-muted";

/**
 * One labelled control on the create form, with the consequence of getting it
 * wrong printed underneath. Copy comes from CATALOG_FIELD_HELP so the wording
 * lives beside the pricing rules it describes, not in this JSX.
 */
function NewRateField({
  fieldKey,
  controlId,
  children,
}: {
  fieldKey: CatalogFieldKey;
  controlId: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className={NEW_RATE_LABEL_CLASSES} htmlFor={controlId}>
        {CATALOG_FIELD_LABELS[fieldKey]}
      </label>
      {children}
      <p id={`${controlId}-help`} className={NEW_RATE_HELP_CLASSES}>
        {CATALOG_FIELD_HELP[fieldKey]}
      </p>
    </div>
  );
}

/**
 * Why the new rate cannot be saved yet, or null. A blank rate counts as
 * missing rather than zero, and a blank markup as none.
 */
function newRateError(item: NewItem): string | null {
  if (item.baseRate.trim() === "") return "Enter a rate above zero.";
  return catalogRateError(
    item.rateType,
    Number(item.baseRate),
    item.markupPercent.trim() === "" ? 0 : Number(item.markupPercent),
  );
}

/**
 * Standalone create form. It used to live inside a category's table body,
 * which is why an empty catalog had no way to add anything: every category
 * was skipped when it held no items, taking the only create form with it.
 */
function NewRateForm({
  newItem,
  previewBillRate,
  saving,
  onChange,
  onSave,
  onCancel,
}: {
  newItem: NewItem;
  previewBillRate: number | null;
  saving: boolean;
  onChange: (item: NewItem) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const rateError = newRateError(newItem);
  const showRateError = newItem.baseRate.trim() !== "" && rateError !== null;
  return (
    <section className="rounded border border-steel/40 bg-white/5 p-4">
      <h2 className="mb-3 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-chrome">
        New rate
      </h2>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <input aria-label="Item name"
          type="text"
          value={newItem.name}
          onChange={(e) => onChange({ ...newItem, name: e.target.value })}
          placeholder="Item name"
          className="bg-transparent border border-card-border rounded px-2 py-1 text-xs text-white w-full focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50"
          autoFocus
        />
        <input aria-label="Department"
          type="text"
          value={newItem.department}
          onChange={(e) => onChange({ ...newItem, department: e.target.value })}
          placeholder="Department"
          className="bg-transparent border border-card-border rounded px-2 py-1 text-xs text-muted w-full focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50"
        />
      </div>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <input aria-label="Description (optional)"
          type="text"
          value={newItem.description}
          onChange={(e) => onChange({ ...newItem, description: e.target.value })}
          placeholder="Description (optional)"
          className="bg-transparent border border-card-border rounded px-2 py-1 text-xs text-muted w-full focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50"
        />
        <input aria-label="Source (optional)"
          type="text"
          value={newItem.source}
          onChange={(e) => onChange({ ...newItem, source: e.target.value })}
          placeholder="Source (optional)"
          className="bg-transparent border border-card-border rounded px-2 py-1 text-xs text-muted w-full focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50"
        />
      </div>
      <div className="mt-3 grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className={NEW_RATE_LABEL_CLASSES} htmlFor="new-rate-category">
            Category
          </label>
          <select
            id="new-rate-category"
            value={newItem.category}
            onChange={(e) => onChange({ ...newItem, category: e.target.value })}
            className="w-full bg-card border border-card-border rounded px-2 py-1 text-xs text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50"
          >
            {CATEGORY_ORDER.map((value) => (
              <option key={value} value={value}>
                {CATEGORY_LABELS[value] || value}
              </option>
            ))}
          </select>
        </div>

        <NewRateField fieldKey="baseRate" controlId="new-rate-base">
          <input
            id="new-rate-base"
            aria-describedby="new-rate-base-help"
            {...MONEY_INPUT_PROPS}
            min="0.01"
            aria-invalid={showRateError}
            value={newItem.baseRate}
            onChange={(e) => onChange({ ...newItem, baseRate: e.target.value })}
            placeholder="0"
            className="w-full bg-transparent border border-card-border rounded px-2 py-1 text-xs text-white text-right focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50"
          />
        </NewRateField>

        <NewRateField fieldKey="markupPercent" controlId="new-rate-markup">
          <input
            id="new-rate-markup"
            aria-describedby="new-rate-markup-help"
            type="number"
            value={newItem.markupPercent}
            onChange={(e) => onChange({ ...newItem, markupPercent: e.target.value })}
            placeholder="0"
            className="w-full bg-transparent border border-card-border rounded px-2 py-1 text-xs text-white text-right focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50"
          />
        </NewRateField>

        <NewRateField fieldKey="rateType" controlId="new-rate-type">
          <select
            id="new-rate-type"
            aria-describedby="new-rate-type-help"
            value={newItem.rateType}
            onChange={(e) => onChange({ ...newItem, rateType: e.target.value })}
            className="w-full bg-card border border-card-border rounded px-2 py-1 text-xs text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50"
          >
            {Object.entries(RATE_TYPE_PLAIN_LABELS).map(([value, plainLabel]) => (
              <option key={value} value={value}>
                {plainLabel}
              </option>
            ))}
          </select>
        </NewRateField>

        {newItem.rateType === "PERCENT_OF_LINE" && (
          <NewRateField fieldKey="referenceCategory" controlId="new-rate-reference">
            <input
              id="new-rate-reference"
              aria-describedby="new-rate-reference-help"
              type="text"
              value={newItem.referenceCategory}
              onChange={(e) => onChange({ ...newItem, referenceCategory: e.target.value })}
              placeholder="Optional note"
              className="w-full bg-transparent border border-card-border rounded px-2 py-1 text-xs text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel/50"
            />
          </NewRateField>
        )}

        <div>
          <label
            className={`${NEW_RATE_LABEL_CLASSES} cursor-pointer`}
            htmlFor="new-rate-owner"
          >
            {CATALOG_FIELD_LABELS.isOwnerLabor}
          </label>
          <div className="flex items-center gap-1.5">
            <input
              id="new-rate-owner"
              aria-describedby="new-rate-owner-help"
              type="checkbox"
              checked={newItem.isOwnerLabor}
              onChange={(e) => onChange({ ...newItem, isOwnerLabor: e.target.checked })}
              className="accent-yellow-400"
            />
            <span className="text-[10px] uppercase tracking-widest text-muted">
              This rate is my own time
            </span>
          </div>
          <p id="new-rate-owner-help" className={NEW_RATE_HELP_CLASSES}>
            {CATALOG_FIELD_HELP.isOwnerLabor}
          </p>
        </div>

        <div>
          <span className={NEW_RATE_LABEL_CLASSES}>Bill rate preview</span>
          <p className="text-xs text-chrome font-mono">
            {previewBillRate !== null
              ? formatRate(previewBillRate, newItem.rateType, null)
              : "-"}
          </p>
          <p className={NEW_RATE_HELP_CLASSES}>
            What the client is charged once markup is applied. This is the
            number that reaches an estimate, not base rate.
          </p>
        </div>
      </div>

      {showRateError ? (
        <p role="alert" className="mt-3 text-xs text-red-300">
          {rateError}
        </p>
      ) : null}

      <div className="mt-3 flex items-center gap-3">
        <button
          onClick={onSave}
          disabled={saving || rateError !== null}
          className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-2 py-0.5 rounded hover:bg-white transition-colors disabled:opacity-50"
        >
          Save
        </button>
        <button
          onClick={onCancel}
          className="text-[10px] uppercase tracking-widest text-muted hover:text-white transition-colors"
        >
          Cancel
        </button>
      </div>
    </section>
  );
}

/**
 * The hover text on a catalog rate: this workspace's own range first, then what
 * the market charges around it, then where that came from.
 *
 * Built as a tooltip rather than columns because the table is already dense and
 * a benchmark is context for a number, not a number a producer scans. Any part
 * that is missing is simply absent; a heading with nothing under it would read
 * as "the market charges nothing".
 */
function buildRateTooltip(item: {
  rateType: string;
  unitLabel: string | null;
  lowRate: number | null;
  highRate: number | null;
  regionalLowRate: number | null;
  regionalHighRate: number | null;
  nationalLowRate: number | null;
  nationalHighRate: number | null;
  benchmarkSource: string | null;
  benchmarkAsOf: string | null;
}): string | undefined {
  const lines: string[] = [];
  if (item.lowRate != null && item.highRate != null) {
    lines.push(
      `Your range: ${formatDollars(item.lowRate)} - ${formatDollars(item.highRate)}`,
    );
  }
  const band = (
    label: string,
    low: number | null,
    high: number | null,
  ): void => {
    if (low == null || high == null) return;
    lines.push(
      `${label}: ${formatMarketRateRange(
        Math.round(low * 100),
        Math.round(high * 100),
        item.rateType,
        item.unitLabel,
      )}`,
    );
  };
  band("Regional market", item.regionalLowRate, item.regionalHighRate);
  band("National market", item.nationalLowRate, item.nationalHighRate);
  if (lines.length > 1 && (item.benchmarkSource || item.benchmarkAsOf)) {
    // Only worth printing next to a benchmark it explains.
    lines.push(
      [item.benchmarkSource, item.benchmarkAsOf].filter(Boolean).join(", "),
    );
  }
  return lines.length > 0 ? lines.join("\n") : undefined;
}

function DepartmentSection({
  department,
  items,
  editingCell,
  editValue,
  saving,
  onStartEdit,
  onEditValueChange,
  onEditKeyDown,
  onSaveEdit,
  onToggleActive,
}: {
  department: string;
  items: CatalogItem[];
  editingCell: { id: string; field: "baseRate" | "markupPercent" } | null;
  editValue: string;
  saving: string | null;
  onStartEdit: (id: string, field: "baseRate" | "markupPercent", value: number) => void;
  onEditValueChange: (value: string) => void;
  onEditKeyDown: (e: React.KeyboardEvent, id: string) => void;
  onSaveEdit: (id: string) => void;
  onToggleActive: (item: CatalogItem) => void;
}) {
  return (
    <>
      <tr className="border-b border-card-border/50">
        <td
          colSpan={6}
          className="py-1.5 px-3 text-[9px] uppercase tracking-widest text-muted bg-white/[0.02]"
        >
          {department}
        </td>
      </tr>
      {items
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((item) => {
          const isPercent = PERCENT_RATE_TYPES.includes(item.rateType as RateType);
          // What this rate looks like next to the market. The API sends every
          // rate in dollars; formatMarketRateRange reads the integer cents the
          // column actually stores, and the round trip is exact because the
          // dollars came from dividing those same integers by 100.
          const rateTooltip = buildRateTooltip(item);
          return (
            <tr
              key={item.id}
              className={`border-b border-card-border transition-colors ${
                item.active ? "hover:bg-white/5" : "opacity-40"
              }`}
            >
              {/* Name cell: source tooltip, description below */}
              <td className="py-2 px-3 text-xs text-white">
                <div title={item.source ?? undefined}>
                  {item.isOwnerLabor && (
                    <span className="text-amber-700 mr-1">&#9733;</span>
                  )}
                  {item.name}
                </div>
                {item.description && (
                  <div className="text-[10px] text-muted mt-0.5 leading-tight">{item.description}</div>
                )}
              </td>

              {/* Base rate cell */}
              <td className="py-2 px-3 text-right">
                {editingCell?.id === item.id && editingCell.field === "baseRate" ? (
                  <input
                    {...MONEY_INPUT_PROPS}
                    value={editValue}
                    onChange={(e) => onEditValueChange(e.target.value)}
                    onBlur={() => onSaveEdit(item.id)}
                    onKeyDown={(e) => onEditKeyDown(e, item.id)}
                    className="bg-transparent border border-steel/50 rounded px-2 py-0.5 text-xs text-white w-20 text-right focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
                    autoFocus
                  />
                ) : (
                  <button
                    onClick={() => onStartEdit(item.id, "baseRate", item.baseRate)}
                    title={rateTooltip}
                    className="text-xs text-white font-mono hover:text-chrome transition-colors cursor-text"
                  >
                    {isPercent
                      ? `${item.baseRate}%`
                      : item.rateType === "PER_MILE"
                      ? `${item.baseRate}c`
                      : formatDollars(item.baseRate)}
                  </button>
                )}
              </td>

              {/* Markup % cell */}
              <td className="py-2 px-3 text-right">
                {editingCell?.id === item.id && editingCell.field === "markupPercent" ? (
                  <input
                    type="number"
                    value={editValue}
                    onChange={(e) => onEditValueChange(e.target.value)}
                    onBlur={() => onSaveEdit(item.id)}
                    onKeyDown={(e) => onEditKeyDown(e, item.id)}
                    className="bg-transparent border border-steel/50 rounded px-2 py-0.5 text-xs text-white w-16 text-right focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
                    autoFocus
                  />
                ) : (
                  <button
                    onClick={() => onStartEdit(item.id, "markupPercent", item.markupPercent)}
                    className="text-xs text-muted font-mono hover:text-chrome transition-colors cursor-text"
                  >
                    {item.markupPercent}%
                  </button>
                )}
              </td>

              {/* Bill rate cell */}
              <td className="py-2 px-3 text-right text-xs text-chrome font-mono">
                {formatRate(item.billRate, item.rateType, item.unitLabel)}
              </td>

              {/* Rate type cell */}
              <td className="py-2 px-3 text-[10px] text-muted uppercase">
                {RATE_TYPE_LABELS[item.rateType as keyof typeof RATE_TYPE_LABELS] || item.rateType}
              </td>

              {/* Active toggle */}
              <td className="py-2 px-3 text-center">
                <button
                  onClick={() => onToggleActive(item)}
                  disabled={saving === item.id}
                  className={`text-[10px] w-12 py-0.5 rounded uppercase tracking-widest transition-colors disabled:opacity-50 ${
                    item.active
                      ? "bg-black/5 text-green-700 border border-green-700/40 hover:bg-black/10"
                      : "bg-black/5 text-red-700 border border-red-700/40 hover:bg-black/10"
                  }`}
                >
                  {item.active ? "On" : "Off"}
                </button>
              </td>
            </tr>
          );
        })}
    </>
  );
}

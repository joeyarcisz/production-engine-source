"use client";

import { useState, useMemo, useRef } from "react";
import { useDialogA11y } from "@/lib/use-dialog-a11y";
import { useJevSearch } from "@/lib/search/use-jev-search";

export interface EquipmentItem {
  id: string;
  name: string;
  category: string;
  dailyRate: number;
}

interface EquipmentSelectorProps {
  inventory: EquipmentItem[];
  categories?: string[];
  onSelect?: (item: { itemName: string; category: string; dailyRate: number }) => void;
  onSelectMultiple?: (items: { id: string; name: string; category: string; dailyRate: number; quantity: number }[]) => void;
  onClose: () => void;
  onAddManually?: () => void;
  excludeNames?: string[];
}

export default function EquipmentSelector({
  inventory,
  categories = [],
  onSelect,
  onSelectMultiple,
  onClose,
  onAddManually,
  excludeNames = [],
}: EquipmentSelectorProps) {
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const [activeCategory, setActiveCategory] = useState<string>("All");
  // Map of item ID → quantity
  const [selectedItems, setSelectedItems] = useState<Map<string, number>>(new Map());

  const isMultiMode = !!onSelectMultiple;
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(dialogRef, onClose);

  const categoryItems = useMemo(
    () => activeCategory === "All"
      ? inventory
      : inventory.filter((item) => item.category === activeCategory),
    [activeCategory, inventory],
  );
  const searchResults = useJevSearch(
    search,
    categoryItems.map((item) => ({ id: item.id, title: item.name, description: item.category })),
  );
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return searchResults.filter(
      categoryItems,
      (item) => item.id,
      (item) => !q || item.name.toLowerCase().includes(q),
    );
  }, [categoryItems, search, searchResults]);

  const excludeSet = useMemo(
    () => new Set(excludeNames.map((n) => n.toLowerCase())),
    [excludeNames]
  );

  const totalCost = useMemo(() => {
    let sum = 0;
    selectedItems.forEach((qty, id) => {
      const item = inventory.find((i) => i.id === id);
      if (item) sum += item.dailyRate * qty;
    });
    return sum;
  }, [selectedItems, inventory]);

  const selectedCount = selectedItems.size;

  function toggleItem(item: EquipmentItem) {
    if (excludeSet.has(item.name.toLowerCase())) return;

    if (!isMultiMode) {
      // Single-select fallback
      onSelect?.({ itemName: item.name, category: item.category, dailyRate: item.dailyRate });
      onClose();
      return;
    }

    setSelectedItems((prev) => {
      const next = new Map(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.set(item.id, 1);
      }
      return next;
    });
  }

  function setQuantity(id: string, qty: number) {
    const clamped = Math.max(1, qty);
    setSelectedItems((prev) => {
      const next = new Map(prev);
      next.set(id, clamped);
      return next;
    });
  }

  function handleAddManually() {
    onClose();
    onAddManually?.();
  }

  function handleAddSelected() {
    if (!onSelectMultiple) return;
    const result: { id: string; name: string; category: string; dailyRate: number; quantity: number }[] = [];
    selectedItems.forEach((qty, id) => {
      const item = inventory.find((i) => i.id === id);
      if (item) {
        result.push({ id: item.id, name: item.name, category: item.category, dailyRate: item.dailyRate, quantity: qty });
      }
    });
    onSelectMultiple(result);
    onClose();
    setSelectedItems(new Map());
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="equipment-selector-title"
        className="relative w-full max-w-2xl max-h-[80vh] bg-card border border-card-border rounded-lg flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-card-border flex items-center justify-between">
          <h3
            id="equipment-selector-title"
            className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]"
          >
            Select Equipment
          </h3>
          <button
            onClick={onClose}
            aria-label="Close equipment selector"
            className="text-muted hover:text-white transition-colors text-lg leading-none"
          >
            &times;
          </button>
        </div>

        {/* Search */}
        <div className="px-4 py-3 border-b border-card-border">
          <input ref={searchRef} aria-label="Search equipment..."
            type="text"
            placeholder="Search equipment..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-black/60 border border-card-border text-white text-sm px-4 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
            autoFocus
          />
        </div>

        {/* Category tabs */}
        <div className="px-4 py-2 border-b border-card-border flex gap-1 overflow-x-auto scrollbar-hide">
          <button
            onClick={() => setActiveCategory("All")}
            className={`px-3 py-1.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] whitespace-nowrap transition-colors rounded ${
              activeCategory === "All"
                ? "bg-steel text-black"
                : "text-muted hover:text-white"
            }`}
          >
            All
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={`px-3 py-1.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] whitespace-nowrap transition-colors rounded ${
                activeCategory === cat
                  ? "bg-steel text-black"
                  : "text-muted hover:text-white"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Items list */}
        <div className="flex-1 overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-muted text-sm">
              <p>{inventory.length === 0 ? "No equipment in your gear list yet." : "No equipment matches these filters."}</p>
              {inventory.length > 0 ? (
                <button type="button" onClick={() => { setSearch(""); setActiveCategory("All"); searchRef.current?.focus(); }} className="mt-3 px-3 py-2 text-steel underline">
                  Clear filters
                </button>
              ) : (
                <p className="mt-2">{onAddManually ? "Add a rental or one-off item manually, or save your kit to your gear list to reuse it." : "Save equipment to your gear list to select it here."}</p>
              )}
            </div>
          ) : (
            <div className="divide-y divide-card-border/50">
              {filtered.map((item) => {
                const isExcluded = excludeSet.has(item.name.toLowerCase());
                const isChecked = selectedItems.has(item.id);
                const qty = selectedItems.get(item.id) ?? 1;

                if (isMultiMode) {
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={isExcluded ? -1 : 0}
                      aria-disabled={isExcluded || undefined}
                      aria-pressed={isChecked}
                      className={`px-4 py-3 flex items-center gap-3 transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 ${
                        isExcluded
                          ? "opacity-40 cursor-not-allowed"
                          : isChecked
                          ? "bg-white/5"
                          : "hover:bg-white/5 cursor-pointer"
                      }`}
                      onClick={() => !isExcluded && toggleItem(item)}
                      onKeyDown={(e) => {
                        // Only act when the row itself is focused, not the
                        // nested quantity input.
                        if (e.target !== e.currentTarget || isExcluded) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          toggleItem(item);
                        }
                      }}
                    >
                      {/* Checkbox */}
                      <div
                        className={`w-4 h-4 shrink-0 border rounded flex items-center justify-center transition-colors ${
                          isExcluded
                            ? "border-card-border bg-transparent"
                            : isChecked
                            ? "border-steel bg-steel"
                            : "border-muted bg-transparent"
                        }`}
                      >
                        {isChecked && (
                          <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
                            <path d="M1 4L3.5 6.5L9 1" stroke="#0A0A0A" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        )}
                      </div>

                      {/* Item info */}
                      <div className="flex-1 min-w-0">
                        <div className={`text-sm truncate ${isExcluded ? "text-muted" : "text-white"}`}>
                          {item.name}
                        </div>
                        <div className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                          {isExcluded ? "Already added" : item.category}
                        </div>
                      </div>

                      {/* Quantity input: only when checked */}
                      {isChecked && !isExcluded && (
                        <input
                          type="number"
                          min={1}
                          value={qty}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setQuantity(item.id, parseInt(e.target.value, 10) || 1)}
                          className="w-14 bg-black/60 border border-card-border text-white text-sm text-center px-2 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors rounded shrink-0"
                        />
                      )}

                      {/* Daily rate */}
                      <div className={`text-sm ml-2 shrink-0 ${isExcluded ? "text-muted" : "text-steel"}`}>
                        ${item.dailyRate}/day
                      </div>
                    </div>
                  );
                }

                // Single-select fallback (no onSelectMultiple)
                return (
                  <button
                    key={item.id}
                    onClick={() => toggleItem(item)}
                    className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-white/5 transition-colors"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-white truncate">{item.name}</div>
                      <div className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        {item.category}
                      </div>
                    </div>
                    <div className="text-sm text-steel ml-4 shrink-0">
                      ${item.dailyRate}/day
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {onAddManually && (
          <div className="px-4 py-2 border-t border-card-border">
            <button type="button" onClick={handleAddManually} className="py-2 text-sm text-steel hover:underline">
              Add equipment manually
            </button>
          </div>
        )}

        {/* Footer: only in multi-select mode */}
        {isMultiMode && (
          <div className="px-4 py-3 border-t border-card-border flex items-center justify-between gap-4 bg-card">
            <div className="text-xs text-muted font-[family-name:var(--font-heading)] uppercase tracking-widest">
              {selectedCount > 0 ? (
                <span className="text-steel">
                  Total: ${totalCost.toLocaleString()}/day
                </span>
              ) : (
                <span>No items selected</span>
              )}
            </div>
            <button
              onClick={handleAddSelected}
              disabled={selectedCount === 0}
              className={`px-4 py-2 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded transition-colors ${
                selectedCount === 0
                  ? "bg-card-border text-muted cursor-not-allowed"
                  : "bg-steel text-black hover:bg-steel/90"
              }`}
            >
              Add Selected ({selectedCount})
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

import type { CatalogCategory } from "@prisma/client";
import { CATEGORY_ORDER, CATEGORY_LABELS } from "@/lib/catalog-constants";
import {
  categorySubtotals,
  formatLineItemRateExpression,
} from "@/lib/estimate-portal";

export interface EstimateClientViewItem {
  id?: string;
  name: string;
  category: CatalogCategory;
  rateType: string;
  unitRate: number;
  quantity: number;
  days: number;
  lineTotal: number;
}

interface EstimateClientViewProps {
  lineItems: EstimateClientViewItem[];
  mode: "DETAILED" | "SUMMARY";
  /**
   * The team-review link shows the producer's own math: every fee row and
   * the percent basis the client copy hides. Never set on a client surface.
   */
  internal?: boolean;
}

function formatUSD(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Whether a line's rate expression ("N% of $X") is percent-basis math the
 * producer prices with but does not want a client seeing. The client keeps
 * the dollar total; the basis text is internal.
 */
export function isPercentBasisRateType(rateType: string): boolean {
  return rateType.startsWith("PERCENT_OF_");
}

/**
 * The client-facing rate expression for one line, or "" when the rate type
 * is percent-basis. Wraps formatLineItemRateExpression so every renderer of
 * this component reads rate text from one place.
 */
export function clientRateExpression(item: EstimateClientViewItem): string {
  if (isPercentBasisRateType(item.rateType)) return "";
  return formatLineItemRateExpression(item);
}

/** The category whose rows fold into a single client-facing summary line. */
const FOLDED_FEE_CATEGORY: CatalogCategory = "PRODUCTION_FEE" as CatalogCategory;

export interface DisplayRow {
  key: string;
  name: string;
  rateExpression: string;
  lineTotal: number;
}

/**
 * Turns one category's public line items into the rows a client should see.
 *
 * The production-fee category (base fee, contingency, any other
 * percent-of-budget line) is priced as several rows internally but shown to
 * the client as one "Production fee" row equal to the section subtotal, so
 * "Contingency" never appears and no percent math is exposed. Every other
 * category (including Insurance) keeps its rows as-is, with percent-basis
 * rate text suppressed per line.
 */
export function buildDisplayRows(
  category: CatalogCategory,
  items: EstimateClientViewItem[],
  internal = false,
): DisplayRow[] {
  if (internal) {
    return items.map((item, idx) => ({
      key: item.id ?? `${category}-${idx}`,
      name: item.name,
      rateExpression: formatLineItemRateExpression(item),
      lineTotal: item.lineTotal,
    }));
  }
  if (category === FOLDED_FEE_CATEGORY) {
    const subtotal = items.reduce((sum, li) => sum + li.lineTotal, 0);
    return [
      { key: `${category}-fee`, name: "Production fee", rateExpression: "", lineTotal: subtotal },
    ];
  }
  return items.map((item, idx) => ({
    key: item.id ?? `${category}-${idx}`,
    name: item.name,
    rateExpression: clientRateExpression(item),
    lineTotal: item.lineTotal,
  }));
}

export default function EstimateClientView({
  lineItems,
  mode,
  internal = false,
}: EstimateClientViewProps) {
  if (lineItems.length === 0) {
    return (
      <div className="text-muted text-sm py-8 text-center border border-card-border rounded">
        No line items yet.
      </div>
    );
  }

  if (mode === "SUMMARY") {
    const totals = categorySubtotals(lineItems);
    return (
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {CATEGORY_ORDER.map((cat) => {
          const entry = totals.find((s) => s.category === cat);
          if (!entry) return null;
          return (
            <div
              key={cat}
              className="bg-card border border-card-border rounded p-4"
            >
              <p className="text-[10px] uppercase tracking-widest text-[#F5A623] font-[family-name:var(--font-heading)] mb-2">
                {CATEGORY_LABELS[cat] ?? cat}
              </p>
              <p className="text-2xl text-white font-mono">
                {formatUSD(entry.total)}
              </p>
            </div>
          );
        })}
      </section>
    );
  }

  const grouped = CATEGORY_ORDER.map((cat) => ({
    category: cat,
    label: CATEGORY_LABELS[cat] ?? cat,
    items: lineItems.filter((li) => li.category === cat),
  }))
    .filter((g) => g.items.length > 0)
    .map((g) => ({
      ...g,
      subtotal: g.items.reduce((sum, li) => sum + li.lineTotal, 0),
    }));

  return (
    <section className="space-y-8">
      {grouped.map((group) => (
        <div key={group.category}>
          <h2 className="text-[10px] uppercase tracking-widest text-[#F5A623] font-[family-name:var(--font-heading)] mb-3 pb-2 border-b border-card-border">
            {group.label}
          </h2>
          <div className="space-y-2">
            {buildDisplayRows(group.category, group.items, internal).map((row) => (
              <div key={row.key} className="flex items-baseline gap-4 py-2">
                <div className="flex-1 min-w-0">
                  <span className="text-sm text-white">{row.name}</span>
                  {/* On a phone the rate sits under the name instead of in a
                      third column, so the client still sees how the line was
                      priced without the row scrolling sideways. */}
                  {row.rateExpression && (
                    <span className="block sm:hidden text-[11px] text-muted font-mono mt-0.5">
                      {row.rateExpression}
                    </span>
                  )}
                </div>
                <span className="text-xs text-muted hidden sm:inline-block w-44 shrink-0 text-right font-mono whitespace-nowrap">
                  {row.rateExpression}
                </span>
                <span className="text-sm text-white font-mono w-24 text-right">
                  {formatUSD(row.lineTotal)}
                </span>
              </div>
            ))}
          </div>
          <div className="flex justify-end pt-2 mt-2 border-t border-card-border">
            <span className="text-xs uppercase tracking-widest text-muted mr-4">
              Subtotal
            </span>
            <span className="text-sm text-white font-mono w-24 text-right">
              {formatUSD(group.subtotal)}
            </span>
          </div>
        </div>
      ))}
    </section>
  );
}

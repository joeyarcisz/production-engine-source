/**
 * Shared helpers for the client estimate portal.
 * Token generation, view-mode payload shaping, expiration logic.
 */
import { randomBytes } from "crypto";
import type { CatalogCategory } from "@prisma/client";
import { isEstimateDateOnlyExpired } from "@/lib/estimate-shoot-window";
import { stripEmDashes } from "@/lib/text-sanitize";

/**
 * Generate a 32-byte hex token (64 chars). Used as the public access token
 * for the client estimate portal. Unguessable, URL-safe.
 */
export function generateViewToken(): string {
  return randomBytes(32).toString("hex");
}

/** A freshly-minted estimate link never expires; null means open until revoked. */
export function viewTokenDefaultExpiry(): Date | null {
  return null;
}

/**
 * Returns true if the estimate's validUntil day has passed.
 * Returns false if validUntil is null or is today or later.
 *
 * `validUntil` is a DATE-ONLY column, so this is a day comparison, not an
 * instant comparison. lib/estimate-shoot-window.ts carries the reasoning and
 * the failure it fixes. Pass the workspace zone on a public token surface,
 * where nothing stamped one.
 */
export function isEstimateExpired(
  validUntil: Date | null,
  options: { timeZone?: string; now?: Date } = {},
): boolean {
  return isEstimateDateOnlyExpired(validUntil, options);
}

/**
 * Returns true if the viewToken's own expiry has passed. The viewToken expiry
 * is independent of `validUntil` (which gates approve/revise actions). Legacy
 * rows with `viewTokenExpiresAt = null` are treated as not yet expired so the
 * column rollout doesn't immediately revoke every outstanding link, but admins
 * should rotate them via the view-token route to set a date forward.
 */
export function isViewTokenExpired(viewTokenExpiresAt: Date | null): boolean {
  if (!viewTokenExpiresAt) return false;
  return viewTokenExpiresAt.getTime() < Date.now();
}

/**
 * Line item data exposed to the public client view.
 * Strips internal fields (baseRate, markupPercent, isOwnerLabor, catalogItemId, notes).
 */
export interface PublicLineItem {
  id: string;
  name: string;
  category: CatalogCategory;
  rateType: string;
  unitRate: number;
  quantity: number;
  days: number;
  lineTotal: number;
}

/**
 * Category subtotal for the SUMMARY view mode.
 */
export interface CategorySubtotal {
  category: CatalogCategory;
  total: number;
}

/**
 * Group line items by category and return totals only (for SUMMARY view).
 */
export function categorySubtotals(
  lineItems: { category: CatalogCategory; lineTotal: number }[]
): CategorySubtotal[] {
  const map = new Map<CatalogCategory, number>();
  for (const li of lineItems) {
    map.set(li.category, (map.get(li.category) ?? 0) + li.lineTotal);
  }
  return Array.from(map.entries()).map(([category, total]) => ({ category, total }));
}

const RATE_TYPE_UNIT_SUFFIX: Record<string, string> = {
  DAY: "/day",
  HOUR: "/hr",
  WEEKLY: "/week",
  PER_MILE: "/mi",
  PER_PERSON: "/person",
  PER_OCCURRENCE: "/each",
};

function isPercentRateType(rateType: string): boolean {
  return rateType.startsWith("PERCENT_OF_");
}

/**
 * Currency for a per-unit rate. Shows cents only when the amount carries them,
 * so a $0.72/mile rate reads as $0.72 and a $1,200 day rate does not pick up a
 * trailing ".00".
 */
function formatRateAmount(amount: number): string {
  const hasCents = Math.abs(amount - Math.round(amount)) > 0.0001;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  }).format(amount);
}

function formatFactor(value: number): string {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(
    value,
  );
}

/**
 * The fields any surface needs to render one line's rate expression.
 *
 * PE seam: the database columns are integer `unitRateCents` / `lineTotalCents`
 * (basis points for PERCENT_OF_*, cents-per-mile x 100 for PER_MILE). Callers
 * divide both by 100 exactly once at the read boundary, which lands on this
 * mixed-unit shape: dollars for DAY / HOUR / FLAT, cents for PER_MILE, and a
 * bare percent number for PERCENT_OF_*.
 */
export interface LineItemRateExpressionInput {
  rateType: string;
  unitRate: number;
  quantity: number;
  days: number;
  lineTotal: number;
}

/**
 * The per-unit rate on its own, normalized out of the mixed-unit `unitRate`
 * value described above.
 */
export function formatLineItemUnitRate(
  item: Pick<LineItemRateExpressionInput, "rateType" | "unitRate">,
): string {
  if (isPercentRateType(item.rateType)) {
    return `${formatFactor(item.unitRate)}%`;
  }
  if (item.rateType === "PER_MILE") {
    return `${formatRateAmount(item.unitRate / 100)}/mi`;
  }
  return `${formatRateAmount(item.unitRate)}${RATE_TYPE_UNIT_SUFFIX[item.rateType] ?? ""}`;
}

/**
 * Client-facing rate expression for one estimate line.
 *
 * Printing the raw `unitRate` through a currency formatter is what puts
 * `$72 x 150 x 1` next to `$108`: the stored money is right, the printed
 * arithmetic is not. Every surface that shows a client an estimate line reads
 * its rate string from here, so a second surface cannot drift.
 *
 * Contract: the returned string is either arithmetically consistent with
 * `lineTotal` or empty. When the stored numbers cannot produce an expression
 * that closes (a DAY row saved with days = 0, a percent line whose base cannot
 * be recovered) nothing is printed rather than something a client could read as
 * a claim. `lineTotal` stays the authoritative per-line amount; the expression
 * never overrides it.
 */
export function formatLineItemRateExpression(
  item: LineItemRateExpressionInput,
): string {
  const unit = formatLineItemUnitRate(item);
  const total = Math.round(item.lineTotal);

  if (isPercentRateType(item.rateType)) {
    const fraction = item.unitRate / 100;
    if (fraction <= 0) return "";
    // The stored lineTotal is authoritative, so derive the base from it.
    // Re-deriving the base from the sibling lines would use bill rates where
    // the stored figure used costs, and the printed math would not close.
    const base = Math.round(item.lineTotal / fraction);
    if (Math.round(base * fraction) !== total) return "";
    return `${unit} of ${formatRateAmount(base)}`;
  }

  const perUnit =
    item.rateType === "PER_MILE" ? item.unitRate / 100 : item.unitRate;
  if (Math.round(perUnit * item.quantity * item.days) !== total) {
    return "";
  }

  const parts = [unit];
  if (item.rateType === "PER_MILE") {
    parts.push(`${formatFactor(item.quantity)} mi`);
  } else if (item.quantity !== 1) {
    parts.push(formatFactor(item.quantity));
  }
  if (item.days !== 1) {
    parts.push(`${formatFactor(item.days)} days`);
  }

  return parts.join(" × ");
}

/**
 * An estimate title as a client should read it.
 *
 * The same read-boundary rule `toPublicLineItem` applies to line-item names,
 * for the one string on the document a client is most likely to read. It was
 * missed: line items were normalized and the title above them was not, so an
 * estimate could ship with a clean body under a heading that still carried the
 * character the rule exists to remove. Titles are producer-entered, so they
 * carry one exactly as easily as a line item does.
 *
 * Every client-facing estimate surface calls this: the token portal, the
 * options page, and the print view.
 */
export function toPublicEstimateTitle<T extends string | null | undefined>(
  title: T,
): T {
  return (typeof title === "string" ? stripEmDashes(title) : title) as T;
}

/**
 * The free-text note a client reads under the line items.
 *
 * The last field on the document still crossing raw. Title and line items were
 * normalized on either side of it, and `clientNotes` is the block most likely
 * to hold the character the rule exists to remove: it is prose, it is often
 * pasted from a thread or drafted by the assistant, and it is the part a client
 * actually reads rather than scans. Rendered by the token page and the print
 * view, both of which now call this.
 */
export function toPublicClientNotes<T extends string | null | undefined>(
  notes: T,
): T {
  return (typeof notes === "string" ? stripEmDashes(notes) : notes) as T;
}

/**
 * Strip a full EstimateLineItem to the public-safe shape.
 */
export function toPublicLineItem(li: {
  id: string;
  name: string;
  category: CatalogCategory;
  rateType: string;
  unitRate: number;
  quantity: number;
  days: number;
  lineTotal: number;
}): PublicLineItem {
  return {
    id: li.id,
    // Sanitize at the READ boundary, not on write. Line-item names are
    // producer-entered or AI-generated and can carry an em dash; every caller
    // of this function is client-facing (the token estimate page and the
    // public estimate API). Normalizing here covers both without rewriting
    // what the producer actually typed, which a write-path strip would do
    // irreversibly. lib/text-sanitize.ts was previously wired at only one of
    // the three client-facing boundaries (invoice creation).
    name: stripEmDashes(li.name),
    category: li.category,
    rateType: li.rateType,
    unitRate: li.unitRate,
    quantity: li.quantity,
    days: li.days,
    lineTotal: li.lineTotal,
  };
}

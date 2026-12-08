import type { HotCostCategory } from "@prisma/client";
import { RECEIPT_MATCH_DAYS } from "./plaid-finance";

/**
 * A hot cost is the shoot day's note of a purchase: "fuel, $40". The receipt
 * snapped on set and the card charge from the bank are the same purchase on
 * paper. Each of the three would book its own actual, so one fuel stop
 * showed as $80 or $120 of spend.
 *
 * The receipt or the charge is the record: it carries the vendor, the image
 * or the bank's word for it. Once a hot cost's purchase is on the books that
 * way, the hot cost is settled by it and books nothing of its own. Until then
 * the hot cost stands in, so the day's spend is on the books from wrap.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Hot costs that are purchases. Overtime, meal penalties and extra day
 * players are labor, paid through crew pay, never by receipt or card, so a
 * same-amount receipt is never their purchase.
 */
export const PURCHASE_HOT_COST_CATEGORIES: readonly HotCostCategory[] = [
  "extra_gear",
  "weather_related",
  "safety_related",
  "creative_add",
  "other",
];

/** Paid through crew pay, on a crew bill: never a receipt or a card charge. */
export const LABOR_HOT_COST_CATEGORIES: readonly HotCostCategory[] = ["overtime", "meal_penalty", "extra_day_player"];

export type SettlingHotCost = {
  id: string;
  amountCents: number;
  /** The shoot day it was logged against. */
  date: Date;
  /** "receipt:<id>" or "bank:<transactionId>" when already settled. */
  settledKey: string | null;
};

export type BookedPurchase = {
  /** "receipt:<id>" or "bank:<transactionId>". */
  key: string;
  amountCents: number;
  date: Date;
};

function inWindow(hotCost: SettlingHotCost, purchase: BookedPurchase): boolean {
  if (purchase.amountCents !== hotCost.amountCents) return false;
  const from = hotCost.date.getTime() - RECEIPT_MATCH_DAYS.before * DAY_MS;
  const until = hotCost.date.getTime() + (RECEIPT_MATCH_DAYS.after + 1) * DAY_MS - 1;
  return purchase.date.getTime() >= from && purchase.date.getTime() <= until;
}

/**
 * Which booked purchase settles each hot cost, or null. A settlement holds
 * while its purchase is still booked. A new one is made only when it cannot
 * be wrong: the hot cost has exactly one same-amount purchase in its window
 * and that purchase fits no other open hot cost. Anything ambiguous stays
 * unsettled, so the worst case is the old double count, never lost spend.
 */
export function settleHotCosts(hotCosts: readonly SettlingHotCost[], purchases: readonly BookedPurchase[]): Map<string, string | null> {
  const booked = new Set(purchases.map((p) => p.key));
  const out = new Map<string, string | null>();
  const taken = new Set<string>();
  for (const h of hotCosts) {
    if (h.settledKey && booked.has(h.settledKey) && !taken.has(h.settledKey)) {
      out.set(h.id, h.settledKey);
      taken.add(h.settledKey);
    } else {
      out.set(h.id, null);
    }
  }
  // Settling one can leave another with a single fit, so repeat until still.
  for (let changed = true; changed; ) {
    changed = false;
    const open = hotCosts.filter((h) => out.get(h.id) === null);
    const fits = new Map(open.map((h) => [h.id, purchases.filter((p) => !taken.has(p.key) && inWindow(h, p))]));
    for (const h of open) {
      const mine = fits.get(h.id)!;
      if (mine.length !== 1) continue;
      const purchase = mine[0];
      if (taken.has(purchase.key)) continue;
      const rivals = open.filter((o) => o.id !== h.id && out.get(o.id) === null && fits.get(o.id)!.some((p) => p.key === purchase.key));
      if (rivals.length > 0) continue;
      out.set(h.id, purchase.key);
      taken.add(purchase.key);
      changed = true;
    }
  }
  return out;
}

/** Every hot cost's own actual is labelled "Hot cost (<shoot day>) · <label>". */
export const HOT_COST_LABEL_PREFIX = "Hot cost (";

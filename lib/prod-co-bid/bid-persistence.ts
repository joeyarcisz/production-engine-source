/**
 * Turn an assembled bid into `EstimateLineItem` rows.
 *
 * This is a unit boundary, which on this project is the single most dangerous
 * kind of code. The assembly layer works in integer cents throughout, per the
 * money doctrine. `EstimateLineItem.unitRate` and `.lineTotal` are `Float`
 * dollars, because the live estimator has always been dollars. Something has to
 * divide by 100, and every recurring bug in this codebase is an off-by-100.
 *
 * Three conversions, not one, because the destination columns are no more
 * uniform than the catalog was:
 *
 *   - A normal unit line: `unitRate = cents / 100`. Dollars with cents.
 *   - A PER_MILE line: `unitRate` stays in CENTS, undivided. The live
 *     `computeLineTotal` divides PER_MILE by 100 when it prices a line, so a
 *     row storing $0.72 there would be read as 0.72 cents per mile. The catalog
 *     stores mileage the same way. Dividing here would be correct-looking and
 *     wrong by 100 in the same direction twice.
 *   - A percent line: `unitRate` holds the PERCENT, not money at all. 20 means
 *     20%. The percent rides on the assembled line rather than being parsed
 *     back out of the provenance formula, which would be recovering a money
 *     value from prose.
 *
 * `lineTotal` is dollars in every case, including PER_MILE, because it is an
 * actual amount rather than a rate.
 *
 * `baseRate` and `markupPercent` are left null on purpose. The assembly layer
 * reads a stored bill rate and never sees a base or a markup, and writing a
 * back-computed one would put an invented number in a money column in the one
 * system built to prevent that. It also feeds `referenceLineCostTotal` in
 * lib/estimate-utils.ts, which prefers `baseRate` over `lineTotal` when
 * computing a percent base, so a wrong value there would move real fees.
 */
import type { CatalogCategory, RateType } from "@prisma/client";
import { normalizeEstimateLineDays } from "@/lib/line-item";
import type { AssembledBid, AssembledLine } from "./bid-assembly";

/** One `EstimateLineItem` create input, minus the ids the caller supplies. */
export interface PersistableLine {
  name: string;
  category: CatalogCategory;
  rateType: RateType;
  unitRateCents: number;
  quantity: number;
  days: number;
  lineTotalCents: number;
  sortOrder: number;
  isOwnerLabor: boolean;
  catalogItemId: string | null;
  notes: string | null;
}

/** The catalog row a line was priced from, when it was priced from one. */
function catalogIdOf(line: AssembledLine): string | null {
  const p = line.unitRateCents.provenance;
  return p.kind === "catalog" ? p.catalogItemId : null;
}

/**
 * The rate to store, in the unit the destination column expects.
 *
 * Exported because this is the assertion worth pinning, and testing it through
 * the whole row builder makes a failure harder to read.
 */
export function storedUnitRate(line: AssembledLine): number {
  if (line.percentValue !== undefined) return Math.round(line.percentValue * 100);
  if (line.rateType === "PER_MILE") {
    return Math.round(line.unitRateCents.amountCents * 100);
  }
  return line.unitRateCents.amountCents;
}

/**
 * Notes carrying the retrieved document a line was priced from.
 *
 * A catalog line needs none: `catalogItemId` is a foreign key and points at the
 * row. A retrieval line has no key to point at, so the citation goes here or it
 * is lost, and an unattributable figure on a client document is the thing this
 * whole subsystem exists to prevent.
 */
function notesFor(line: AssembledLine): string | null {
  const p = line.unitRateCents.provenance;
  return p.kind === "retrieval" ? `Rate source: ${p.documentName}` : null;
}

export function toPersistableLines(bid: AssembledBid): PersistableLine[] {
  if (!bid.ok) return [];

  return bid.lines.map((line, i) => {
    // A half-day post scope arrives as days 0.5, and days is an Int column.
    // The live estimator folds the fraction into quantity rather than
    // rejecting it, because rejecting 0.5 discarded whole estimates.
    const { quantity, days } = normalizeEstimateLineDays({
      quantity: line.quantity,
      days: line.days,
    });

    return {
      name: line.label,
      category: line.category as CatalogCategory,
      rateType: line.rateType as RateType,
      unitRateCents: storedUnitRate(line),
      quantity,
      days,
      lineTotalCents: line.lineTotalCents.amountCents,
      sortOrder: i,
      isOwnerLabor: line.isOwnerLabor,
      catalogItemId: catalogIdOf(line),
      notes: notesFor(line),
    };
  });
}

/** The estimate's stored total, in integer cents. */
export function toStoredTotal(bid: AssembledBid): number {
  return bid.ok ? bid.grandTotalCents.amountCents : 0;
}

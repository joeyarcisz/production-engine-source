/**
 * One shared where-builder for the free-text and category filters that
 * project-planning surfaces apply to `GearItem`, so each surface does not
 * retype the same clause.
 *
 * `GearItem.active` used to be a STOREFRONT flag: it answered "does this
 * appear on the public rentals site", and a producer turned it off for gear
 * they did not want to rent out to strangers. Rentals (the rent-OUT
 * business) is gone, so there is no storefront and no longer a distinction
 * to protect. `active` now simply means "the producer still uses this gear",
 * as opposed to equipment they have retired but kept a record of.
 *
 * This builder deliberately still does not set `active` itself: a caller
 * that only wants gear currently in use adds that filter on top of what this
 * returns.
 */
import type { Prisma } from "@prisma/client";

export interface AdminInventoryFilter {
  /** Free-text match on name, SKU or category. */
  search?: string;
  /** Restrict to one category, exact match. */
  category?: string;
  /** Restrict by category (substring, case-insensitive). */
  categoryName?: string;
  /** Only items whose daily rate is set, for surfaces that must price a line. */
  requirePricedDaily?: boolean;
}

/**
 * A `GearItem` where-clause for a project-planning surface.
 */
export function buildAdminInventoryWhere(
  filter: AdminInventoryFilter = {},
): Prisma.GearItemWhereInput {
  const where: Prisma.GearItemWhereInput = {};

  if (filter.category) where.category = filter.category;
  if (filter.categoryName) {
    where.category = { contains: filter.categoryName, mode: "insensitive" };
  }
  if (filter.requirePricedDaily) where.dailyRateCents = { not: null };
  if (filter.search) {
    where.OR = [
      { name: { contains: filter.search, mode: "insensitive" } },
      { sku: { contains: filter.search, mode: "insensitive" } },
      { category: { contains: filter.search, mode: "insensitive" } },
    ];
  }

  return where;
}

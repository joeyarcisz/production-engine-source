/**
 * The starter structure for a brand-new workspace's rate catalog.
 *
 * WHY THIS FILE CARRIES NO MONEY
 * Every row below names a line item a production company prices. Not one of
 * them carries an amount, and none of them is written to the database as a
 * row. A producer can send an estimate built on this catalog to a paying
 * client, so a plausible-looking wrong day rate is far more expensive than a
 * visibly blank one. The starter therefore ships the taxonomy (what to price)
 * and leaves the number (what you charge) to the owner.
 *
 * WHY THESE ARE NOT SEEDED AS UNPRICED DATABASE ROWS
 * An unpriced CatalogItem would have to be stored as `baseRateCents: 0`,
 * because the column is a non-null Int. A zero-rate row is exactly the shape
 * that quietly zeroes an estimate total: GET /api/estimates/catalog feeds the
 * estimate builder's item picker, and the builder, the line-items API,
 * estimate duplication, and the QuickBooks item sync would each need to learn
 * a new "this row is a skeleton" rule. Miss one and a $0 line lands on a
 * client-facing estimate looking exactly like a real one.
 *
 * Keeping the structure in code and out of the table makes that failure
 * impossible rather than merely guarded: a catalog row exists only after an
 * owner typed a rate for it, so every row in the table is priced by
 * construction. The first-run UI renders this list as a worksheet, and each
 * rate the owner enters creates one real, priced CatalogItem.
 *
 * The taxonomy reuses what the codebase already established: CatalogCategory
 * and RateType from prisma/schema.prisma, the AICP display order in
 * lib/catalog-constants.ts, and the role names already used by
 * scripts/seed-owner-rate-card.ts and lib/example-project-seed.ts.
 */
import type { CatalogCategory, RateType } from "@prisma/client";

export interface StarterRate {
  /** Stable identity for the row, used as a React key and in tests. */
  key: string;
  /** Line-item name written onto the CatalogItem the owner creates. */
  name: string;
  /** Department grouping inside the category. */
  department: string;
  category: CatalogCategory;
  /** The unit this line is normally billed in. */
  rateType: RateType;
}

/**
 * Line items most production companies price, in the AICP category order used
 * by CATEGORY_ORDER. Names match the ones already in the codebase where one
 * exists (for example "Director of Photography (DP)" and "Gaffer" from
 * scripts/seed-owner-rate-card.ts) so the two never drift into parallel
 * taxonomies for the same role.
 */
export const RATE_CATALOG_STARTER: readonly StarterRate[] = [
  // Above the line
  { key: "atl-directing", name: "Directing", department: "Above the Line", category: "ABOVE_THE_LINE", rateType: "DAY" },
  { key: "atl-producing", name: "Producing", department: "Above the Line", category: "ABOVE_THE_LINE", rateType: "DAY" },
  { key: "atl-exec-producer", name: "Executive Producer", department: "Above the Line", category: "ABOVE_THE_LINE", rateType: "DAY" },

  // Pre-production
  { key: "pre-coordinator", name: "Production Coordinator", department: "Production", category: "PRE_PRO", rateType: "DAY" },
  { key: "pre-location-scout", name: "Location Scout", department: "Production", category: "PRE_PRO", rateType: "DAY" },
  { key: "pre-casting", name: "Casting", department: "Production", category: "PRE_PRO", rateType: "FLAT" },

  // Production crew
  { key: "crew-dp", name: "Director of Photography (DP)", department: "Camera", category: "CREW", rateType: "DAY" },
  { key: "crew-camera-op", name: "Camera Operator", department: "Camera", category: "CREW", rateType: "DAY" },
  { key: "crew-1st-ac", name: "1st Assistant Camera", department: "Camera", category: "CREW", rateType: "DAY" },
  { key: "crew-2nd-ac", name: "2nd Assistant Camera", department: "Camera", category: "CREW", rateType: "DAY" },
  { key: "crew-dit", name: "Digital Imaging Technician", department: "Camera", category: "CREW", rateType: "DAY" },
  { key: "crew-drone", name: "Drone Pilot / Operator", department: "Camera", category: "CREW", rateType: "DAY" },
  { key: "crew-gaffer", name: "Gaffer", department: "Electric", category: "CREW", rateType: "DAY" },
  { key: "crew-best-boy-electric", name: "Best Boy Electric", department: "Electric", category: "CREW", rateType: "DAY" },
  { key: "crew-key-grip", name: "Key Grip", department: "Grip", category: "CREW", rateType: "DAY" },
  { key: "crew-grip", name: "Grip", department: "Grip", category: "CREW", rateType: "DAY" },
  { key: "crew-sound-mixer", name: "Production Sound Mixer", department: "Sound", category: "CREW", rateType: "DAY" },
  { key: "crew-hmu", name: "Hair and Makeup Artist", department: "Glam", category: "CREW", rateType: "DAY" },
  { key: "crew-stylist", name: "Wardrobe Stylist", department: "Wardrobe", category: "CREW", rateType: "DAY" },
  { key: "crew-pa", name: "Production Assistant", department: "Production", category: "CREW", rateType: "DAY" },

  // Art department
  { key: "art-director", name: "Art Director", department: "Art", category: "ART_DEPARTMENT", rateType: "DAY" },
  { key: "art-set-dressing", name: "Set Dressing and Props", department: "Art", category: "ART_DEPARTMENT", rateType: "FLAT" },

  // Equipment
  { key: "gear-camera-package", name: "Camera Package", department: "Camera", category: "GEAR", rateType: "DAY" },
  { key: "gear-lighting-package", name: "Lighting Package", department: "Electric", category: "GEAR", rateType: "DAY" },
  { key: "gear-grip-package", name: "Grip Package", department: "Grip", category: "GEAR", rateType: "DAY" },
  { key: "gear-audio-package", name: "Audio Package", department: "Sound", category: "GEAR", rateType: "DAY" },
  { key: "gear-grip-van", name: "1-Ton Grip Van", department: "Grip", category: "GEAR", rateType: "DAY" },

  // Location and studio
  { key: "loc-location-fee", name: "Location Fee", department: "Locations", category: "LOCATION", rateType: "DAY" },
  { key: "loc-permit", name: "Film Permit", department: "Locations", category: "LOCATION", rateType: "FLAT" },
  { key: "studio-stage", name: "Stage Rental", department: "Studio", category: "STUDIO", rateType: "DAY" },

  // Talent
  { key: "talent-on-camera", name: "On-Camera Talent", department: "Talent", category: "TALENT", rateType: "DAY" },
  { key: "talent-voice-over", name: "Voice-Over Talent", department: "Talent", category: "TALENT", rateType: "FLAT" },

  // Travel and catering
  { key: "travel-mileage", name: "Mileage", department: "Travel", category: "TRAVEL", rateType: "PER_MILE" },
  { key: "travel-lodging", name: "Lodging", department: "Travel", category: "TRAVEL", rateType: "PER_PERSON" },
  { key: "travel-per-diem", name: "Per Diem", department: "Travel", category: "TRAVEL", rateType: "PER_PERSON" },
  { key: "catering-crew-meal", name: "Crew Meal", department: "Catering", category: "CATERING", rateType: "PER_PERSON" },

  // Post
  { key: "post-editing", name: "Editing", department: "Post", category: "EDITORIAL", rateType: "HOUR" },
  { key: "post-color", name: "Color Grading", department: "Post", category: "COLOR", rateType: "HOUR" },
  { key: "post-sound-mix", name: "Sound Mix", department: "Post", category: "AUDIO_POST", rateType: "HOUR" },
  { key: "post-motion-graphics", name: "Motion Graphics", department: "Post", category: "GRAPHICS", rateType: "HOUR" },
  { key: "post-music-license", name: "Music License", department: "Post", category: "MUSIC", rateType: "FLAT" },
  { key: "post-deliverable", name: "Final Deliverable", department: "Post", category: "DELIVERABLES", rateType: "PER_OCCURRENCE" },

  // Overheads
  { key: "insurance-production", name: "Production Insurance", department: "Overhead", category: "INSURANCE", rateType: "FLAT" },
  { key: "fee-production", name: "Production Fee", department: "Overhead", category: "PRODUCTION_FEE", rateType: "PERCENT_OF_TOTAL" },
];

/**
 * A starter row counts as already handled when the catalog holds an item with
 * the same name in the same category, whatever rate the owner gave it. Match
 * on name so an owner who renamed or re-priced a row is not shown a duplicate
 * suggestion for it.
 */
export function starterKeyForItem(item: {
  name: string;
  category: string;
}): string {
  return `${item.category}::${item.name.trim().toLowerCase()}`;
}

function starterKeyForStarter(rate: StarterRate): string {
  return `${rate.category}::${rate.name.trim().toLowerCase()}`;
}

/**
 * Starter rows the workspace has not created yet. Callers pass whatever the
 * catalog currently holds (active or not); anything already present drops out.
 */
export function remainingStarterRates(
  existingItems: ReadonlyArray<{ name: string; category: string }>,
): StarterRate[] {
  const taken = new Set(existingItems.map(starterKeyForItem));
  return RATE_CATALOG_STARTER.filter(
    (rate) => !taken.has(starterKeyForStarter(rate)),
  );
}

/**
 * Group starter rows by category, preserving the order of
 * RATE_CATALOG_STARTER. Returns only categories that still have rows.
 */
export function groupStarterRatesByCategory(
  rates: readonly StarterRate[],
): Array<{ category: CatalogCategory; rates: StarterRate[] }> {
  const order: CatalogCategory[] = [];
  const byCategory = new Map<CatalogCategory, StarterRate[]>();
  for (const rate of rates) {
    const bucket = byCategory.get(rate.category);
    if (bucket) {
      bucket.push(rate);
      continue;
    }
    order.push(rate.category);
    byCategory.set(rate.category, [rate]);
  }
  return order.map((category) => ({
    category,
    rates: byCategory.get(category) ?? [],
  }));
}

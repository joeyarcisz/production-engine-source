import type { CatalogCategory, RateType } from "@prisma/client";

/**
 * Display order for catalog categories: follows AICP bid form section order.
 */
export const CATEGORY_ORDER: CatalogCategory[] = [
  "ABOVE_THE_LINE",
  "PRE_PRO",
  "CREW",
  "LOCATION",
  "TRAVEL",
  "TALENT",
  "MATERIALS",
  "STUDIO",
  "ART_DEPARTMENT",
  "GEAR",
  "VEHICLE",
  "CATERING",
  "SAFETY",
  "EDITORIAL",
  "VFX",
  "AUDIO_POST",
  "COLOR",
  "GRAPHICS",
  "MUSIC",
  "POST",
  "RIGHTS",
  "DATA_SERVICES",
  "DELIVERABLES",
  "PRODUCTION_FEE",
  "INSURANCE",
  "PAYROLL",
];

export const CATEGORY_LABELS: Record<CatalogCategory, string> = {
  ABOVE_THE_LINE: "Above the Line",
  PRE_PRO: "Pre-Production",
  CREW: "Production Crew",
  LOCATION: "Location & Permits",
  TRAVEL: "Travel",
  TALENT: "Talent",
  MATERIALS: "Props, Wardrobe & Animals",
  STUDIO: "Studio & Stage",
  ART_DEPARTMENT: "Art Department",
  GEAR: "Equipment",
  VEHICLE: "Vehicles & Transportation",
  CATERING: "Catering & Craft Services",
  SAFETY: "Safety & Compliance",
  EDITORIAL: "Editorial",
  VFX: "Visual Effects",
  AUDIO_POST: "Audio Post-Production",
  COLOR: "Color & Finishing",
  GRAPHICS: "Titles & Motion Graphics",
  MUSIC: "Music & Voice-Over",
  RIGHTS: "Rights & Licensing",
  DATA_SERVICES: "Data & Transfer Services",
  DELIVERABLES: "Deliverables",
  PRODUCTION_FEE: "Production Fee",
  INSURANCE: "Insurance",
  PAYROLL: "Payroll & Fringes",
  POST: "Post-Production",
};

export const RATE_TYPE_LABELS: Record<RateType, string> = {
  DAY: "/day",
  HOUR: "/hr",
  FLAT: "flat",
  PER_MILE: "/mi",
  PERCENT_OF_TOTAL: "% total",
  PERCENT_OF_BTL: "% BTL",
  PERCENT_OF_PAYROLL: "% payroll",
  PERCENT_OF_LINE: "% line",
  PER_PERSON: "/person",
  PER_OCCURRENCE: "/each",
  WEEKLY: "/week",
};

/**
 * Rate types spelled out for a picker. RATE_TYPE_LABELS is a display suffix
 * ("/day", "% BTL") meant to sit after a number; on its own, next to a raw
 * enum name, it asks a producer to decode "PERCENT_OF_BTL % BTL".
 */
export const RATE_TYPE_PLAIN_LABELS: Record<RateType, string> = {
  DAY: "Per day",
  HOUR: "Per hour",
  FLAT: "Flat fee",
  WEEKLY: "Per week",
  PER_MILE: "Per mile",
  PER_PERSON: "Per person",
  PER_OCCURRENCE: "Per occurrence",
  PERCENT_OF_TOTAL: "Percent of estimate total",
  PERCENT_OF_BTL: "Percent of below-the-line",
  PERCENT_OF_PAYROLL: "Percent of payroll",
  PERCENT_OF_LINE: "Percent of one line",
};

export const PERCENT_RATE_TYPES: RateType[] = [
  "PERCENT_OF_TOTAL",
  "PERCENT_OF_BTL",
  "PERCENT_OF_PAYROLL",
  "PERCENT_OF_LINE",
];

/**
 * Every rate-catalog field a producer types into, and what typing the wrong
 * thing does to a client's number.
 *
 * These are terms of art. Nothing else on the catalog screen tells a first
 * time user that "Owner" suppresses markup, that markup rounds to $50, or
 * that a percent rate type stores a whole percent in the dollar field. Each
 * line is checked against the code that consumes the field:
 * `computeBillRate` and `computePercentReferenceTotal` in lib/estimate-utils,
 * and `validatePercentUnitRate` on the write path.
 */
export const CATALOG_FIELD_KEYS = [
  "baseRate",
  "markupPercent",
  "rateType",
  "referenceCategory",
  "isOwnerLabor",
] as const;

export type CatalogFieldKey = (typeof CATALOG_FIELD_KEYS)[number];

export const CATALOG_FIELD_LABELS: Record<CatalogFieldKey, string> = {
  baseRate: "Base rate",
  markupPercent: "Markup %",
  rateType: "Rate type",
  referenceCategory: "Reference category",
  isOwnerLabor: "Owner labor",
};

export const CATALOG_FIELD_HELP: Record<CatalogFieldKey, string> = {
  baseRate:
    "What the line costs you, before markup. Bill rate is what the client pays and the catalog works it out from this number, so entering a price you already marked up charges the client the markup twice.",
  markupPercent:
    "What you add to base rate to reach the bill rate a client sees. The result rounds to the nearest $50 and never lands below $50, except per-mile rates, which round up to the next dollar. Owner labor and percent rate types ignore it.",
  rateType:
    "Decides how every estimate reads this number. Dollar types (day, hour, flat, week, per mile, per person, per each) bill rate times quantity times days. Percent types bill a share of another total, so base rate holds a whole percent from 0 to 100 instead of dollars, and markup is skipped.",
  referenceCategory:
    "A note to yourself. No pricing code reads it: a percent-of-line item computes against a base of zero today, because saved estimate lines carry no reference line. Use % total, % BTL, or % payroll for a percentage that has to produce money.",
  isOwnerLabor:
    "Marks the line as your own time. Bill rate is then set equal to base rate, so markup is dropped from every future estimate that pulls this rate, and the line is left out of the percent-of-payroll base.",
};

/**
 * The basis line under a budget row, in the client's words.
 *
 * app/budget/[token]/page.tsx printed `rateType.toLowerCase()`, so seven of the
 * eleven RateType values reached the client as the stored key: "1 x 1
 * percent_of_btl" on a production fee or an insurance row, which are ordinary
 * lines in a real budget.
 *
 * Percent rows return the label alone. Quantity and days do not apply to them,
 * and RATE_TYPE_LABELS would have rendered "1 x 1% BTL", which reads as a rate
 * of one percent when the stored rate is something else entirely. A wrong
 * number on a budget a client is reading is worse than a raw key.
 */
export function formatBudgetRateBasis(
  rateType: RateType | string,
  quantity: number,
  days: number,
): string {
  if ((PERCENT_RATE_TYPES as readonly string[]).includes(rateType as string)) {
    return RATE_TYPE_PLAIN_LABELS[rateType as RateType] ?? "";
  }
  const suffix = RATE_TYPE_LABELS[rateType as RateType] ?? "";
  return `${quantity} x ${days} ${suffix}`.trim();
}

/**
 * Format a rate value for display.
 * - PER_MILE: converts cents to dollars ($0.72/mi)
 * - Percentage types: shows as percentage (25% BTL)
 * - All others: shows as dollars ($1,200/day)
 */
export function formatRate(
  rate: number,
  rateType: RateType | string,
  unitLabel?: string | null
): string {
  const suffix = unitLabel || RATE_TYPE_LABELS[rateType as RateType] || "";
  if (rateType === "PER_MILE") return `$${(rate / 100).toFixed(2)}/mi`;
  if ((rateType as string).startsWith("PERCENT_OF_")) return `${rate}${suffix}`;
  return `$${rate.toLocaleString()}${suffix}`;
}

/**
 * Which plans the Stripe billing portal may offer a workspace.
 *
 * The portal's plan switcher never asks Production Engine whether a team fits
 * the plan it picks, and the subscription sync applies whatever plan Stripe
 * reports. A five-person Studio team could move to Solo and keep all five
 * members, and a Studio workspace with twelve live jobs could move to Producer
 * and keep them all live, because seat and job limits only stop new invites
 * and new jobs.
 *
 * So the portal is opened with one of several Production Engine
 * configurations, chosen when the session opens. Each offers a suffix of the
 * plan ladder: the cheapest plan the team fits (its "floor") and every plan
 * above it. Upgrades stay one click away; downgrades the team does not fit are
 * simply not listed. A team no paid plan fits gets a configuration with plan
 * switching off (card, invoices and cancel still work).
 *
 * One plan is sold now, so the ladder has one rung and every team fits it
 * (unlimited seats and jobs). The founding variant below stays as code but
 * builds nothing: its plan, Studio, is retired and off the ladder, and
 * lib/billing/portal-fit.ts opens the standard configuration for everyone.
 *
 * Founders got a variant whose Studio entry was the founding price ($199 a
 * month for life) instead of the list price. A founding price must never
 * appear in a configuration a non-founder can open, or anyone could switch to
 * Studio at $199 in the portal; assertFoundingPricesOnlyForFounders enforces
 * that before the script writes anything (scripts/stripe-portal-floors.ts).
 *
 * The configurations live in Stripe, created by that script, and reach the app
 * as one JSON map in STRIPE_PORTAL_CONFIGURATIONS. Unset, the portal keeps the
 * single configuration it always used (STRIPE_PORTAL_CONFIGURATION_ID), so
 * merging this changes nothing until the configurations exist.
 *
 * Storage is not part of the fit yet: paid plans have no storage cap to fit.
 */
import { allowsExtraSeats, SOLD_PLAN_KEYS, type PaidPlanKey } from "./catalog";

export type PortalFloor = PaidPlanKey | "NONE";
export type PortalVariant = "standard" | "founding";

/**
 * Cheapest first. A floor offers its plan and every plan after it. Only sold
 * plans are on it, so the portal can never switch a workspace onto a retired
 * tier's price.
 */
export const PORTAL_LADDER: readonly PaidPlanKey[] = SOLD_PLAN_KEYS;

/** The plan whose price a founder pays less for. PRODUCTION is the plan named Studio. */
const FOUNDING_PLAN: PaidPlanKey = "PRODUCTION";

export interface PlanPrices {
  product: string;
  monthly?: string;
  yearly?: string;
}

export interface PortalCatalog {
  /** A plan with no prices (Solo before it is sold) is left out of every configuration. */
  plans: Partial<Record<PaidPlanKey, PlanPrices>>;
  /** Studio's founding prices. They sit on the Studio product. */
  founding?: { monthly?: string; yearly?: string };
}

export interface PortalProduct {
  product: string;
  prices: string[];
}

export interface PortalConfigurationSpec {
  key: string;
  variant: PortalVariant;
  floor: PortalFloor;
  /** False means the switcher is off: no plan can be chosen in the portal. */
  switching: boolean;
  products: PortalProduct[];
}

export function portalConfigurationKey(variant: PortalVariant, floor: PortalFloor): string {
  return `${variant}:${floor}`;
}

function pricesOf(set: { monthly?: string; yearly?: string } | undefined): string[] {
  return [set?.monthly, set?.yearly].filter((id): id is string => Boolean(id));
}

/* Plans can share a Stripe product (the base plans live on one), and the
   portal takes each product once, so prices are gathered per product in
   ladder order. */
function productsFor(
  catalog: PortalCatalog,
  variant: PortalVariant,
  floor: PaidPlanKey,
): PortalProduct[] {
  const products: PortalProduct[] = [];
  for (const plan of PORTAL_LADDER.slice(PORTAL_LADDER.indexOf(floor))) {
    const set = catalog.plans[plan];
    if (!set) continue;
    const prices =
      variant === "founding" && plan === FOUNDING_PLAN ? pricesOf(catalog.founding) : pricesOf(set);
    if (prices.length === 0) continue;
    const entry = products.find((candidate) => candidate.product === set.product);
    if (entry) entry.prices.push(...prices);
    else products.push({ product: set.product, prices });
  }
  return products;
}

function hasFoundingPrices(catalog: PortalCatalog): boolean {
  return pricesOf(catalog.founding).length > 0;
}

/**
 * Every configuration the portal can be opened with. Founder variants exist
 * only for floors at or below Studio, and only once founding prices exist;
 * above Studio a founder sees what everyone sees.
 */
export function planPortalConfigurations(catalog: PortalCatalog): PortalConfigurationSpec[] {
  const specs: PortalConfigurationSpec[] = [];
  const variants: PortalVariant[] = hasFoundingPrices(catalog) ? ["standard", "founding"] : ["standard"];
  for (const variant of variants) {
    for (const floor of PORTAL_LADDER) {
      // No founding variant unless the founding plan is still sold, at or above this floor.
      if (
        variant === "founding" &&
        (!PORTAL_LADDER.includes(FOUNDING_PLAN) ||
          PORTAL_LADDER.indexOf(floor) > PORTAL_LADDER.indexOf(FOUNDING_PLAN))
      ) {
        continue;
      }
      const products = productsFor(catalog, variant, floor);
      specs.push({
        key: portalConfigurationKey(variant, floor),
        variant,
        floor,
        switching: products.length > 0,
        products,
      });
    }
  }
  specs.push({
    key: portalConfigurationKey("standard", "NONE"),
    variant: "standard",
    floor: "NONE",
    switching: false,
    products: [],
  });
  assertFoundingPricesOnlyForFounders(specs, catalog);
  return specs;
}

/** Throws if any configuration a non-founder can open lists a founding price. */
export function assertFoundingPricesOnlyForFounders(
  specs: readonly PortalConfigurationSpec[],
  catalog: PortalCatalog,
): void {
  const founding = new Set(pricesOf(catalog.founding));
  if (founding.size === 0) return;
  for (const spec of specs) {
    if (spec.variant === "founding") continue;
    for (const entry of spec.products) {
      const leaked = entry.prices.find((price) => founding.has(price));
      if (leaked) {
        throw new Error(
          `Portal configuration ${spec.key} would offer the founding price ${leaked} to every customer.`,
        );
      }
    }
  }
}

export interface PlanLimits {
  includedSeats: number;
  /** Null is unlimited. */
  activeProjectLimit: number | null;
}

export interface PortalFitInput {
  /** Active billable members plus unexpired invites, as Checkout counts them. */
  usedSeats: number;
  /** Extra seats already on the subscription. They carry over only to plans that sell extra seats. */
  extraSeats: number;
  /** Live jobs, as the live-job limit counts them. */
  liveJobs: number;
  limits: Record<PaidPlanKey, PlanLimits>;
}

/** Whether a team fits a plan: its people within the plan's seats, its live jobs within the limit. */
export function teamFitsPlan(plan: PaidPlanKey, input: PortalFitInput): boolean {
  const limits = input.limits[plan];
  const seats = limits.includedSeats + (allowsExtraSeats(plan) ? Math.max(0, input.extraSeats) : 0);
  if (input.usedSeats > seats) return false;
  return limits.activeProjectLimit == null || input.liveJobs <= limits.activeProjectLimit;
}

/** The cheapest plan the team fits, or NONE when no paid plan does. */
export function portalFloor(input: PortalFitInput): PortalFloor {
  return PORTAL_LADDER.find((plan) => teamFitsPlan(plan, input)) ?? "NONE";
}

/** STRIPE_PORTAL_CONFIGURATIONS: a JSON object of configuration key to bpc_ id. Anything else reads as empty. */
export function parsePortalConfigurationMap(raw: string | undefined): Record<string, string> {
  if (!raw?.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const map: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string" && value.startsWith("bpc_")) map[key] = value;
    }
    return map;
  } catch {
    return {};
  }
}

/**
 * The configuration to open. A founder variant falls back to the standard one
 * for the same floor (above Studio they are the same), and a missing floor
 * falls back to the switcher-off configuration rather than to the old
 * unrestricted one. Undefined only when the map is empty.
 */
export function choosePortalConfiguration(
  map: Record<string, string>,
  variant: PortalVariant,
  floor: PortalFloor,
): string | undefined {
  return (
    map[portalConfigurationKey(variant, floor)] ??
    map[portalConfigurationKey("standard", floor)] ??
    map[portalConfigurationKey("standard", "NONE")]
  );
}

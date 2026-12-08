/**
 * THE THREE IN-PAGE SUB-NAVS, AS ONE REGISTRY.
 *
 * `lib/app-nav.ts` is the sidebar. It stops at the row: Money is one row,
 * Wrap is one row, and Traffic is one row inside Projects. Behind each of those
 * three rows is a second menu that the pages render themselves, and until this
 * file existed those menus were written out three times in three components
 * with no shared source and nothing checking them.
 *
 * WHY THAT MATTERED MORE THAN IT LOOKS.
 *
 * The guidance registry's rule is "one entry per destination in the menu", and
 * the gate that enforces it walked APP_NAV. A sub-nav tab is a destination in a
 * menu by every test a producer would apply and by none that the code applied,
 * so all fourteen of them inherited their parent's written page by URL prefix:
 * a producer standing on "Getting paid" opened the guidance and read a
 * confident paragraph about Money. That is the same failure Sessions and
 * Estimator Rates had before #216, at four times the scale, and the reason it
 * survived #216 is that the rule excluded it by wording rather than by intent.
 *
 * Money's six tabs are the sharpest case. "Invoices", "Cash" and "Getting paid"
 * are three nouns for three genuinely different questions, and nothing on
 * screen said which was which.
 *
 * WHAT THIS FILE IS FOR.
 *
 * One list per cluster, imported by the component that draws the menu AND by
 * tests/platform/page-guidance.test.ts, which walks it exactly the way it walks
 * APP_NAV. Adding a tab to a sub-nav therefore fails the build until the tab
 * has a written page of its own. That is the whole point: the next silent tab
 * cannot ship.
 *
 * These are NOT sidebar rows and must never be spliced into APP_NAV. The
 * sidebar is a filing cabinet of thirteen rows a producer navigates by muscle
 * memory; adding fourteen more would make the menu the thing you have to learn
 * before you can use the product.
 *
 * The parent's own href is the first destination in each list, because each of
 * these menus offers a way back to its hub. It already has a guidance entry, so
 * it passes the gate on the entry that describes it.
 */

export interface SubnavDestination {
  /**
   * The active-state discriminator the drawing component is handed. It exists
   * so a tab can be marked as the current one, which is the cheapest possible
   * answer to "where am I" and which Traffic's nav did not have at all.
   */
  readonly key: string;
  readonly label: string;
  readonly href: string;
}

export interface AppSubnav {
  readonly id: string;
  /** The accessible name of the `<nav>`, so a screen reader can tell the three apart. */
  readonly ariaLabel: string;
  /** The APP_NAV row this cluster hangs off. */
  readonly parentHref: string;
  readonly destinations: readonly SubnavDestination[];
}

/**
 * Money. Six tabs, and the labels are deliberately plain English rather than
 * accounting terms: "Getting paid" not "Accounts receivable", "Bills" not
 * "Procurement", "Crew pay" not "Payroll". The route names underneath still
 * carry the old vocabulary, which is why /app/financials/revenue is the tab a
 * producer reads as "Getting paid".
 */
export const MONEY_SUBNAV = {
  id: "money",
  ariaLabel: "Money sections",
  parentHref: "/app/financials",
  destinations: [
    { key: "overview", label: "Summary", href: "/app/financials" },
    { key: "invoices", label: "Invoices", href: "/app/financials/invoices" },
    { key: "treasury", label: "Cash", href: "/app/financials/cashflow" },
    { key: "revenue", label: "Getting paid", href: "/app/financials/revenue" },
    { key: "procurement", label: "Bills", href: "/app/financials/procurement" },
    { key: "payroll", label: "Crew pay", href: "/app/financials/payroll" },
    { key: "tax", label: "1099 prep", href: "/app/financials/1099" },
  ],
} as const satisfies AppSubnav;

/** Wrap. Five queues plus the hub, in the order a job is actually closed. */
export const WRAP_SUBNAV = {
  id: "wrap",
  ariaLabel: "Wrap sections",
  parentHref: "/app/wrap",
  destinations: [
    { key: "wrap", label: "Wrap", href: "/app/wrap" },
    { key: "issues", label: "Issues", href: "/app/wrap/issues" },
    { key: "actualization", label: "Actuals", href: "/app/wrap/actualization" },
    { key: "closeouts", label: "Closeouts", href: "/app/wrap/closeouts" },
    { key: "billing", label: "Billing", href: "/app/wrap/billing" },
    { key: "collections", label: "Chase Log", href: "/app/wrap/collections" },
  ],
} as const satisfies AppSubnav;

/** Post. Three siblings plus the hub. The URLs still say /app/traffic. */
export const TRAFFIC_SUBNAV = {
  id: "traffic",
  ariaLabel: "Post sections",
  parentHref: "/app/traffic",
  destinations: [
    { key: "traffic", label: "Post", href: "/app/traffic" },
    { key: "versions", label: "Versions", href: "/app/traffic/versions" },
    { key: "qc", label: "QC", href: "/app/traffic/qc" },
    { key: "rights", label: "Rights", href: "/app/traffic/rights" },
  ],
} as const satisfies AppSubnav;

export const APP_SUBNAVS = [
  MONEY_SUBNAV,
  WRAP_SUBNAV,
  TRAFFIC_SUBNAV,
] as const satisfies readonly AppSubnav[];

export type MoneySubnavKey = (typeof MONEY_SUBNAV)["destinations"][number]["key"];
export type WrapSubnavKey = (typeof WRAP_SUBNAV)["destinations"][number]["key"];
export type TrafficSubnavKey = (typeof TRAFFIC_SUBNAV)["destinations"][number]["key"];

/**
 * Where a sub-nav destination sits, as the labels a producer reads.
 *
 * `subnavTrailFor("/app/financials/revenue")` is `["Money", "Getting paid"]`.
 *
 * This is the sub-nav half of `navTrailFor` in lib/app-nav.ts and it exists for
 * the same reason: the guidance panel prints "In the menu: ..." so a reader can
 * find the surface again, and a hand-typed string would go stale the first time
 * a tab was renamed. Matching is by EXACT href, like the sidebar version.
 */
export function subnavTrailFor(
  href: string,
  parentLabelFor: (parentHref: string) => string[] | null,
): string[] | null {
  for (const subnav of APP_SUBNAVS) {
    for (const destination of subnav.destinations) {
      if (destination.href !== href) continue;
      const parentTrail = parentLabelFor(subnav.parentHref);
      if (!parentTrail) return null;
      // The hub is its own destination; it does not sit under itself.
      if (destination.href === subnav.parentHref) return parentTrail;
      return [...parentTrail, destination.label];
    }
  }
  return null;
}

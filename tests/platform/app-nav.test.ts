/**
 * Nav-source contract (Phase 2). The tenant shell's desktop sidebar and mobile
 * drawer must render from ONE nav source (lib/app-nav.ts) and that source must
 * hold exactly the earned V1 set: no speculative items, no external links, no
 * route that does not exist. These are the No-Dashboard-Theater Rule 4 checks
 * expressed as a merge barrier.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ACCOUNT_MENU_LABEL,
  ACCOUNT_NAV,
  APP_NAV,
  APP_NAV_SECTION_LABELS,
  isAppNavItemActive,
  navTrailFor,
  sectionTabsFor,
  sidebarRows,
  type AppNavItem,
} from "../../lib/app-nav";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

/**
 * The earned V1 nav, documented in lib/app-nav.ts and the Phase 2 findings:
 * the two real, working tenant surfaces today. If a later phase adds an item,
 * it updates this pin deliberately, so the array can never grow by accident.
 */
const EARNED: AppNavItem[] = [
  {
    label: "Bids",
    href: "/app/project-engine",
    section: "win",
    tabs: true,
    children: [
      { label: "Pipeline", href: "/app/project-engine", exact: true },
      { label: "Estimates", href: "/app/estimates", exact: true, landing: true },
      { label: "New Job", href: "/app/project-engine/new", tabGroup: "New bid" },
      { label: "AI Estimate", href: "/app/estimator", tabGroup: "New bid" },
      { label: "Price a Brief", href: "/app/estimator/intake", tabGroup: "New bid" },
    ],
  },
  {
    label: "Projects",
    href: "/app/production/projects",
    section: "run",
    tabs: true,
    detailHasOwnTabs: true,
    children: [
      { label: "All Projects", href: "/app/production/projects", exact: true },
      { label: "On Set", href: "/app/on-set" },
      { label: "Pre-Pro", href: "/app/pre-pro" },
      { label: "Deliverables", href: "/app/production/deliverables" },
      { label: "Post", href: "/app/traffic" },
      { label: "Wrap", href: "/app/wrap" },
      { label: "Client Requests", href: "/app/portal/requests" },
    ],
  },
  { label: "Calendar", href: "/app/production/calendar", section: "run" },
  {
    label: "Crew",
    href: "/app/crew",
    section: "run",
    tabs: true,
    children: [
      { label: "Roster", href: "/app/crew", exact: true },
      { label: "Crew Invoices", href: "/app/crew-invoices" },
    ],
  },
  { label: "Money", href: "/app/financials", section: "close" },
  {
    label: "Contacts",
    href: "/app/people",
    section: "shop",
    tabs: true,
    children: [
      { label: "Contacts", href: "/app/people" },
      { label: "Locations", href: "/app/locations" },
      { label: "Vendors", href: "/app/vendors", exact: true },
      { label: "Quotes", href: "/app/vendors/quotes" },
      { label: "Network", href: "/app/network" },
    ],
  },
  {
    label: "Files",
    href: "/app/documents",
    section: "shop",
    tabs: true,
    children: [
      { label: "My documents", href: "/app/documents" },
      { label: "Templates", href: "/app/documents/templates", exact: true },
      { label: "Company files", href: "/app/library" },
    ],
  },
  { label: "Gear", href: "/app/gear", section: "shop" },
];

/**
 * The account menu behind the member's name. Pinned the same way, so a row
 * cannot drift between the two menus without this file saying so.
 */
const ACCOUNT_EARNED: AppNavItem[] = [
  { label: "Getting Started", href: "/app/getting-started" },
  {
    label: "Company Settings",
    href: "/app/system",
    tabs: true,
    children: [
      { label: "Users", href: "/app/system/users" },
      { label: "Signed-in Devices", href: "/app/system/sessions" },
      { label: "Import", href: "/app/system/import" },
      { label: "Company Profile", href: "/app/system/workspace" },
      { label: "Integrations", href: "/app/system/integrations" },
      { label: "Plan & Billing", href: "/app/settings" },
      { label: "Rate Catalog", href: "/app/estimates/catalog" },
      { label: "Estimator Rates", href: "/app/estimates/rate-card" },
      { label: "Reference", href: "/app/reference" },
    ],
  },
  { label: "Account", href: "/app/account" },
];

test("nav is exactly the earned V1 set (no speculative items)", () => {
  assert.deepEqual(APP_NAV, EARNED);
});

test("the account menu is exactly its earned set, and shares no href with the sidebar", () => {
  assert.deepEqual(ACCOUNT_NAV, ACCOUNT_EARNED);
  const hrefs = (items: readonly AppNavItem[]): string[] =>
    items.flatMap((item) => [item.href, ...hrefs(item.children ?? [])]);
  const sidebar = new Set(hrefs(APP_NAV));
  for (const href of hrefs(ACCOUNT_NAV)) {
    assert.ok(!sidebar.has(href), `${href} is in both menus`);
  }
});

test("a path in the account menu is printed as one", () => {
  assert.deepEqual(navTrailFor("/app/system/users"), [
    ACCOUNT_MENU_LABEL,
    "Company Settings",
    "Users",
  ]);
  assert.deepEqual(navTrailFor("/app/estimates"), ["Bids", "Estimates"]);
});

test("every top-level row names a section key, and no child row does", () => {
  const sectionKeys = Object.keys(APP_NAV_SECTION_LABELS);
  for (const item of APP_NAV) {
    assert.ok(
      typeof item.section === "string" && sectionKeys.includes(item.section),
      `${item.label} must carry a section that is a key of APP_NAV_SECTION_LABELS`,
    );
    for (const child of item.children ?? []) {
      assert.ok(
        !("section" in child) || child.section === undefined,
        `${child.label} is a child row and must not carry a section`,
      );
    }
  }
});

test("sections are contiguous and appear in job order", () => {
  const order = ["win", "run", "close", "shop"];
  const seen = new Set<string>();
  let previousIndex = -1;
  for (const item of APP_NAV) {
    const section = item.section as string;
    const index = order.indexOf(section);
    assert.ok(index >= 0, `${section} must be one of ${order.join(", ")}`);
    if (section !== order[previousIndex]) {
      assert.ok(
        !seen.has(section),
        `section ${section} reappeared after it had already ended`,
      );
      seen.add(section);
      assert.ok(
        index > previousIndex,
        `section ${section} appears out of job order`,
      );
      previousIndex = index;
    }
  }
});

test("every nav href is an in-app route under /app (no external links)", () => {
  for (const item of APP_NAV) {
    assert.ok(
      !/^https?:\/\//i.test(item.href),
      `${item.label} must not be an external URL`,
    );
    assert.match(
      item.href,
      /^\/app(\/|$)/,
      `${item.label} must live under /app`,
    );
  }
});

test("no duplicate hrefs or labels", () => {
  assert.equal(
    new Set(APP_NAV.map((i) => i.href)).size,
    APP_NAV.length,
    "duplicate href",
  );
  assert.equal(
    new Set(APP_NAV.map((i) => i.label)).size,
    APP_NAV.length,
    "duplicate label",
  );
});

test("active-state resolver: exact items match only their own route", () => {
  const dashboard: AppNavItem = {
    label: "Dashboard",
    href: "/app",
    exact: true,
  };
  const estimator: AppNavItem = { label: "Estimator", href: "/app/estimator" };
  assert.ok(isAppNavItemActive("/app", dashboard));
  assert.ok(
    !isAppNavItemActive("/app/estimator", dashboard),
    "exact item must not match a child route",
  );
  assert.ok(isAppNavItemActive("/app/estimator", estimator));
  assert.ok(
    isAppNavItemActive("/app/estimator/anything", estimator),
    "prefix item matches nested routes",
  );
});

test("desktop sidebar and mobile drawer render from the ONE nav source", () => {
  // AppNav is the single renderer of APP_NAV; both the sidebar and the drawer
  // delegate to it, so the two surfaces provably cannot drift.
  const appNav = readFileSync(
    path.join(ROOT, "components/app/AppNav.tsx"),
    "utf8",
  );
  assert.match(
    appNav,
    /from ["']@\/lib\/app-nav["']/,
    "AppNav must import the nav source",
  );
  assert.match(appNav, /\bAPP_NAV\b/, "AppNav must render APP_NAV");

  const sidebar = readFileSync(
    path.join(ROOT, "components/app/AppSidebar.tsx"),
    "utf8",
  );
  const drawer = readFileSync(
    path.join(ROOT, "components/app/AppDrawer.tsx"),
    "utf8",
  );
  assert.match(
    sidebar,
    /\bAppNav\b/,
    "desktop sidebar must render the shared AppNav",
  );
  assert.match(
    drawer,
    /\bAppNav\b/,
    "mobile drawer must render the shared AppNav",
  );
});

const OWNER = {
  role: "OWNER",
  sections: [
    "crm", "pipeline", "estimates", "production", "pre_pro", "shoot", "wrap",
    "financials", "crew_invoices", "crew", "documents", "library",
    "resources", "portal", "system",
  ],
} as const;

test("an owner's sidebar draws every tabs group as one row", () => {
  const labels = sidebarRows(APP_NAV, OWNER).map((row) => row.label);
  assert.deepEqual(labels, [
    "Bids", "Projects", "Calendar", "Crew", "Money", "Contacts", "Files",
    "Gear",
  ]);
});

test("a tab the member can open behind a parent they cannot becomes its own row", () => {
  // The approved access rule: a bookkeeper granted Crew Invoices and not the
  // roster must still have a row to click.
  const rows = sidebarRows(APP_NAV, {
    role: "MEMBER",
    sections: ["crew_invoices"],
  });
  assert.deepEqual(rows, [
    { label: "Crew Invoices", href: "/app/crew-invoices", section: "run" },
  ]);

  // Estimates without Pipeline: the tabs they hold, flat, and no tabGroup key.
  const estimator = sidebarRows(APP_NAV, { role: "MEMBER", sections: ["estimates"] });
  assert.ok(estimator.every((row) => !("tabGroup" in row)));
  assert.ok(estimator.some((row) => row.href === "/app/estimates"));
});

test("the tab strip follows the page and only offers tabs the member can open", () => {
  assert.deepEqual(
    sectionTabsFor("/app/crew-invoices/abc", OWNER)?.tabs.map((tab) => tab.label),
    ["Roster", "Crew Invoices"],
  );
  assert.equal(sectionTabsFor("/app/crew-invoices", { role: "MEMBER", sections: ["crew_invoices"] }), null);
  assert.equal(sectionTabsFor("/app/financials", OWNER), null);
  assert.equal(
    sectionTabsFor("/app/production/projects", OWNER)?.tabs.length,
    7,
  );
  assert.equal(sectionTabsFor("/app/wrap/closeouts", OWNER)?.label, "Projects");
  // A single project carries its own tab bar; no strip above it.
  assert.equal(sectionTabsFor("/app/production/projects/abc/wrap", OWNER), null);
  assert.equal(sectionTabsFor("/app/estimates/catalog", OWNER)?.label, "Company Settings");
  assert.equal(sectionTabsFor("/app/estimator/intake", OWNER)?.label, "Bids");
});

test("a wrap-only coordinator still gets a Wrap row", () => {
  assert.deepEqual(sidebarRows(APP_NAV, { role: "MEMBER", sections: ["wrap"] }), [
    { label: "Wrap", href: "/app/wrap", section: "run" },
  ]);
});

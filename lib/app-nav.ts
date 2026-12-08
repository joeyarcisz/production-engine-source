import {
  decidePathAccess,
  type MembershipAuthority,
} from "./section-permissions";

export type AppNavSection = "win" | "run" | "close" | "shop" | "platform";

/**
 * The heading printed above each top-level section, or `null` for a section
 * that reads fine with no heading at all.
 */
export const APP_NAV_SECTION_LABELS: Record<AppNavSection, string | null> = {
  win: "Win the work",
  run: "Run the job",
  close: "Close it out",
  shop: "Your shop",
  platform: "Platform",
};

export type AppNavItem = {
  label: string;
  href: string;
  exact?: boolean;
  /**
   * Which stage of a job this TOP-LEVEL row belongs to. Set on every
   * top-level row, not just the first of a run, because `filterAppNav` can
   * drop any single row for a membership that lacks it, and a heading must
   * never be orphaned from the row that was supposed to justify it appearing.
   * Not set on children: a heading is a top-level concept only.
   *
   * This grants nothing. Access is still decided by `decidePathAccess` from
   * the row's href, exactly as before; `section` only tells the renderer
   * where to draw a divider.
   */
  section?: AppNavSection;
  /**
   * The row to land on when this group is the first one a membership can open.
   *
   * It CANNOT GRANT ANYTHING, and that is what keeps it from being a second
   * authority over access. `firstOpenAppHref` still puts every candidate
   * through `decidePathAccess`, so this only chooses between rows that check
   * has already approved. A flag on a row the membership cannot open is
   * ignored, not obeyed.
   *
   * It exists because sibling order answers "what should this menu read like",
   * and landing answers "where should somebody be put down", and those are not
   * always the same question. Estimator sits before Estimates on purpose: it is
   * beside New Intake because the two are the doors into a job and Getting
   * Started teaches the difference between them. But an `estimates`-only
   * membership arriving at /app was then dropped on a paste-your-brief box
   * every morning instead of on the list of what they have already priced.
   *
   * Only worth setting where a group has more than one row a single grant can
   * open. Everywhere else the group's own href or its one visible child is
   * already the answer, so today exactly one row carries it.
   */
  landing?: boolean;
  /**
   * A group whose children are TABS ON THE PAGE, not rows in the sidebar.
   *
   * The sidebar draws the group as one row that opens the parent href, and
   * the shell draws the children as a tab strip across the top of every page
   * in the group (components/app/AppSectionTabs.tsx). The children stay in
   * this list, so `filterAppNav`, `navTrailFor`, rule 2 and every test that
   * walks the menu see exactly what they saw when the children were rows.
   *
   * ONE ACCESS EXCEPTION, from `sidebarRows`: when a membership cannot open
   * the parent href but can open a child, the children it can open come back
   * as rows of their own. A bookkeeper granted Crew Invoices and not the
   * roster gets a Crew Invoices row, instead of a Crew row that 404s.
   */
  tabs?: boolean;
  /**
   * Only on a `tabs` group. The strip is drawn only on a page one of its
   * tabs owns, not on every page under the group's own href. Projects needs
   * it: a single project's pages sit under /app/production/projects and
   * carry that project's own tab bar, and a second strip above it with no
   * tab lit would be two menus competing for the same row of attention.
   */
  detailHasOwnTabs?: boolean;
  /**
   * Only on a child of a `tabs` group. Adjacent children with the same value
   * draw as one dropdown tab carrying this label, so three ways to start the
   * same thing read as one door with a choice rather than three tabs.
   */
  tabGroup?: string;
  children?: AppNavItem[];
};

/**
 * WHAT EARNS A ROW HERE.
 *
 * Two rules, and the second one is new. Between them they decide the whole set,
 * so a later page does not need a judgement call about whether it "feels"
 * top-level.
 *
 * 1. NO SPECULATIVE ROWS. A row must point at a real, working page. This has
 *    been true since Phase 2 and tests/platform/app-nav.test.ts pins it.
 *
 * 2. EVERY GRANTED SECTION MUST BE REACHABLE FROM THE MENU. `APP_SECTIONS` in
 *    lib/section-permissions.ts is the list of authorities a workspace owner
 *    can hand out. A section with no nav entry means an owner can grant a
 *    coordinator exactly that section and the coordinator opens the app to a
 *    sidebar with nothing in it, because `filterAppNav` correctly drops every
 *    row they cannot reach. `wrap`, `crew` and `crew_invoices` were in that
 *    state: six wrap pages navigable only from a sub-nav rendered BY those
 *    same pages, and a crew roster whose only inbound link was the cancel
 *    button on its own form. tests/platform/app-nav.test.ts now asserts the
 *    rule, so a new section cannot ship menu-invisible.
 *
 * A route that is a detail page, a `new` form reached from its own list, a
 * redirect shim, or a design preview is CORRECTLY absent. Rule 2 is about
 * authorities, not about URL count.
 *
 * The top level now follows the job: win the work, run it, close it out.
 * Reference material a producer opens less often sits below that in its own
 * "Your shop" group. Workspace administration, the member's own account and
 * Getting Started are not here at all: they live in ACCOUNT_NAV below.
 * Every group starts CLOSED: the old set forced three groups open by default,
 * which put roughly 31 rows in front of a first login before anyone had asked
 * for one.
 *
 * ONE LABEL WAS RENAMED: the first group was "Project Engine" and is now
 * "Bids". It sat one section away from "Projects" and the two read as the same
 * thing. A job is a bid until the client awards it and a project after, which
 * is the line this menu draws between its first two sections. The URLs under
 * /app/project-engine did not move, and neither did the component and module
 * names, so nothing bookmarked or linked breaks. Every other label reads
 * exactly as it did, so `navTrailFor`'s output and the Getting Started copy
 * that quotes them stay true.
 */
export const APP_NAV: AppNavItem[] = [
  {
    label: "Bids",
    href: "/app/project-engine",
    section: "win",
    tabs: true,
    children: [
      { label: "Pipeline", href: "/app/project-engine", exact: true },
      // `landing`, and the only row in the menu that carries it. A membership
      // granted Estimates and nothing else lands on the work it has already
      // priced rather than on a blank brief box. See `AppNavItem.landing`.
      {
        label: "Estimates",
        href: "/app/estimates",
        exact: true,
        landing: true,
      },
      // THE THREE DOORS. All three start a job from a brief and all three
      // write a Brief row. New Intake is the form that also files the job as a
      // deal in the pipeline; Estimator is the one box that answers with three
      // priced paths; Scope Read takes a file and answers with a single scope
      // inside a Low/Base/High band. They share one "New bid" tab, because
      // they are one decision: how do you want to start.
      { label: "New Job", href: "/app/project-engine/new", tabGroup: "New bid" },
      { label: "AI Estimate", href: "/app/estimator", tabGroup: "New bid" },
      { label: "Price a Brief", href: "/app/estimator/intake", tabGroup: "New bid" },
    ],
  },
  /* Projects took in every cross-project desk: pre-production, what is owed
     to clients (Deliverables), post and delivery (Post), closing out
     (Wrap), and what clients have asked for. Each is a list across every
     job, so each is a tab on the project list rather than a row of its own.
     Post and Wrap still draw their own second-level tabs on their pages
     (lib/app-subnav.ts); those are the insides of one desk, and the strip
     here is which desk you are at. Work on ONE job lives inside the project,
     which has had its own Pre-Pro, Post and Wrap tabs all along. */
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
  /* Beside Projects because a shoot day is a date before it is anything else.
     It used to sit between Rentals and System, eleven rows from the jobs it
     schedules. */
  { label: "Calendar", href: "/app/production/calendar", section: "run" },
  {
    // Rule 2: `crew` and `crew_invoices` are two separate grants over one
    // noun, so one row carries both. `filterAppNav` drops whichever child the
    // membership cannot reach and keeps the parent while either survives.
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
  /* Contacts took in the old Resources group. People, the places a job
     shoots, the vendors it buys from and the network it borrows from are all
     directories a producer looks someone up in, and five tabs on one page
     read as one place where two sidebar groups read as two. */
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
 * THE ACCOUNT MENU, opened from the member's name in the top bar.
 *
 * The sidebar is for the work. Rows that are about the workspace or the
 * person rather than a job live here instead, the way most production tools
 * put them behind the avatar: Getting Started, workspace settings, and the
 * member's own account. They left the sidebar together, and the sidebar lost
 * nine rows without losing a destination.
 *
 * It is the same kind of list as APP_NAV and goes through the same
 * `filterAppNav`, so rule 2 above holds across both menus together: a section
 * with a row here is reachable, and a member granted `system` alone still has
 * somewhere to click. `navTrailFor` prints a path in this menu starting with
 * ACCOUNT_MENU_LABEL, which is also the menu button's accessible name, so the
 * Getting Started copy tells a reader which of the two menus to open.
 */
export const ACCOUNT_MENU_LABEL = "Account menu";

export const ACCOUNT_NAV: AppNavItem[] = [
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
      /* Rule 2, and the most expensive instance of it found so far.
         /app/settings is the ONLY surface in the product that renders
         BillingSettings, so it is the only place a workspace can see its plan,
         its seat count, its trial end date, or open Stripe to pay. It had no
         row here. Its entire inbound link set was one line on /app/financials
         and two inside UsersManager, which renders on /app/system/users.

         Signup creates a 14-day trial (lib/signup/service.ts). So a self-serve
         workspace was given a trial and no clickable path to the screen that
         ends it. section-permissions already files /app/settings under
         `system`, so this row grants nothing new; it just admits the page
         exists. Named for what a producer wants, not for the route: "Settings"
         beside "Workspace" would have been two rows that sound identical. */
      { label: "Plan & Billing", href: "/app/settings" },
      /* The two price lists and the reference tables are set up once and
         read by everything else, which is what this group is for. Rate
         Catalog holds the line items a producer places on an estimate by
         hand; Estimator Rates holds what the AI estimator reads before it
         writes one. The label names the consumer, which is the whole
         difference between them. */
      { label: "Rate Catalog", href: "/app/estimates/catalog" },
      { label: "Estimator Rates", href: "/app/estimates/rate-card" },
      { label: "Reference", href: "/app/reference" },
    ],
  },
  /* Rule 2 in spirit rather than in letter. `/app/account` is not a section:
     it is UNGATED in lib/section-permissions.ts, with the reason "the member's
     own profile and password", so every member is entitled to it. It still had
     the exact failure rule 2 exists to prevent. Its only inbound link in the
     whole product sat on /app/system, a page most members cannot open, so a
     member could not reach their own password screen by clicking anything.

     It is also where `requireSystemPageAdmin()` redirects a member who opens an
     owner-only screen, and landing on a page with no row in the menu means
     nothing highlights and the sidebar disagrees with where you are. Last,
     after Workspace settings, because it is the smallest scope on the menu:
     settings change the company, this changes only you. */
  { label: "Account", href: "/app/account" },
];

/**
 * Drop the nav entries a membership cannot open.
 *
 * The authority for an entry is DERIVED from its href through the same
 * `decidePathAccess` the two enforcement seams use, rather than annotated on
 * each item. That is what keeps the menu honest: a link cannot advertise access
 * the gate would refuse, and a nav entry added later inherits its requirements
 * from the URL it points at without anyone remembering to label it.
 *
 * WHY THIS TAKES A ROLE AND NOT JUST A LIST OF SECTIONS. It used to take the
 * sections alone, and that made the derivation above only half true. Several
 * pages are guarded by ROLE rather than section, `requireSystemPageAdmin()`
 * on the six System screens and on Sales Force, and a filter that could only
 * see sections could not see them. A member granted `system` was shown the
 * System row, clicked Sessions, and was redirected to /app/account. The row was
 * never openable by them. The requirement now lives in ADMIN_PATHS beside the
 * section tables, so deriving from the href picks it up like anything else, and
 * this function did not need to learn what a role is.
 *
 * A parent with children survives when any child survives, even if its own
 * href is denied, the parent renders as a disclosure button rather than a
 * link (components/app/AppNav.tsx), so keeping it exposes nothing. A parent
 * whose children are all denied disappears with them. That is what leaves a
 * non-admin member holding `system` with a Workspace settings row containing
 * only Plan & Billing, which is the one screen under it they can actually open.
 */
export function filterAppNav(
  items: readonly AppNavItem[],
  authority: MembershipAuthority,
): AppNavItem[] {
  const visible: AppNavItem[] = [];
  for (const item of items) {
    const selfAllowed = decidePathAccess(item.href, authority).allow;
    if (!item.children?.length) {
      if (selfAllowed) visible.push(item);
      continue;
    }
    const children = filterAppNav(item.children, authority);
    if (children.length === 0) continue;
    visible.push({ ...item, children });
  }
  return visible;
}

/**
 * The rows the sidebar actually draws for this membership.
 *
 * `filterAppNav` decides what a membership can open; this decides how the
 * `tabs` groups among those rows are drawn. A group whose own href opens is
 * one row. A group whose own href does NOT open, but some of whose children
 * do, hands those children back as rows of their own at the group's place in
 * the menu, carrying its section. That is the only way a membership granted
 * a child's section alone can reach it, since the tab strip lives on pages
 * behind the parent.
 */
export function sidebarRows(
  items: readonly AppNavItem[],
  authority: MembershipAuthority,
): AppNavItem[] {
  const rows: AppNavItem[] = [];
  for (const item of filterAppNav(items, authority)) {
    if (!item.tabs || decidePathAccess(item.href, authority).allow) {
      rows.push(item);
      continue;
    }
    for (const child of item.children ?? []) {
      const row: AppNavItem = { ...child, section: item.section };
      delete row.tabGroup;
      rows.push(row);
    }
  }
  return rows;
}

/**
 * The tab strip for the page at `pathname`: the `tabs` group the page belongs
 * to, with only the children this membership can open. Null when the page is
 * in no such group, or when fewer than two tabs survive, since a strip with
 * one tab is a label pretending to be a choice.
 */
export function sectionTabsFor(
  pathname: string,
  authority: MembershipAuthority,
  items: readonly AppNavItem[] = [...APP_NAV, ...ACCOUNT_NAV],
): { label: string; tabs: AppNavItem[] } | null {
  for (const item of filterAppNav(items, authority)) {
    if (!item.tabs || !isAppNavItemActive(pathname, item)) continue;
    const tabs = item.children ?? [];
    if (
      item.detailHasOwnTabs &&
      !tabs.some((tab) => isAppNavItemActive(pathname, tab))
    ) {
      return null;
    }
    return tabs.length >= 2 ? { label: item.label, tabs } : null;
  }
  return null;
}

/**
 * The first WORKING surface this membership can open, or Getting Started.
 *
 * `/app` is the one ungated entry that redirects into a gated section. It sends
 * everybody to /app/production/projects once a workspace is past its first run,
 * and app/app/layout.tsx answers 404 for a member who does not hold
 * `production`. So the product's front door was a dead end for exactly the
 * memberships section permissions exist to create: a coordinator granted Wrap,
 * a bookkeeper granted Money, anyone who had dismissed Getting Started. The
 * same 404 was reachable a second way, through the entry page's own catch
 * block, where a failed snapshot read falls through to the identical redirect.
 *
 * THE ANSWER COMES FROM THE MENU, not from a list of fallbacks maintained here.
 * `filterAppNav` already computes what this membership can open, and APP_NAV's
 * order is the product's IA, which is the same order a producer scans on the
 * left. First row you can open is therefore both derived and the answer a
 * person would give.
 *
 * A GROUP PREFERS ITS OWN LANDING. For a parent row the parent href is the
 * group's front page (`/app/project-engine` is Pipeline, `/app/crew` is the
 * roster), so it is tried before descending. Dropping straight to the first
 * child would land a pipeline holder on New Intake, which is a blank form,
 * rather than on the list it files into.
 *
 * A ROW MAY NAME ITSELF THE LANDING, and it wins over sibling order when the
 * walk has to descend. Sibling order answers "what should this menu read
 * like"; landing answers "where should somebody be put down"; the Project
 * Engine group is the one place those differ. See `AppNavItem.landing`. The
 * flag never grants anything: every candidate, marked or not, goes through
 * `decidePathAccess` first, so this chooses among rows that check has already
 * approved and a flag on a closed row is ignored.
 *
 * ONLY SECTION-GATED ROWS QUALIFY, which is what `section` being non-null
 * tests. It skips Getting Started and Account without naming either: the first
 * is the floor below, and the second is a password screen, which is nobody's
 * home page. A membership with no working surface at all lands on Getting
 * Started, which is ungated, is filtered to what they hold, and now says out
 * loud that they hold nothing and who to ask.
 *
 * IT TAKES THE SAME AUTHORITY `filterAppNav` DOES, and for the reason set out
 * above that function: several pages need a workspace-admin ROLE on top of
 * their section, so a landing chosen from sections alone could drop a member
 * granted `system` on Sessions, which redirects them straight back out. Asking
 * `decidePathAccess` the whole question is what stops the front door from
 * reopening the bug the menu just closed.
 */
export function firstOpenAppHref(authority: MembershipAuthority): string {
  /** Openable, and a real section rather than the ungated floor. */
  const qualifies = (item: AppNavItem) => {
    const decision = decidePathAccess(item.href, authority);
    return decision.allow && decision.section !== null;
  };

  const walk = (items: readonly AppNavItem[]): string | null => {
    // Applied per sibling list, so a marked row wins its own group without
    // reaching past an earlier group the membership can also open.
    const named = items.find((item) => item.landing && qualifies(item));
    if (named) return named.href;

    for (const item of items) {
      if (qualifies(item)) return item.href;
      if (item.children?.length) {
        const found = walk(item.children);
        if (found) return found;
      }
    }
    return null;
  };
  return (
    walk(filterAppNav([...APP_NAV, ...ACCOUNT_NAV], authority)) ??
    "/app/getting-started"
  );
}

/**
 * Where a route sits in the sidebar, as the labels a producer actually reads.
 *
 * `navTrailFor("/app/estimates")` is `["Bids", "Estimates"]`.
 *
 * This exists because Getting Started and this menu were two different
 * vocabularies for one product. The map said "Project"; the sidebar had a
 * Project Engine group AND a Projects group, and the Estimate stage lived
 * inside the first one. Renaming a nav section is the invasive fix and it
 * breaks the muscle memory of everyone already using the product, so the map
 * names the menu path instead, and it READS THAT PATH FROM HERE rather than
 * printing a hand-typed string. Relabel a section and the map relabels with it;
 * remove a row and the map cannot keep quoting it.
 *
 * Matching is by EXACT href. A prefix match would let a stage borrow a menu
 * path it does not have, which is the failure this is meant to catch: the Shoot
 * stage pointing somewhere the menu cannot reach must return null and be
 * handled, not silently resolve to a parent.
 *
 * The outermost match wins, so `/app/production/projects` answers `["Projects"]`
 * rather than `["Projects", "All Projects"]`. That is the shorter true answer
 * and the one a person would give.
 */
export function navTrailFor(href: string): string[] | null {
  return (
    trailWithin(href, APP_NAV, []) ??
    trailWithin(href, ACCOUNT_NAV, [ACCOUNT_MENU_LABEL])
  );
}

function trailWithin(
  href: string,
  items: readonly AppNavItem[],
  trail: readonly string[],
): string[] | null {
  for (const item of items) {
    const here = [...trail, item.label];
    if (item.href === href) return here;
    if (item.children?.length) {
      const found = trailWithin(href, item.children, here);
      if (found) return found;
    }
  }
  return null;
}

export function isAppNavItemActive(
  pathname: string,
  item: AppNavItem,
): boolean {
  if (item.children?.some((child) => isAppNavItemActive(pathname, child)))
    return true;
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/**
 * Surfaces gated by `requirePlatformOwner()` (lib/platform/guard.ts). They are
 * NOT tenant nav: a workspace owner is not a platform owner, and the guard
 * returns 404 for everyone outside PLATFORM_OWNER_USER_IDS. Rendered only when
 * the shell is told the viewer is one, so the surfaces are reachable by the
 * people they are for instead of being hidden by omission from every menu.
 */
export const PLATFORM_OWNER_NAV: AppNavItem[] = [
  {
    label: "Platform",
    href: "/app/observability",
    section: "platform",
    children: [
      { label: "Observability", href: "/app/observability" },
      { label: "Timeline", href: "/app/timeline" },
    ],
  },
];

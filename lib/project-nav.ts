import { isProjectFeatureParked } from "./parked-project-features";

/**
 * Project navigation directory.
 *
 * Source of truth for the per-project search + dropdown nav (Phase 1 redesign).
 * Every searchable destination inside a project appears here. The shell's
 * ProjectCommandBar component consumes this list.
 *
 * Locked 2026-05-16 from `mockups/PROJECT-SHELL-REDESIGN-PLAN.md`.
 * Canonical mockup: `mockups/project-nav-redesign-PHASE1-locked-2026-05-16.html`.
 *
 * PR #1 (this PR) only DEFINES the registry. Routing is wired in later PRs:
 * - PR #2: shell wraps the existing project page; dropdown routes to ?tab= for
 *   existing tabs.
 * - PR #3+: Production Book root + promoted destinations get real pages.
 */

export type ProjectNavGroup =
  | "Project"
  | "Creative"
  | "Crew & Cast"
  | "Logistics"
  | "Work"
  | "Budget & Money"
  | "Deliverables & Post"
  | "Stages"
  | "Pre-Pro Detail"
  | "Shoot Detail"
  | "Wrap Detail"
  | "Client Portal";

export type ProjectNavStatus = "ready" | "caution" | "blocked";

export interface ProjectNavDestination {
  /** Stable key. Used for routing and active-state matching. */
  key: string;
  /** Display name in the dropdown row. */
  name: string;
  /** Section label in the dropdown panel. */
  group: ProjectNavGroup;
  /**
   * Route segment relative to the project root. `:id` is substituted with
   * the active project's id at render time. Use leading slash.
   *
   * For destinations that don't yet have their own page in PR #1, this is
   * the FINAL route the dropdown will navigate to once Phase 2 builds the
   * page. Pre-Phase-2 these will fall back to the legacy `?tab=` route on
   * the existing project SPA (PR #2 handles that mapping).
   */
  route: string;
  /**
   * Whether the destination already exists as a real page in the codebase
   * today, or is a Phase 2 promoted item that doesn't have its own page yet.
   *
   * - "existing": route is live, navigate directly.
   * - "legacy-tab": page exists today only as a tab inside ProjectDetailClient;
   *   navigate via `?tab=<legacyTab>` until Phase 2 splits it out.
   * - "phase-2-stub": no page exists yet; show a "Coming in Phase 2" placeholder.
   */
  status: "existing" | "legacy-tab" | "phase-2-stub";
  /**
   * If `status === "legacy-tab"`, the legacy workspace-tab key to land on.
   * Mirrors `CommandTab` in `lib/project-phase-tabs.ts`.
   */
  legacyTab?:
    | "overview"
    | "creative"
    | "crew"
    | "cast"
    | "travel"
    | "locations"
    | "safety"
    | "equipment"
    | "callsheets"
    | "shotlists"
    | "schedule"
    | "tasks"
    | "media"
    | "documents"
    | "files"
    | "budget"
    | "portal"
    | "command";
}

/**
 * Group ordering in the dropdown. The dropdown renders groups in this order.
 */
export const PROJECT_NAV_GROUPS: ProjectNavGroup[] = [
  "Project",
  "Creative",
  "Crew & Cast",
  "Logistics",
  "Work",
  "Budget & Money",
  "Deliverables & Post",
  "Stages",
  "Pre-Pro Detail",
  "Shoot Detail",
  "Wrap Detail",
  "Client Portal",
];

/**
 * 69 destinations across 12 groups. Derived from the locked Phase 1 mockup,
 * less the "Versions" duplicate that pointed at the same /traffic URL as
 * "Post Workspace" (removed by Audit Cluster E 2026-05-18), and less the
 * "Deal Shaping" group (2026-05-28): Project Engine and Estimates are global
 * deal-shaping surfaces that don't belong in the per-project menu, so they
 * were dropped here and Rate Catalog was relocated into "Budget & Money".
 * Those global pages stay reachable from the AdminShell sidebar.
 * If you add or change a destination, also update the mockup + plan doc so the
 * spec stays in sync with the code.
 */
const PROJECT_NAV_DIRECTORY: ProjectNavDestination[] = [
  // ── Project Core ────────────────────────────────────────────────────
  { key: "production-book", group: "Project", name: "Production Book",  route: "/app/production/projects/:id/book",        status: "existing" },
  { key: "overview",        group: "Project", name: "Overview",                route: "/app/production/projects/:id?tab=overview", status: "legacy-tab", legacyTab: "overview" },
  { key: "project-health",  group: "Project", name: "Project Health",          route: "/app/production/projects/:id/health",       status: "phase-2-stub" },
  { key: "project-members", group: "Project", name: "Project Members",         route: "/app/production/projects/:id/members",      status: "existing" },

  // ── Creative (Creative tab eliminated, children promoted) ───────────
  { key: "treatment",       group: "Creative", name: "Director's Treatment", route: "/app/production/projects/:id/treatment",         status: "existing" },
  { key: "script",          group: "Creative", name: "Script",               route: "/app/production/projects/:id/script",            status: "existing" },
  { key: "storyboard",      group: "Creative", name: "Storyboard",           route: "/app/production/projects/:id/storyboard",        status: "existing" },
  { key: "visual-refs",     group: "Creative", name: "Visual References",    route: "/app/production/projects/:id/visual-references", status: "existing" },
  { key: "cinematography-ai", group: "Creative", name: "Cinematography AI",  route: "/app/production/projects/:id/cinematography-ai", status: "existing" },
  { key: "pre-pro-studio",  group: "Creative", name: "Pre-Pro",         route: "/app/production/projects/:id/pre-pro-studio",    status: "existing" },
  { key: "ask-the-machine", group: "Creative", name: "Ask the Machine",      route: "/app/production/projects/:id/ask-the-machine",   status: "existing" },
  { key: "shotlists",       group: "Creative", name: "Shot Lists",           route: "/app/production/projects/:id?tab=shotlists",     status: "legacy-tab", legacyTab: "shotlists" },
  { key: "creative-notes",  group: "Creative", name: "Creative Notes",       route: "/app/production/projects/:id/creative-notes",    status: "existing" },

  // ── People ──────────────────────────────────────────────────────────
  { key: "crew",      group: "Crew & Cast", name: "Crew & Pay",     route: "/app/production/projects/:id?tab=crew",     status: "legacy-tab", legacyTab: "crew" },
  { key: "cast",      group: "Crew & Cast", name: "Cast & Talent",  route: "/app/production/projects/:id?tab=cast",     status: "legacy-tab", legacyTab: "cast" },
  { key: "travel",    group: "Crew & Cast", name: "Travel",         route: "/app/production/projects/:id?tab=travel",   status: "legacy-tab", legacyTab: "travel" },
  { key: "bookings",  group: "Crew & Cast", name: "Bookings",       route: "/app/production/projects/:id/bookings",     status: "phase-2-stub" },

  // ── Logistics ───────────────────────────────────────────────────────
  // Logistics covers movement, transportation, timing, gear flow, call
  // sheets, and schedule coordination. Locations is its OWN root-level
  // operational system (see the dedicated entry below), not a sub-tab
  // here. The 2026-05-16 Call Sheet Editor PR briefly folded locations
  // into call sheets; that decision was reverted because in real
  // production, locations are as critical as budget, crew, and call
  // sheets, and producers need to reach them in one click from the root.
  { key: "locations",         group: "Logistics", name: "Locations",          route: "/app/production/projects/:id/locations",        status: "existing" },
  { key: "equipment",         group: "Logistics", name: "Equipment",          route: "/app/production/projects/:id?tab=equipment",   status: "legacy-tab", legacyTab: "equipment" },
  { key: "callsheets",        group: "Logistics", name: "Call Sheets",        route: "/app/production/projects/:id?tab=callsheets",  status: "legacy-tab", legacyTab: "callsheets" },
  { key: "schedule",          group: "Logistics", name: "Schedule",           route: "/app/production/projects/:id?tab=schedule",    status: "legacy-tab", legacyTab: "schedule" },
  { key: "talent-callsheets", group: "Logistics", name: "Talent Call Sheets", route: "/app/production/projects/:id?tab=cast", status: "phase-2-stub" },
  { key: "safety",            group: "Logistics", name: "Safety & Permits",   route: "/app/production/projects/:id?tab=safety",      status: "legacy-tab", legacyTab: "safety" },

  // ── Work ────────────────────────────────────────────────────────────
  { key: "tasks",      group: "Work", name: "Tasks",      route: "/app/production/projects/:id?tab=tasks",     status: "legacy-tab", legacyTab: "tasks" },
  { key: "task-board", group: "Work", name: "Task Board", route: "/app/production/projects/:id/tasks",         status: "existing" },
  { key: "project-board", group: "Work", name: "Project Board", route: "/app/production/projects/:id/board",   status: "existing" },
  { key: "documents",  group: "Work", name: "Documents",  route: "/app/production/projects/:id?tab=documents", status: "legacy-tab", legacyTab: "documents" },
  { key: "files",      group: "Work", name: "Files",      route: "/app/production/projects/:id?tab=files",     status: "legacy-tab", legacyTab: "files" },

  // ── Budget & Money ──────────────────────────────────────────────────
  { key: "budget",         group: "Budget & Money", name: "Budget",            route: "/app/production/projects/:id?tab=budget",                status: "legacy-tab", legacyTab: "budget" },
  { key: "invoices",       group: "Budget & Money", name: "Invoices",          route: "/app/production/projects/:id/invoicing",                 status: "existing" },
  { key: "burn",           group: "Budget & Money", name: "Spend to Date",     route: "/app/production/projects/:id?tab=budget&panel=build",    status: "existing" },
  { key: "commitments",    group: "Budget & Money", name: "Committed Costs",   route: "/app/production/projects/:id?tab=budget&panel=build",    status: "existing" },
  { key: "actualization",  group: "Budget & Money", name: "Actuals",           route: "/app/production/projects/:id?tab=budget&panel=close",    status: "existing" },
  { key: "funding",        group: "Budget & Money", name: "Client Payments",   route: "/app/production/projects/:id?tab=budget&panel=deliver",  status: "existing" },
  { key: "overage",        group: "Budget & Money", name: "Overage",           route: "/app/production/projects/:id?tab=budget&panel=build",    status: "existing" },
  { key: "vendor-pipeline",group: "Budget & Money", name: "Vendor Pipeline",   route: "/app/production/projects/:id/finance/vendors",           status: "phase-2-stub" },
  { key: "change-orders",  group: "Budget & Money", name: "Change Orders",     route: "/app/production/projects/:id?tab=budget&panel=build",    status: "existing" },
  // Rate Catalog is a global pricing reference, relocated here from the
  // removed Deal Shaping group (2026-05-28). Route unchanged.
  { key: "rate-catalog",   group: "Budget & Money", name: "Rate Catalog",      route: "/app/estimates/catalog",                                 status: "existing" },

  // ── Deliverables & Post ─────────────────────────────────────────────
  { key: "deliverables",  group: "Deliverables & Post", name: "Deliverables",       route: "/app/production/projects/:id?tab=media",          status: "legacy-tab", legacyTab: "media" },
  { key: "media-drives",  group: "Deliverables & Post", name: "Media Drives",       route: "/app/production/projects/:id/media-drives",       status: "phase-2-stub" },
  { key: "edit-status",   group: "Deliverables & Post", name: "Edit Status",        route: "/app/production/projects/:id/edit-status",        status: "phase-2-stub" },
  // "Versions" used to duplicate "Post Workspace" (both pointed at /traffic).
  // The traffic page already hosts the VersionMatrixGrid, so the Phase Cockpits
  // entry covers it. The deliverable-scoped detail still lives at
  // /traffic/versions/[deliverableId]; navigate via the matrix.
  { key: "qc",            group: "Deliverables & Post", name: "QC",                 route: "/app/production/projects/:id/traffic/qc",         status: "existing" },
  { key: "rights",        group: "Deliverables & Post", name: "Rights",   route: "/app/production/projects/:id/traffic/rights",     status: "existing" },
  { key: "client-review", group: "Deliverables & Post", name: "Client Review",      route: "/app/production/projects/:id/client-review",      status: "phase-2-stub" },

  // ── Stages ──────────────────────────────────────────────────
  { key: "scope",    group: "Stages", name: "Scope",          route: "/app/production/projects/:id/scope",   status: "existing" },
  { key: "pre-pro",  group: "Stages", name: "Pre-Production", route: "/app/production/projects/:id/pre-pro", status: "existing" },
  { key: "shoot",    group: "Stages", name: "Shoot Day",      route: "/app/production/projects/:id/shoot",   status: "existing" },
  { key: "post",     group: "Stages", name: "Post",           route: "/app/production/projects/:id/traffic", status: "existing" },
  { key: "wrap",     group: "Stages", name: "Wrap",           route: "/app/production/projects/:id/wrap",    status: "existing" },

  // ── Pre-Pro Detail ──────────────────────────────────────────────────
  { key: "permits", group: "Pre-Pro Detail", name: "Permits",         route: "/app/production/projects/:id/pre-pro/permits", status: "existing" },
  { key: "holds",   group: "Pre-Pro Detail", name: "Holds",           route: "/app/production/projects/:id/pre-pro/holds",   status: "existing" },
  // Flipped from "existing" to "phase-2-stub" (audit cluster C navigation P0-1):
  // the /pre-pro/packets route has no page.tsx, so rendering this row in the
  // 71-destination dropdown produced a 404. ProjectCommandBar filters phase-2-stub
  // rows at render time. Flip back to "existing" when the packets page lands.
  { key: "packets", group: "Pre-Pro Detail", name: "Pre-Pro Packets", route: "/app/production/projects/:id/pre-pro/packets", status: "phase-2-stub" },
  { key: "cois",    group: "Pre-Pro Detail", name: "COIs (Insurance)",route: "/app/production/projects/:id/pre-pro/coi",      status: "existing" },

  // ── Shoot Detail ────────────────────────────────────────────────────
  { key: "dprs",          group: "Shoot Detail", name: "Daily Production Reports", route: "/app/production/projects/:id/shoot/dprs",         status: "existing" },
  { key: "hot-costs",     group: "Shoot Detail", name: "Hot Costs",                route: "/app/production/projects/:id/shoot/hot-costs",    status: "existing" },
  { key: "coverage-gaps", group: "Shoot Detail", name: "Coverage Gaps",            route: "/app/production/projects/:id/shoot/coverage-gaps",status: "phase-2-stub" },
  { key: "set-issues",    group: "Shoot Detail", name: "Set Issues",               route: "/app/production/projects/:id/shoot/issues",       status: "existing" },

  // ── Wrap Detail ─────────────────────────────────────────────────────
  { key: "wrap-packet", group: "Wrap Detail", name: "Wrap Packet",  route: "/app/production/projects/:id/wrap/packet",      status: "existing" },
  { key: "closeouts",   group: "Wrap Detail", name: "Closeouts",    route: "/app/production/projects/:id/wrap/closeouts",   status: "existing" },
  { key: "collections", group: "Wrap Detail", name: "Collections",  route: "/app/production/projects/:id/wrap/collections", status: "existing" },
  { key: "issues",      group: "Wrap Detail", name: "Wrap Issues",  route: "/app/production/projects/:id/wrap/issues",      status: "existing" },
  { key: "learning",    group: "Wrap Detail", name: "Lessons Learned",    route: "/app/production/projects/:id/wrap/learning",    status: "existing" },
  { key: "archive",     group: "Wrap Detail", name: "Archive",      route: "/app/production/projects/:id/wrap/archive",     status: "existing" },

  // ── Client Portal ───────────────────────────────────────────────────
  { key: "portal",         group: "Client Portal", name: "Client Portal",          route: "/app/production/projects/:id?tab=portal",            status: "legacy-tab", legacyTab: "portal" },
  { key: "client-stage",   group: "Client Portal", name: "Client Stage",           route: "/app/production/projects/:id/portal/stage",          status: "phase-2-stub" },
  { key: "milestones",     group: "Client Portal", name: "Timeline Milestones",    route: "/app/production/projects/:id/portal/milestones",     status: "phase-2-stub" },
  { key: "client-tasks",   group: "Client Portal", name: "Client Tasks & Requests",route: "/app/production/projects/:id/portal/tasks",          status: "phase-2-stub" },
  { key: "client-assets",  group: "Client Portal", name: "Client Assets",          route: "/app/production/projects/:id/portal/assets",         status: "phase-2-stub" },
  { key: "screening-room", group: "Client Portal", name: "Screening Room",         route: "/app/production/projects/:id/portal/screening",      status: "phase-2-stub" },
  { key: "client-access",  group: "Client Portal", name: "Client Access & Codes",  route: "/app/production/projects/:id/portal/access",         status: "phase-2-stub" },
];

export const PROJECT_NAV_DESTINATIONS = PROJECT_NAV_DIRECTORY.filter(
  (destination) => !isProjectFeatureParked(destination.key),
);

/**
 * Resolve a destination's final route for a given project id.
 */
export function destinationHref(dest: ProjectNavDestination, projectId: string): string {
  return dest.route.replace(":id", projectId);
}

/**
 * Destinations whose page renders a closed job, read-only. Each page loads the
 * project through `getReadableProject` (lib/project-utils) or, under /wrap,
 * `getWrapProject` (lib/wrap-access); closed-project-navigation.test.ts holds
 * the list to those pages both ways. The legacy `?tab=` workspace is not here:
 * it is one editing surface and still 404s a closed job.
 */
const CLOSED_READABLE_KEYS = new Set([
  "production-book",
  "project-members",
  "treatment",
  "locations",
  "task-board",
  "project-board",
  "post",
  "qc",
  "rights",
  "scope",
  "pre-pro",
  "shoot",
  "permits",
  "holds",
  "cois",
  "dprs",
  "hot-costs",
  "set-issues",
]);

/** Navigation mirrors the routes that render a closed project; this is not a
 * write or access policy. A closed job's records stay readable, and its wrap
 * pages keep the one button that reopens it.
 */
export function visibleProjectDestinations(isClosed = false): ProjectNavDestination[] {
  return PROJECT_NAV_DESTINATIONS.filter((destination) =>
    destination.status !== "phase-2-stub"
    && (!isClosed || rendersClosedProject(destination)));
}

function rendersClosedProject(destination: ProjectNavDestination): boolean {
  return CLOSED_READABLE_KEYS.has(destination.key)
    || /^\/app\/production\/projects\/:id\/wrap(?:\/|$)/.test(destination.route);
}

/**
 * Whether a link inside a project still opens on a closed job. Pages that link
 * across the project (the Book's chapter doors) drop the ones that would 404,
 * such as the legacy `?tab=` workspace. A path outside any project destination
 * is not this function's call and answers true.
 */
export function closedProjectOpensHref(href: string, projectId: string): boolean {
  const pathOnly = href.split(/[?#]/)[0].replace(/\/+$/, "");
  const projectRoot = `/app/production/projects/${projectId}`;
  if (pathOnly !== projectRoot && !pathOnly.startsWith(`${projectRoot}/`)) return true;
  const destination = resolveDestinationFromPathname(pathOnly);
  if (!destination || href.includes("?tab=")) return false;
  return rendersClosedProject(destination);
}

/**
 * Group destinations for dropdown rendering. Stable order, by PROJECT_NAV_GROUPS.
 */
export function groupedDestinations(
  destinations: ProjectNavDestination[] = PROJECT_NAV_DESTINATIONS,
): Array<{ group: ProjectNavGroup; items: ProjectNavDestination[] }> {
  const bucket = new Map<ProjectNavGroup, ProjectNavDestination[]>();
  for (const dest of destinations) {
    const list = bucket.get(dest.group) ?? [];
    list.push(dest);
    bucket.set(dest.group, list);
  }
  return PROJECT_NAV_GROUPS
    .map((group) => ({ group, items: bucket.get(group) ?? [] }))
    .filter((entry) => entry.items.length > 0);
}

/**
 * Case-insensitive filter across name, group, key, route. Used by the
 * search input in ProjectCommandBar.
 */
export function filterDestinations(query: string, destinations: ProjectNavDestination[] = PROJECT_NAV_DESTINATIONS): ProjectNavDestination[] {
  const q = query.trim().toLowerCase();
  if (!q) return destinations;
  return destinations.filter((d) =>
    d.name.toLowerCase().includes(q) ||
    d.group.toLowerCase().includes(q) ||
    d.key.toLowerCase().includes(q) ||
    d.route.toLowerCase().includes(q)
  );
}

/**
 * Resolve the active nav destination from a pathname. Used by the shell's
 * client components (ProjectCommandBar, ProjectShellHeader) so they can
 * highlight the right row + decide the Production Book Home state without
 * each page having to pass `currentKey` explicitly.
 *
 * Matches by splitting the registry route on `/` and treating `:id` as a
 * wildcard. The longest exact match wins, so `/wrap/packet` resolves to
 * `wrap-packet` rather than `wrap`. Query strings on the pathname are
 * ignored; routes with `?tab=` are skipped here (they collide on path
 * with the project root and are reached through the legacy tab strip).
 */
export function resolveDestinationFromPathname(
  pathname: string,
  destinations: ProjectNavDestination[] = PROJECT_NAV_DESTINATIONS,
): ProjectNavDestination | null {
  const pathOnly = pathname.split("?")[0].replace(/\/+$/, "");
  const pathSegments = pathOnly.split("/");

  let best: { dest: ProjectNavDestination; length: number } | null = null;
  for (const dest of destinations) {
    const routePath = dest.route.split("?")[0];
    if (routePath !== dest.route) continue;
    const routeSegments = routePath.split("/");
    if (routeSegments.length !== pathSegments.length) continue;

    const matches = routeSegments.every(
      (seg, i) => seg === ":id" || seg === pathSegments[i],
    );
    if (!matches) continue;

    if (!best || routeSegments.length > best.length) {
      best = { dest, length: routeSegments.length };
    }
  }
  return best?.dest ?? null;
}

/** Resolve the tool on screen, including the project's query-driven tabs.
 * Keep the pathname-only resolver for callers that explicitly need that contract.
 * Several Budget menu rows share a panel URL, so Budget is their single
 * canonical active row rather than whichever alias happens to come first.
 */
export function resolveDestinationFromUrl(
  pathname: string,
  search = "",
  destinations: ProjectNavDestination[] = PROJECT_NAV_DESTINATIONS,
): ProjectNavDestination | null {
  const [pathOnly, inlineSearch = ""] = pathname.split("?");
  const direct = resolveDestinationFromPathname(pathOnly, destinations);
  if (direct) return direct;
  const match = pathOnly.replace(/\/+$/, "").match(/^\/app\/production\/projects\/([A-Za-z0-9_-]+)$/);
  if (!match || match[1] === "new") return null;
  const params = new URLSearchParams(search || inlineSearch);
  const tab = params.get("edit") === "scope"
    ? "overview"
    : params.get("tab") || (params.has("mode") ? "overview" : null);
  if (!tab || tab === "command") return null;
  return destinations.find((destination) => destination.legacyTab === tab) ?? null;
}

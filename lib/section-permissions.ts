/**
 * Section permissions, isolation of AUTHORITY inside a tenant.
 *
 * Data isolation answers "which workspace owns this row". This module answers
 * the other half: "which parts of their own workspace is this member allowed
 * to open". Before it existed, PE had exactly two authority levels
 * (`requireSystemAdmin({ ownerOnly })`), so a workspace that wanted a
 * coordinator who reads call sheets but never sees payroll had no way to say
 * so: the only options were full access or no account.
 *
 * MULTI-TENANT BY CONSTRUCTION. Grants live on the Membership row, not on the
 * AuthUser. One person can hold a membership in two workspaces and be a
 * producer in one and a coordinator in the other; a grant made by workspace A
 * has no meaning in workspace B. `Membership.permissions` is a Json column
 * shaped `{ "sections": ["documents", "pre_pro"] }`.
 *
 * DENY BY DEFAULT. A section that has not been granted is closed. There is no
 * "unlisted means open" branch anywhere in this file, and `resolveSection`
 * reports an unclassified path as UNCLASSIFIED rather than guessing: the
 * build gate (scripts/check-section-permissions.ts) turns that into a
 * failure, so a new page cannot ship into an ungoverned URL by accident.
 *
 * ROLE BYPASS. OWNER and ADMIN hold every section implicitly. That is what
 * keeps a permissions rollout from locking a workspace out of its own
 * product: the people who administer the workspace never depend on a grant
 * row existing. MEMBER and FIELD_PRODUCER are gated.
 *
 * A FEW PAGES NEED THE ROLE ITSELF, not a section, and ADMIN_PATHS is where
 * they say so. That table is here rather than beside the guards that used to
 * own the question, because "can this member open this route" has to have ONE
 * answer: while the sidebar read the section tables and `requireSystemPageAdmin`
 * read the role, the two disagreed in public, and a member granted `system`
 * was shown a System row that redirected them to /app/account. `decidePathAccess`
 * now answers both halves and every seam asks it.
 *
 * WHERE IT IS ENFORCED (all three are central, so no page, route or menu row
 * can forget to opt in):
 *   - pages  → app/app/layout.tsx, before `children` is rendered
 *   - routes → lib/route-tenant.ts `withTenantRoute`, before the handler runs
 *   - menu   → lib/app-nav.ts `filterAppNav`, before a row is offered
 */

/** The sections a workspace can grant. Vocabulary is stable: the keys are
 *  persisted in Membership.permissions, so renaming one is a migration. */
export const APP_SECTIONS = [
  {
    key: "crm",
    label: "Contacts and clients",
    summary: "People, companies, leads, and the relationship record.",
  },
  {
    key: "pipeline",
    label: "Bids",
    summary: "Incoming work, intake, scoping, and the sales pipeline.",
  },
  {
    key: "estimates",
    label: "Estimates",
    summary: "Bids, scenarios, and the rate catalog.",
  },
  {
    key: "production",
    label: "Projects",
    summary: "Projects, schedules, call sheets, calendar, and crew calls.",
  },
  {
    key: "pre_pro",
    label: "Pre-production",
    summary: "Treatments, boards, shot lists, scouts, and safety plans.",
  },
  {
    key: "shoot",
    label: "Shoot and post",
    // The summary is the promise a workspace owner reads while ticking the box
    // (components/system/UsersManager.tsx renders it), so it says what the
    // grant opens rather than what its name suggests. On its own this grant is
    // the traffic desk: ten pages, all under /app/traffic. The shoot-day
    // screens are project tabs, and `production` is the grant that gets anyone
    // to a project. See the note under GATED_PATHS.
    summary:
      "Post: versions, QC, rights, legal copy and delivery receipts. The " +
      "shoot-day record too, though its screens sit inside a project and need " +
      "Projects as well.",
  },
  {
    key: "wrap",
    label: "Wrap",
    summary: "Wrap packets, closeout, and archive.",
  },
  {
    key: "financials",
    label: "Money",
    summary: "Budgets, cash position, payroll, invoices, and QuickBooks.",
  },
  {
    key: "crew_invoices",
    label: "Crew invoices",
    summary: "Invoices submitted by crew, and their approval.",
  },
  {
    key: "crew",
    label: "Crew roster",
    summary: "The crew roster, rates, and startwork.",
  },
  {
    key: "documents",
    label: "Paperwork",
    summary: "Deal memos, releases, templates, and signature requests.",
  },
  {
    key: "library",
    label: "Company files",
    summary: "Company documents and shared reference material.",
  },
  {
    key: "resources",
    label: "Resources",
    summary: "Locations, vendors, sourcing, and the production network.",
  },
  {
    key: "portal",
    label: "Client portal",
    summary: "What clients see, and the requests they send back.",
  },
  {
    key: "system",
    label: "Company Settings",
    summary: "Members, sessions, integrations, import, and branding.",
  },
] as const;

export type AppSection = (typeof APP_SECTIONS)[number]["key"];

export const APP_SECTION_KEYS: readonly AppSection[] = APP_SECTIONS.map(
  (section) => section.key,
);

const SECTION_KEY_SET: ReadonlySet<string> = new Set<string>(APP_SECTION_KEYS);

export function isAppSection(value: unknown): value is AppSection {
  return typeof value === "string" && SECTION_KEY_SET.has(value);
}

export function sectionLabel(section: AppSection): string {
  return APP_SECTIONS.find((entry) => entry.key === section)?.label ?? section;
}

/**
 * Path → section. Longest matching prefix wins, so a narrower entry can carve
 * a sub-tree out of a broader one without reordering the list.
 *
 * Both halves of a section live here, the page prefix under /app and the API
 * prefixes under /api, because the two enforcement seams read the same table.
 * That is deliberate: a member who cannot open /app/financials must also be
 * unable to call the routes that page would have called, and keeping one
 * table means the two can never drift apart.
 */
export const GATED_PATHS: readonly { prefix: string; section: AppSection }[] = [
  // CRM
  { prefix: "/app/people", section: "crm" },
  { prefix: "/app/contacts", section: "crm" },
  { prefix: "/app/clients", section: "crm" },
  { prefix: "/app/leads", section: "crm" },
  { prefix: "/app/network", section: "crm" },
  { prefix: "/api/people", section: "crm" },
  { prefix: "/api/admin/contacts", section: "crm" },

  // Bids (the group was labeled Project Engine; the routes kept that name)
  { prefix: "/app/project-engine", section: "pipeline" },
  { prefix: "/app/pipeline", section: "pipeline" },
  { prefix: "/app/scope-engine", section: "pipeline" },
  { prefix: "/api/scope-engine", section: "pipeline" },

  // Estimates
  { prefix: "/app/estimates", section: "estimates" },
  { prefix: "/app/estimator", section: "estimates" },
  { prefix: "/api/estimates", section: "estimates" },
  { prefix: "/api/app/estimates", section: "estimates" },
  { prefix: "/api/admin/estimates", section: "estimates" },
  // The estimator's paste/upload door (/app/estimator/intake and the scope
  // read it hands back). This said `pipeline` while the page tree above it
  // said `estimates`, so one grant opened the page and a different grant
  // opened the API: a member with `estimates` could paste a brief and be
  // refused at "Get the numbers", and a member with `pipeline` could not
  // reach the page at all.
  //
  // The tie-breaker is what the route WRITES, not what it is called.
  // runIntakeToScope ends in createEstimateFromGeneration: a paste mints an
  // Estimate with priced scenarios off the default rate card, and the scope
  // read answers in Low/Base/High. That is the estimates authority. Project
  // Engine keeps its own intake door, POST /api/scope-engine/briefs, which
  // files a deal and prices nothing.
  { prefix: "/api/app/intake", section: "estimates" },
  // The AI estimator's own rate source. Same section as the estimates it
  // prices: whoever can open an estimate can see the numbers behind it.
  { prefix: "/api/rate-cards", section: "estimates" },

  // Projects and production
  { prefix: "/app/production", section: "production" },
  { prefix: "/app/projects", section: "production" },
  // The on-set page: a phone-first shortcut to snap a receipt and act on a
  // vendor invoice while standing on a shoot day. Its receipt half is native
  // `production` (the same routes the project's Money tab already calls);
  // its vendor-invoice half is `financials` and reads through the page's own
  // server component rather than a fetch, so it is shown only to a viewer who
  // also holds `financials` (see app/app/on-set/page.tsx). The one write it
  // makes into that other section, advancing a payment, is in SHARED_PATHS
  // below.
  { prefix: "/app/on-set", section: "production" },
  { prefix: "/api/production", section: "production" },
  { prefix: "/api/projects", section: "production" },
  { prefix: "/api/admin/production", section: "production" },
  { prefix: "/api/admin/cinematography-ask", section: "production" },

  // Pre-production
  { prefix: "/app/pre-pro", section: "pre_pro" },
  { prefix: "/api/pre-pro", section: "pre_pro" },

  // Shoot and traffic
  // WHAT `shoot` MEANS, decided from the tree rather than from its name.
  //
  // It is the delivery traffic desk plus the shoot-day record: what happens to
  // a project's footage between the last day of pre-production and wrap. The
  // traffic half has ten pages of its own and a nav row. The shoot-day half has
  // none: /api/shoot's only screens are /app/production/projects/{id}/shoot/*,
  // and a project tab is `production`, by the same rule that puts the pre-pro
  // and wrap tabs there. So this grant opens the traffic desk and carries the
  // shoot-day record; it does not, by itself, get anyone to a shoot-day screen.
  //
  // That is why /api/shoot was not moved to its section with wrap, traffic and
  // scope-engine. All 14 calls its pages make are POST or PATCH, and not one is
  // a read: there is nothing for a section grant to open. Recording a DPR is
  // admin work under the donor's convention that writes are, which is a
  // question about that convention rather than about this section.
  { prefix: "/app/traffic", section: "shoot" },
  { prefix: "/api/traffic", section: "shoot" },
  { prefix: "/api/shoot", section: "shoot" },

  // Wrap
  { prefix: "/app/wrap", section: "wrap" },
  { prefix: "/api/wrap", section: "wrap" },

  // Money
  { prefix: "/app/financials", section: "financials" },
  { prefix: "/api/finance", section: "financials" },
  { prefix: "/api/funding", section: "financials" },
  { prefix: "/api/change-orders", section: "financials" },
  { prefix: "/api/vendor-commitments", section: "financials" },
  // Same section as the commitments it formalizes: issuing or cancelling a PO
  // moves the project's committed cost.
  { prefix: "/api/purchase-orders", section: "financials" },
  { prefix: "/api/vendor-invoices", section: "financials" },
  { prefix: "/api/admin/cash-position", section: "financials" },
  { prefix: "/api/admin/burden-profile", section: "financials" },
  { prefix: "/api/admin/quickbooks", section: "financials" },

  // Crew invoices (separate from Money on purpose: a coordinator can chase
  // crew paperwork without seeing the project's margin).
  { prefix: "/app/crew-invoices", section: "crew_invoices" },
  { prefix: "/api/crew-invoices", section: "crew_invoices" },

  // Crew roster
  { prefix: "/app/crew", section: "crew" },

  // Documents
  { prefix: "/app/documents", section: "documents" },
  { prefix: "/api/documents", section: "documents" },

  // Library
  { prefix: "/app/library", section: "library" },
  { prefix: "/api/library", section: "library" },

  // Resources
  { prefix: "/app/resources", section: "resources" },
  { prefix: "/app/locations", section: "resources" },
  { prefix: "/app/vendors", section: "resources" },
  { prefix: "/app/reference", section: "resources" },
  { prefix: "/app/gear", section: "resources" },
  { prefix: "/api/gear", section: "resources" },
  { prefix: "/api/vendors", section: "resources" },
  { prefix: "/api/vendor-categories", section: "resources" },
  { prefix: "/api/vendor-quotes", section: "resources" },
  { prefix: "/api/preferred-rates", section: "resources" },
  { prefix: "/api/admin/network-resources", section: "resources" },
  { prefix: "/api/admin/location-listings", section: "resources" },

  // Client portal (the operator's side of it)
  { prefix: "/app/portal", section: "portal" },
  { prefix: "/api/admin/portal", section: "portal" },

  // Workspace settings
  { prefix: "/app/system", section: "system" },
  { prefix: "/app/settings", section: "system" },
  { prefix: "/api/system", section: "system" },
  { prefix: "/api/admin/import", section: "system" },
  { prefix: "/api/admin/integrations", section: "system" },
  // /api/admin/tenant used to sit here. Its one route is the branding read,
  // which is now ungated below, so the prefix covered nothing.
];

/**
 * Paths that are deliberately NOT section-gated, each with the reason. This
 * list is not a convenience hatch: it is the audit trail. Every entry either
 * carries its own stronger guard (platform owner, CRON_SECRET, webhook
 * signature, portal token) or is something every member of a workspace is
 * entitled to (their own account, the shell's landing page).
 */
export const UNGATED_PATHS: readonly {
  prefix: string;
  reason: string;
  /** Match this URL only, never its children. See the note on `/app`. */
  exact?: boolean;
}[] = [
  {
    prefix: "/api/app/search",
    exact: true,
    reason: "Authenticated scoring of caller-supplied search metadata only; never reads records or grants section access.",
  },
  {
    prefix: "/app",
    // EXACT, and that word is load-bearing. As a prefix this entry would
    // swallow every URL under /app that nobody had classified yet and report
    // it as ungated, which would let a new page ship wide open and make the
    // build gate below pass vacuously. Exact means the landing page is open
    // and every other /app URL must say what it is.
    exact: true,
    reason: "Workspace landing page; every member lands here.",
  },
  { prefix: "/app/account", reason: "The member's own profile and password." },
  {
    prefix: "/app/getting-started",
    // The claim in this reason is ENFORCED, not asserted. lib/onboarding.ts
    // and lib/onboarding-contract.ts both run the membership's grants through
    // decidePathAccess below: a count whose records sit behind a section the
    // viewer was not granted is never queried and comes back null, a stage is
    // drawn only where one of its doors is open, and the errands are filtered
    // by their own hrefs. Ungated is the right answer BECAUSE of that. The
    // page is the one screen that explains what this product is and what order
    // to work in, and a coordinator granted two sections needs it for those
    // two exactly as much as an owner needs it for all sixteen. Gating it
    // would take the explanation away from the people with the least context.
    // tests/platform/section-permissions.test.ts holds the property.
    reason:
      "The map of the product, filtered to the sections the viewer holds: it " +
      "shows only what they can already reach, and every member is entitled " +
      "to know what the workspace they are in is for.",
  },
  {
    prefix: "/app/_",
    // The in-app catch-all (app/app/[...unmatched]/page.tsx), which calls
    // notFound() and renders no workspace data at all. Exact, for the same
    // reason /app is: as a prefix it would swallow every dynamic URL the scan
    // normalizes to a leading `_` segment and report unclassified pages as
    // ungated. A member who mistypes a URL should get the in-app 404 rather
    // than a permission denial for a page that does not exist.
    exact: true,
    reason: "In-app 404; renders nothing and reads nothing.",
  },
  { prefix: "/app/help", reason: "Product help; carries no workspace data." },
  { prefix: "/app/blog", reason: "Marketing content authoring surface." },
  {
    prefix: "/app/forgot-password",
    reason: "Pre-authentication; runs without a session.",
  },
  {
    prefix: "/app/_design-preview",
    reason: "Static design-system preview; renders no tenant data.",
  },
  {
    prefix: "/app/observability",
    reason: "Platform-owner surface, gated by requirePlatformOwner().",
  },
  {
    prefix: "/app/timeline",
    reason: "Platform-owner surface, gated by requirePlatformOwner().",
  },
  {
    prefix: "/api/auth",
    reason: "Authentication itself; runs before a membership is resolved.",
  },
  {
    prefix: "/api/app/onboarding",
    reason: "Workspace onboarding progress; available to every member.",
  },
  {
    prefix: "/api/app/guide",
    reason:
      "Answers how-to questions from the product guide plus the caller's own " +
      "onboarding snapshot, which is already filtered to their grants; guide " +
      "entries are filtered to pages they can open.",
  },
  {
    prefix: "/api/app/users",
    reason:
      "The names of the workspace's own members, for an assignee picker. It " +
      "was classified `system`, which refused the task pages that are its only " +
      "callers, while its guard has always been requireAdminUser() with no " +
      "adminOnly: open to any signed-in member either way. The shell prints " +
      "these names already.",
  },
  {
    prefix: "/api/admin/tenant/branding",
    reason:
      "The workspace's own name, logo and colour, so an estimate can be " +
      "rendered in them. Every member sees all three in the shell.",
  },
  {
    prefix: "/api/cron",
    reason: "Machine endpoint, gated by lib/cron-auth.ts.",
  },
  {
    prefix: "/api/workflows",
    reason: "Machine endpoint, gated by lib/cron-auth.ts verifyCronSecret.",
  },
  {
    prefix: "/api/admin/page-agent/llm",
    reason:
      "Platform-owner-only LLM proxy, gated by requirePlatformOwnerOrApi404 and off unless PAGE_AGENT_ENABLED=1.",
  },
  {
    prefix: "/api/prod-co-bid/public",
    reason: "Public bid proposal decision link, gated by an unguessable token.",
  },
  {
    prefix: "/api/prod-co-bid",
    // Longest prefix wins, so the /public entry above still claims the token
    // routes; this one covers the authenticated remainder.
    reason:
      "Separate product surface with its own session: requireProductApiUser resolves the tenant and refuses a project-scoped user.",
  },
  {
    prefix: "/api/traffic/cron/rights-lookahead",
    reason:
      "Cross-workspace machine sweep, gated by lib/cron-auth.ts and its own workflow lock.",
  },
  {
    prefix: "/api/mcp/openai",
    exact: true,
    reason:
      "OpenAI package MCP endpoint. Its own bearer guard requires an active " +
      "owner or admin OAuth grant for this exact resource and exposes only production read tools.",
  },
  {
    prefix: "/api/mcp",
    exact: true,
    reason:
      "Production Engine's MCP server. No cookie session: it authenticates a " +
      "workspace API token (lib/api-tokens.ts) that resolves its tenant from the " +
      "token row and re-checks on every call that its maker is still an active " +
      "owner or admin, so the route is admin-bar gated by its own guard. Read-only.",
  },
  {
    prefix: "/api/v1",
    reason:
      "Production Engine's public REST API. No cookie session: every route " +
      "runs through lib/api-v1/route.ts, which authenticates a workspace API " +
      "token (lib/api-tokens.ts), resolves the tenant from the token row, " +
      "re-checks that its maker is still an active owner or admin, and " +
      "enforces the token's scopes from lib/api-v1/registry.ts. Scopes stand " +
      "in for sections because the holder is always an owner or admin. Off " +
      "unless API_V1_ENABLED=1.",
  },
  {
    prefix: "/api/oauth",
    reason:
      "Sign-in plumbing for connecting an AI assistant to /api/mcp: discovery " +
      "metadata, client registration and the code-for-token exchange. Machine " +
      "endpoints by nature, since the assistant calls them before it holds any " +
      "credential. They return no workspace data; the person approves the " +
      "connection on /oauth/authorize while signed in as an owner or admin.",
  },
  {
    prefix: "/api/health",
    reason:
      "Uptime probe. Unauthenticated by necessity, since a monitor cannot sign " +
      "in, and it answers four closed enums (up, database, migrations, time) " +
      "with no workspace data and no schema detail to gate.",
  },
  {
    prefix: "/api/stripe",
    reason: "Machine endpoint, gated by Stripe signature verification.",
  },
  {
    prefix: "/api/marketing",
    reason: "Public marketing-site capture; pre-tenant by nature.",
  },
  { prefix: "/api/blog", reason: "Public marketing content." },
  {
    prefix: "/api/portal",
    reason:
      "Client-portal surface with its own ClientUser session, not a Membership.",
  },
  {
    prefix: "/api/cs",
    reason:
      "Public call-sheet confirmation link, gated by an unguessable token.",
  },
  {
    prefix: "/api/avail",
    reason:
      "Public crew availability answer and calendar hold, gated by an unguessable token.",
  },
  {
    prefix: "/api/review/public",
    reason:
      "Public review-link surface: watch, note, and decide on a deliverable version, gated by an unguessable token.",
  },
  {
    prefix: "/api/calendar/feed",
    // The feed re-checks the Production grant itself on every poll
    // (lib/calendar-subscription.ts loadSubscriptionFeed), because a calendar
    // app has no session for this gate to read.
    reason:
      "A member's private calendar feed, polled by calendar apps with an unguessable token.",
  },
  {
    prefix: "/api/tcs",
    reason: "Public talent call-sheet confirmation link, gated by a token.",
  },
  {
    prefix: "/api/webhooks/resend",
    reason:
      "Machine endpoint, gated by the Resend (Svix) webhook signature. There " +
      "is no membership to check: the caller is Resend. Unlike the donor, an " +
      "unset signing secret rejects rather than skipping the check, because " +
      "the route writes a message onto a customer's opportunity.",
  },
  {
    prefix: "/api/webhooks/plaid",
    reason:
      "Machine endpoint, gated by Plaid's ES256 webhook signature " +
      "(lib/plaid-webhook-verify.ts), which fails closed. The caller is Plaid, " +
      "so there is no membership to check; the workspace comes from the URL " +
      "set at Link and the item is looked up inside its scope.",
  },
  {
    prefix: "/api/doc",
    reason: "Public document signing link, gated by an unguessable token.",
  },
  {
    prefix: "/api/crew-profile",
    reason: "Public crew self-service intake, gated by its own token.",
  },
  {
    prefix: "/api/screenshot",
    reason: "Public marketing screenshot renderer; reads no tenant data.",
  },
  {
    prefix: "/api/uploads/file",
    reason:
      "Linked uploads (logos, board images, photos) that used to be public Blob URLs; " +
      "served to whoever holds the link, and only keys under links/<uuid>/ are readable.",
  },
  {
    prefix: "/api/uploads",
    reason:
      "Shared upload sink; the caller's own section gate governs what it is for.",
  },
  {
    prefix: "/api/brand-logo",
    reason:
      "Workspace logos, which print on public client documents; only keys matching the logo pattern are readable.",
  },
  {
    prefix: "/api/tc",
    reason:
      "Public timecard sign-off by a crew member, gated by an unguessable token.",
  },
  {
    prefix: "/api/start",
    reason:
      "Public crew start packet (deal memo/W-9 status, contact form) by a crew member, gated by an unguessable token.",
  },
  {
    prefix: "/api/w9",
    reason:
      "Public W-9 upload by a crew member, gated by an unguessable token.",
  },
  {
    prefix: "/api/estimator",
    reason:
      "The standalone public estimator, which runs with no tenant at all. Not the workspace's Estimates section.",
  },
  {
    prefix: "/api/estimates/ai",
    reason:
      "Public marketing demo of the estimator, gated by lib/marketing-rate-limit.ts rather than a membership.",
  },
  {
    prefix: "/api/estimates/public",
    reason: "Public estimate approval link, gated by an unguessable token.",
  },
  {
    prefix: "/api/treatment",
    reason: "Public treatment images, gated by a current treatment token and an enabled page referencing the exact image.",
  },
  {
    prefix: "/api/admin/quickbooks/callback",
    reason:
      "QuickBooks OAuth redirect from Intuit. The route checks the signed state and requires the session cookie of the same user and workspace that started the connection.",
  },
];

/**
 * Paths that need WORKSPACE-ADMIN authority ON TOP OF whatever the two tables
 * above say about them. OWNER and ADMIN hold it. MEMBER and FIELD_PRODUCER do
 * not, whatever sections they were granted.
 *
 * WHY THIS TABLE EXISTS. Until it did, two different authorities decided what a
 * member could open and only one of them was written down. The section tables
 * answered the sidebar; `requireSystemPageAdmin()` (lib/system-page.ts)
 * answered the page. They disagreed, and the disagreement was visible: a member
 * granted `system` was shown a System row, clicked Sessions, and was redirected
 * to /app/account. The row was never openable by them.
 *
 * The System menu was not the shape of the problem, only its loudest instance.
 * /app/project-engine/sales-force carried the same guard at section `pipeline`,
 * a menu row nowhere near System for a page its holders could not open, and any
 * fix that annotated the System rows would have left it. That page is gone now,
 * so every PAGE entry below sits under /app/system. The ROUTES are where the
 * split still bites: the waive under /api/traffic/qc-passes is section `shoot`,
 * the approve under /api/change-orders is `financials`, and each needs the role
 * on top of a section that is not `system`. A flag on the System rows could not
 * say that then and cannot say it now.
 *
 * So the role requirement moves HERE, beside the section requirement, and
 * `decidePathAccess` answers both halves. The sidebar, the page guard and the
 * route wrapper ask one question of one module.
 *
 * scripts/check-section-permissions.ts holds this table and the guards together
 * in BOTH directions: a PAGE that carries an admin guard on a URL not listed
 * here fails the check (that is the bug above, stated generally), and a URL
 * listed here whose file carries no admin guard fails it too (the table would
 * be promising a guard that never runs).
 *
 * PAGES AND ROUTES, AND THE ROUTES NEEDED A METHOD.
 *
 * 221 route files under /api carry the same requirement, inherited from the
 * donor's convention that writes are admin work. They are spread across nearly
 * every section rather than concentrated in `system`, and they are NOT uniform
 * per URL: `GET /api/documents` is open to anyone holding the `documents`
 * section and `POST /api/documents` is not. A path-only table cannot say that,
 * and one that tried would have locked coordinators out of reading the
 * documents they are granted. Hence `methods`.
 *
 * They do not all ask for the same thing either. Two handlers demand the OWNER
 * rather than any administrator, so an entry can name a `level`.
 *
 * An entry with no `methods` applies to every method, which is what a page
 * wants. An entry with `methods` applies to exactly those.
 *
 * `*` matches exactly one segment, so a requirement below a dynamic segment can
 * be stated precisely: `/api/change-orders/*\/approve` is the approval on a
 * change order, not the change order. A literal segment outranks `*` at the same depth, the
 * way Next.js prefers a static route over a dynamic one, so
 * `/api/estimates/ai-panel` is not claimed by `/api/estimates/*`.
 *
 * THE /api ENTRIES WERE DERIVED FROM THE TREE, NOT WRITTEN FROM MEMORY. Every
 * exported handler in all 547 route files was parsed to find which methods
 * reach a role guard, and the table below is checked against that census on
 * every run of `check:sections` (lib/admin-guard-scan.ts), in both directions
 * and now at the level as well.
 *
 * The first census was wrong, which is the reason for that last clause. It
 * knew two of the four ways this codebase asks for a role and missed 157
 * handlers, including every route that calls `authorizeRequest`. The table
 * derived from it under-claimed rather than over-claimed, so nothing was
 * refused that should not have been, but it also produced a confident and
 * false report: that `DELETE /api/estimates/{id}` had no admin guard while
 * `PUT` did. Both have one. The scanner now names its seams in one function
 * and the check counts them, so the next miss is a build failure rather than
 * a paragraph someone believes.
 */
export const ADMIN_PATHS: readonly {
  /** Segment pattern. `*` matches exactly one segment. */
  prefix: string;
  /** Match this URL only, never its children. See /app/system. */
  exact?: boolean;
  /** Methods that need the role. Absent means all of them. */
  methods?: readonly string[];
  /** Whose authority. Absent means an owner or an admin. */
  level?: "owner";
  reason: string;
}[] = [
  {
    prefix: "/app/system",
    // EXACT, for the same reason `/app` is exact above. As a prefix this entry
    // would also claim /app/system/status-probe, which is a test fixture that
    // 404s unless PE_STATUS_PROBE=1, renders no tenant data, and carries no
    // admin guard. The table would then be promising a guard that is not there.
    exact: true,
    reason: "The workspace administration hub.",
  },
  {
    prefix: "/app/system/users",
    reason: "Members, their roles, and the section grants themselves.",
  },
  {
    prefix: "/app/system/sessions",
    reason: "Every signed-in session in the workspace, and the revoke button.",
  },
  {
    prefix: "/app/system/import",
    reason: "Bulk vendor and location import into the workspace's own records.",
  },
  {
    prefix: "/app/system/workspace",
    reason: "Workspace identity: name, branding, and timezone.",
  },
  {
    prefix: "/app/system/integrations",
    reason: "Third-party connections and their stored credentials.",
  },

  // ---------------------------------------------------------------------
  // ROUTES. Five kinds of thing keep the role, and the group comments below
  // name which. Everything else is the ordinary work of a granted section and
  // is not listed here at all.
  // ---------------------------------------------------------------------

  // ---- Changing the workspace itself ----
  {
    prefix: "/api/system/users",
    exact: true,
    methods: ["GET"],
    reason: "Who is in the workspace, what they hold, and what it costs.",
  },
  {
    prefix: "/api/system/users/*",
    level: "owner",
    methods: ["PATCH", "DELETE"],
    // The only entry not satisfied by an admin, and the reason `level` exists.
    // requireSystemAdmin({ ownerOnly: true }) reads the caller's
    // Membership.role and demands OWNER exactly.
    reason:
      "Changing another member's role, or removing them. An admin cannot " +
      "promote themselves, and cannot delete the owner.",
  },
  {
    prefix: "/api/system/invites",
    methods: ["GET", "POST", "DELETE"],
    reason: "Letting someone new into the workspace.",
  },
  {
    prefix: "/api/system/sessions",
    methods: ["GET", "DELETE"],
    reason: "Every signed-in session in the workspace, and the revoke button.",
  },
  {
    prefix: "/api/system/workspace",
    methods: ["GET", "POST", "PATCH"],
    reason: "Workspace identity: name, branding, and timezone.",
  },
  {
    prefix: "/api/system/integrations",
    methods: ["GET", "POST", "DELETE"],
    reason: "Third-party connections and their stored credentials.",
  },
  {
    prefix: "/api/system/example-project",
    methods: ["GET", "DELETE"],
    reason:
      "Seeding and clearing the worked example a new workspace starts on.",
  },
  {
    prefix: "/api/admin/integrations",
    methods: ["GET", "PATCH", "POST", "DELETE"],
    reason: "Model-context connections and their stored credentials.",
  },
  {
    prefix: "/api/admin/integrations/plaid/settings",
    methods: ["GET", "PUT"],
    reason:
      "The workspace's bank alert levels (low balance, large deposit), which " +
      "decide what every member's Slack and webhook destinations hear.",
  },
  {
    prefix: "/api/admin/import",
    methods: ["POST"],
    reason: "Bulk vendor and location import into the workspace's own records.",
  },
  {
    prefix: "/api/admin/contacts/sync",
    methods: ["POST"],
    reason:
      "Pulls a connected account's contacts into the workspace's own records, " +
      "in bulk, the same as the importer above.",
  },
  {
    prefix: "/api/admin/network-resources",
    methods: ["GET", "POST", "PATCH", "DELETE"],
    reason:
      "The shared production network, maintained for the whole workspace.",
  },
  {
    prefix: "/api/preferred-rates",
    methods: ["GET"],
    reason: "Paid vendor-rate history used to make a sourcing decision.",
  },
  {
    prefix: "/api/production/projects/*/members",
    methods: ["POST", "DELETE"],
    reason:
      "Who can see a project. GET is open to the `production` section so a " +
      "producer can see the crew list they are on.",
  },

  // ---- Money, and signing off on someone else's work ----
  {
    prefix: "/api/admin/burden-profile",
    methods: ["GET", "PUT"],
    reason:
      "The payroll burden rates every project's labour cost is derived from.",
  },
  {
    prefix: "/api/admin/cash-position",
    methods: ["POST"],
    reason: "Recomputes the workspace's cash position.",
  },
  {
    prefix: "/api/admin/estimates/pending-responses-count",
    methods: ["GET"],
    reason:
      "Counts client estimate responses awaiting acknowledgement across the workspace.",
  },
  {
    prefix: "/api/admin/quickbooks",
    methods: ["POST", "PATCH"],
    reason: "Connecting, syncing and reconciling the workspace's accounting.",
  },
  {
    prefix: "/api/finance/actualization",
    methods: ["GET", "PATCH", "DELETE"],
    reason: "What a project actually cost against what it was budgeted.",
  },
  {
    prefix: "/api/finance/overage-requests/*",
    methods: ["GET", "PATCH", "DELETE"],
    reason:
      "Approving spend above an agreed budget. Asking for it is the " +
      "producer's, and POST is theirs; answering is not.",
  },
  {
    prefix: "/api/purchase-orders",
    methods: ["GET", "POST", "PATCH", "DELETE"],
    reason: "Issuing and cancelling a PO moves the project's committed cost.",
  },
  {
    prefix: "/api/crew-invoices",
    methods: ["PATCH"],
    reason: "Approving or rejecting an invoice a crew member submitted.",
  },
  {
    prefix: "/api/crew-invoices/*/bank-payment",
    methods: ["POST", "DELETE"],
    reason:
      "Marking a crew bill paid from a matched bank withdrawal, or dismissing " +
      "the match. The same decision as marking it paid by hand above.",
  },
  {
    prefix: "/api/change-orders/*/approve",
    methods: ["POST"],
    reason:
      "Accepting a change to what the client owes. Drafting it is `production`.",
  },
  {
    prefix: "/api/change-orders/*/reject",
    methods: ["POST"],
    reason: "Refusing one, which is the same decision in the other direction.",
  },
  {
    prefix: "/api/documents/*/invoice-status",
    methods: ["POST"],
    reason: "Marking an invoice paid or unpaid against a signed document.",
  },
  {
    prefix: "/api/production/projects/*/phase-gate",
    methods: ["POST"],
    reason: "Overriding a phase gate the project has not actually cleared.",
  },
  {
    prefix: "/api/production/projects/*/assistant/draft-action",
    methods: ["POST"],
    reason:
      "Drafting a producer action from the project intelligence run; the donor endpoint requires an administrator.",
  },
  {
    prefix: "/api/vendor-commitments",
    exact: true,
    methods: ["GET", "POST"],
    reason:
      "The donor restricts reading and creating vendor commitments to an administrator.",
  },
  {
    prefix: "/api/vendor-commitments/*",
    methods: ["GET", "PATCH", "DELETE"],
    reason:
      "The donor restricts reading, editing, and deleting one vendor commitment to an administrator.",
  },
  {
    prefix: "/api/vendor-commitments/*/status",
    methods: ["POST"],
    reason:
      "The donor restricts advancing a vendor commitment lifecycle to an administrator.",
  },
  {
    prefix: "/api/vendor-commitments/*/cancel",
    methods: ["POST"],
    reason:
      "The donor restricts cancelling a vendor commitment to an administrator.",
  },
  {
    prefix: "/api/vendor-quotes",
    exact: true,
    methods: ["GET", "POST"],
    reason:
      "The donor restricts reading and creating vendor quotes to an administrator.",
  },
  {
    prefix: "/api/vendor-quotes/*",
    methods: ["GET", "PATCH", "DELETE"],
    reason:
      "The donor restricts reading, editing, and deleting one vendor quote to an administrator.",
  },
  {
    prefix: "/api/vendor-quotes/*/status",
    methods: ["POST"],
    reason:
      "The donor restricts advancing a vendor quote lifecycle to an administrator.",
  },
  {
    prefix: "/api/vendor-quotes/*/expire",
    methods: ["POST"],
    reason: "The donor restricts expiring a vendor quote to an administrator.",
  },
  {
    prefix: "/api/vendor-quotes/*/convert",
    methods: ["POST"],
    reason:
      "The donor restricts converting a vendor quote to an administrator.",
  },
  {
    prefix: "/api/vendor-invoices/*",
    methods: ["GET", "PATCH", "DELETE"],
    reason:
      "The donor restricts reading, editing, and deleting one vendor invoice to an administrator.",
  },
  {
    prefix: "/api/vendor-invoices/*/quickbooks",
    methods: ["POST"],
    reason:
      "Pushing, voiding, or refreshing a vendor invoice's QuickBooks Bill moves money outside this workspace, the same authority as editing or deleting the invoice itself.",
  },
  {
    prefix: "/api/traffic/qc-passes/*/waive",
    methods: ["POST"],
    reason:
      "Waiving a QC failure is a decision to deliver something that failed.",
  },
  {
    prefix: "/api/traffic/legal-copy/*/approve",
    methods: ["POST"],
    reason: "Approving legal copy signs off words that may be delivered.",
  },
  {
    prefix: "/api/traffic/uploads",
    methods: ["POST"],
    reason:
      "Minting a private Blob token for a deliverable or localization sidecar.",
  },
  {
    prefix: "/api/traffic/localizations/*/file",
    methods: ["GET"],
    reason:
      "Reading a private localization sidecar from the tenant's Blob store.",
  },
  {
    prefix: "/api/traffic/packages/*/file",
    methods: ["GET"],
    reason: "Reading a private delivery package from the tenant's Blob store.",
  },
  {
    prefix: "/api/traffic/expiration-events",
    exact: true,
    methods: ["GET"],
    reason:
      "Lists the workspace-wide rights-expiration response queue for an administrator.",
  },
  {
    prefix: "/api/traffic/versions/*/advance",
    methods: ["POST"],
    reason: "Advancing a version is the call that it is ready to go out.",
  },
  {
    prefix: "/api/wrap/archive-records/*/verify",
    methods: ["POST"],
    reason: "Signing off that the archive is real and complete.",
  },
  {
    prefix: "/api/wrap/vendor-closeouts/*/reopen",
    methods: ["POST"],
    reason: "Reopening a closeout that was already signed off.",
  },
  {
    prefix: "/api/wrap/projects/*/close",
    methods: ["POST"],
    reason:
      "Closing a project out is the last word on what it cost and earned.",
  },
  {
    prefix: "/api/wrap/projects/*/reopen",
    methods: ["POST"],
    reason:
      "Reopening reverses the close, so it answers to the same bar as closing.",
  },

  // ---- Anything that leaves the workspace ----
  {
    prefix: "/api/estimates/*/send",
    methods: ["POST"],
    reason: "Sends the estimate to the client.",
  },
  {
    prefix: "/api/estimates/*/share",
    methods: ["GET", "POST", "DELETE"],
    reason: "The link that shows an estimate to someone with no account.",
  },
  {
    prefix: "/api/estimates/*/view-token",
    methods: ["POST", "DELETE"],
    reason: "Minting and revoking the token that share link carries.",
  },
  {
    prefix: "/api/scope-engine/briefs/*/send-options",
    methods: ["POST"],
    reason: "Sends the priced options to the client.",
  },
  {
    prefix: "/api/scope-engine/briefs/*/share",
    methods: ["GET", "POST", "DELETE"],
    reason: "The public link to a brief, and the token in it.",
  },
  {
    prefix: "/api/production/callsheets/*/share",
    methods: ["GET", "POST", "DELETE"],
    reason:
      "The public link to a call sheet, which carries crew contact detail.",
  },
  {
    prefix: "/api/production/talent-callsheets/*/share",
    methods: ["GET", "POST", "DELETE"],
    reason: "The public link to a talent call sheet.",
  },
  {
    prefix: "/api/production/shoot-day-schedules/*/share",
    methods: ["GET", "POST", "DELETE"],
    reason: "The public link to a shoot day schedule.",
  },
  {
    prefix: "/api/production/shotlists/*/share",
    methods: ["GET", "POST", "DELETE"],
    reason: "The public link to a shot list.",
  },
  {
    prefix: "/api/production/projects/*/treatment/*/view-token",
    methods: ["DELETE"],
    reason: "Revokes the link a treatment was shared on.",
  },
  {
    prefix: "/api/documents/*/share",
    methods: ["POST"],
    reason: "Sending a document out for signature.",
  },
  {
    prefix: "/api/library/documents/*/share",
    methods: ["POST"],
    reason: "Handing a company document to someone outside the workspace.",
  },
  {
    prefix: "/api/people/contacts/*/email",
    methods: ["POST"],
    reason: "Email to a contact, from the workspace's own address.",
  },
  {
    prefix: "/api/people/crew/*/email",
    methods: ["POST"],
    reason: "Email to a crew member, same address and same signature.",
  },
  {
    prefix: "/api/people/opportunities/*/messages",
    methods: ["POST"],
    reason:
      "Client messages on an opportunity. Drafting one is `crm`; this is the " +
      "route that puts it in front of them.",
  },
  {
    prefix: "/api/people/contacts/*/drip-pause",
    methods: ["POST"],
    reason:
      "Control of an outbound sequence already running against a contact.",
  },
  // Named one authoring surface at a time rather than the whole /api/blog
  // namespace. The namespace also holds the two routes a READER calls from a
  // workspace's public blog, /api/blog/*/subscribe and /api/blog/*/unsubscribe,
  // which have no session at all. A blanket prefix here would have declared
  // those admin-only, and an unsubscribe link an admin has to click is not an
  // unsubscribe link.
  {
    prefix: "/api/blog/posts",
    methods: ["POST", "PATCH", "DELETE"],
    reason: "Writing and deleting the workspace's posts.",
  },
  // /api/blog/preview is a GET only, so it needs no entry here. The old
  // blanket prefix covered it on paper and gated nothing in practice.
  {
    prefix: "/api/blog/notify",
    methods: ["POST"],
    reason:
      "Broadcasting a post to the workspace's subscriber list. The only bulk " +
      "send in the product, and it mails people on the workspace's behalf.",
  },
  {
    prefix: "/api/blog/social",
    methods: ["POST", "PATCH", "DELETE"],
    reason: "The social pushes that publish a post in public.",
  },

  // ---- Tax and identity detail ----
  {
    prefix: "/api/pre-pro/payroll",
    methods: ["GET", "PUT"],
    reason:
      "GLM restricts the per-project payroll account and readiness packet to workspace administrators.",
  },
  {
    prefix: "/api/pre-pro/holds",
    methods: ["GET", "POST", "PATCH", "DELETE"],
    reason:
      "GLM restricts the complete pre-production hold lifecycle to workspace administrators.",
  },
  {
    prefix: "/api/pre-pro/startwork",
    methods: ["GET", "POST", "PATCH"],
    reason:
      "Startwork paperwork carries tax and identity numbers. The rest of " +
      "pre-production moved to its section; this did not.",
  },
];

/**
 * READS FOLLOW THE SECTION. SO DOES ORDINARY WORK. FIVE THINGS KEEP THE ROLE.
 *
 * The donor's convention was that every write is an administrator's. It was
 * applied by hand, one route at a time, and it produced 322 guarded handlers:
 * a member granted `shoot` could open the DPR and not log a meal break on it,
 * and the person running the day is definitionally not an administrator. The
 * same held for `production` and `pre_pro`, so it was one decision about all
 * three rather than three.
 *
 * The rule that replaced it:
 *
 *   A section grant carries the ordinary work of its area. Reading it,
 *   creating records in it, and correcting them. Five things keep the role,
 *   and they are the five groups this table is written in:
 *
 *     1. Anything that changes the workspace itself. Members, invites,
 *        sessions, branding, integrations, and who is on a project.
 *     2. Anything that approves money or moves it. Rates, POs, invoices,
 *        overages, change-order decisions, closing a project out, and every
 *        sign-off that overrides a gate somebody else failed.
 *     3. Anything that leaves the workspace. Sends, share links, view tokens,
 *        outbound email, published posts.
 *     4. Tax and identity detail, which is startwork and nothing else.
 *     5. Exact donor admin-only operational routes. These are the pending
 *        estimate-response and rights-expiration queues, plus the per-project
 *        payroll packet. The clone preserves the donor guard rather than
 *        inventing a broader Production Engine role rule.
 *
 * 191 handlers stopped requiring a role. NONE started: the sweep was applied
 * as a filter over the already-guarded set, so it can only ever loosen, and
 * "the role requirement only ever shrank" is a test rather than a claim.
 *
 * WHAT IT COST TO GET RIGHT, twice over:
 *
 *  - DELETE is not a fourth rule. 77 of the 135 delete handlers were already
 *    section-only, including a project's own delete, so making deletes admin
 *    would have TIGHTENED more code than it matched.
 *  - Loosening the role made 73 section mismatches visible that had never
 *    mattered. While a write needed an administrator it was refused before its
 *    section was consulted, so a project's shoot tab calling `shoot` routes,
 *    or its wrap tab calling `wrap` routes, cost nothing and showed up
 *    nowhere. Those are answered in SHARED_PATHS above, in the same shape as
 *    the pre-pro rows that were already there.
 *
 * `/api/system` stays admin all the way down, which is correct: its pages are
 * admin-only too, so nothing is offered that cannot be opened.
 *
 * The first measurement of the cross-section half said 132 and was wrong: 100
 * of those were calls to routes that needed the ROLE, where the section is
 * beside the point, because the member is refused either way and an
 * administrator holds every section. 38 were real and were fixed. Those 100
 * are where most of the 73 above came from, which is the same fact arriving
 * from the other side once the role stopped answering first.
 */

/**
 * WHO ELSE NEEDS THIS ROUTE.
 *
 * One section per URL says who a route BELONGS to, and that was never the same
 * question as who needs to call it. A screen is not confined to one area: the
 * new-document page has a project picker, a producer requests an overage from
 * inside the project they are running, a coordinator cancels a booking from the
 * person's own record. Every one of those is a page in one section calling a
 * route in another, and each was a 403 the UI had no way to explain, on a page
 * the member was correctly allowed to open.
 *
 * Reclassifying the route does not fix it, because the other callers are real
 * too: /api/pre-pro/holds genuinely belongs to `pre_pro` AND is genuinely
 * driven from a `production` page. So the extra callers are written down here
 * instead, narrowly, with the method and the reason.
 *
 * EVERY ROW WAS DERIVED FROM A PAGE THAT ACTUALLY CALLS IT. scripts/
 * check-section-permissions.ts walks the fetches out of every section-gated
 * page and fails the build twice over: once if a page calls a route its own
 * section cannot reach, and once if a row here is not needed by any page. A
 * grant that outlives its caller is how a table like this turns into a set of
 * permissions nobody can account for.
 *
 * Same matching as ADMIN_PATHS: `*` is one segment, longest wins, a literal
 * outranks a wildcard, absent `methods` means all of them.
 */
export const SHARED_PATHS: readonly {
  prefix: string;
  exact?: boolean;
  methods?: readonly string[];
  /** Sections that may use this path besides the one that owns it. */
  sections: readonly AppSection[];
  reason: string;
}[] = [
  // Lookups. A picker is not a feature of the area it happens to live in.
  {
    prefix: "/api/production/people/picker",
    methods: ["GET"],
    sections: ["crew", "documents", "pipeline"],
    reason:
      "The person picker. Four areas assign work to a human being, and the " +
      "list of names is the same list in all of them.",
  },
  {
    prefix: "/api/production/projects",
    exact: true,
    methods: ["GET"],
    sections: ["documents"],
    reason: "The project a new document is being filed against.",
  },
  {
    prefix: "/api/production/projects/*",
    exact: true,
    methods: ["GET"],
    sections: ["documents"],
    reason:
      "That project, once chosen. EXACT so it does not carry `documents` into " +
      "the project's members, scripts or budget.",
  },
  {
    prefix: "/api/documents",
    methods: ["GET"],
    sections: ["crew", "production"],
    reason:
      "A crew member's paperwork on their own record, and a project's on the " +
      "project. Reading only; filing one stays with `documents`.",
  },

  // Money written from the project that spends it.
  {
    prefix: "/api/funding",
    methods: ["POST", "PUT"],
    sections: ["production"],
    reason:
      "The funding plan and its milestones, edited from the project page. " +
      "Producers set the schedule; `financials` still owns everything else.",
  },
  {
    prefix: "/api/finance/overage-requests",
    methods: ["POST"],
    sections: ["production"],
    reason:
      "Asking to spend above budget is the producer's move. Advancing and " +
      "resolving the request needs an administrator, which has not changed.",
  },
  {
    prefix: "/api/finance/*/actualization",
    methods: ["POST"],
    sections: ["production"],
    reason:
      "Recording what a line actually cost, from the project it cost it on.",
  },
  {
    prefix: "/api/finance/*/hot-cost-snapshots",
    methods: ["GET", "POST"],
    sections: ["production"],
    reason:
      "Freezing where the project's cost stands, from the shoot page where " +
      "the overage is being watched. The same move as actualization above: " +
      "the producer records the position, `financials` still owns what is " +
      "done about it. The totals are computed server-side by lib/efc.ts from " +
      "the project's own budget, so this reads no wider than the project.",
  },
  {
    prefix: "/api/finance/*/bank-activity",
    methods: ["GET"],
    sections: ["production"],
    reason:
      "The Bank activity panel on a project's budget: bank charges already " +
      "coded to THIS project and deposits matched to ITS invoices. Read-only " +
      "and no wider than the project, the same reach as the budget's actuals " +
      "beside it. Coding charges and the workspace's cash stay `financials`.",
  },
  {
    prefix: "/api/vendor-invoices",
    methods: ["POST"],
    sections: ["resources"],
    reason: "Logging the invoice that vendor sent, on the same page.",
  },
  {
    prefix: "/api/vendor-invoices/*/payment-status",
    methods: ["POST"],
    // `resources` because this prefix is more specific than the plain
    // `/api/vendor-invoices` row above and so wins over it for this exact
    // URL: without naming `resources` here too, a member holding only
    // `resources` would lose the click that app/app/vendors/purchase-orders/
    // [id]/page.tsx already draws (PaymentAdvance on a purchase order's own
    // invoice). `production` is the new reach, for the on-set page below.
    sections: ["production", "resources"],
    reason:
      "Approving, scheduling or marking a vendor invoice paid, from the " +
      "purchase order it belongs to (`resources`) and from the on-set page, " +
      "a shortcut for the shoot-day producer standing on set rather than at " +
      "the Money desk (`production`). `financials` still owns the invoice " +
      "record itself and every other move on it.",
  },

  // Pre-production, run from the project rather than from the module.
  {
    prefix: "/api/pre-pro/permits",
    sections: ["production"],
    reason: "Filing a permit for a shoot day, from the project's permits tab.",
  },
  {
    prefix: "/api/pre-pro/permit-requirements",
    sections: ["production"],
    reason: "What that permit needs before it can be filed, on the same tab.",
  },

  // The rest, each with one caller.
  {
    prefix: "/api/production/locations",
    sections: ["resources"],
    reason:
      "Locations are a resources feature that happens to be filed under " +
      "/api/production. /app/locations is the only page that writes them.",
  },
  {
    prefix: "/api/projects/*/bookings",
    methods: ["POST", "DELETE"],
    sections: ["crm"],
    reason:
      "Cancelling a booking from the person's engagement list, which is where " +
      "someone finds out they cannot make the day.",
  },

  // ---------------------------------------------------------------------
  // INSIDE A PROJECT.
  //
  // Six sections keep their own screens AND appear as tabs inside a project.
  // The tab is at /app/production/projects/{id}/..., so `production` is what
  // opens it, and the routes behind it belong to the section named in the next
  // segment. Both are right, which is what this table is for. The rows below
  // are the same decision already made for holds and permits above, applied to
  // the rest of the project's interior.
  //
  // They are only load-bearing since the role stopped standing in front of
  // them. While every write here needed an administrator, a member was refused
  // before the section was ever consulted, so the mismatch cost nothing and
  // showed up nowhere. Reads follow the section now, and these are the reads.
  // ---------------------------------------------------------------------
  {
    prefix: "/api/shoot",
    sections: ["production"],
    reason:
      "The shoot-day record, written from the project's own shoot tabs. The " +
      "person filling in a DPR is running the day.",
  },
  {
    prefix: "/api/traffic",
    sections: ["production"],
    reason:
      "The delivery tabs inside a project. Waiving a QC failure and advancing " +
      "a version still need the role; logging the work does not.",
  },
  {
    prefix: "/api/wrap",
    sections: ["production"],
    reason:
      "The wrap tabs inside a project. Closing the project out still needs " +
      "the role.",
  },
  {
    prefix: "/api/pre-pro/coi-records",
    sections: ["production"],
    reason: "Insurance certificates, chased from the project's COI tab.",
  },
  {
    prefix: "/api/pre-pro/coi-requests",
    sections: ["production"],
    reason: "Asking a vendor for one, from the same tab.",
  },
  {
    prefix: "/api/change-orders",
    methods: ["GET", "POST"],
    sections: ["production"],
    reason:
      "Drafting a change order and reading the project's own. Approving and " +
      "rejecting are in ADMIN_PATHS and are not reachable through this.",
  },
  {
    prefix: "/api/scope-engine/projects/*/seed-brief",
    methods: ["POST"],
    sections: ["production"],
    reason: "Starting a scope brief from the project it is for.",
  },
  {
    prefix: "/api/documents/*",
    methods: ["DELETE"],
    sections: ["production"],
    reason:
      "Removing a document from the project's Documents tab. Scoped to the " +
      "document itself: sharing it and marking it paid are ADMIN_PATHS rows.",
  },

  // ---------------------------------------------------------------------
  // PEOPLE. /api/people is `crm` by prefix, and predates the sections that
  // now own two of its trees. The rows below hand each tree to the section
  // whose screens drive it, rather than moving the route and taking it away
  // from `crm`, which reads all of it from the people desk.
  // ---------------------------------------------------------------------
  {
    prefix: "/api/people/crew",
    exact: true,
    methods: ["GET"],
    sections: ["crew", "documents", "production"],
    reason:
      "The crew list, which is a picker on a call sheet, a schedule day and a " +
      "new document as often as it is the crew desk itself.",
  },
  {
    prefix: "/api/people/crew/*",
    sections: ["crew"],
    reason:
      "One crew member's record, edited from the crew desk. Emailing them is " +
      "an ADMIN_PATHS row.",
  },
  {
    prefix: "/api/people/*/w9-request",
    exact: true,
    methods: ["POST"],
    sections: ["crew", "production"],
    reason:
      "Asking a crew member for their W-9, from the crew desk and from a " +
      "project's start paperwork, where a missing W-9 is noticed.",
  },
  {
    prefix: "/api/people/opportunities",
    exact: true,
    methods: ["GET"],
    sections: ["estimates"],
    reason: "Which opportunity an estimate is for, on the estimate itself.",
  },
  {
    prefix: "/api/people/opportunities/*",
    sections: ["pipeline"],
    reason:
      "One opportunity: its stage, its notes, and the assistant work on it. " +
      "The pipeline board is where all of that is done. Sending a message to " +
      "the client is an ADMIN_PATHS row.",
  },
  {
    prefix: "/api/people/activities",
    sections: ["crew", "pipeline"],
    reason:
      "The activity log is written from whichever desk the thing happened on.",
  },
  {
    prefix: "/api/people/contacts",
    exact: true,
    methods: ["GET"],
    sections: ["estimates"],
    reason: "Who the estimate is addressed to.",
  },
];

export type SectionResolution =
  | { kind: "gated"; section: AppSection; prefix: string }
  | { kind: "ungated"; prefix: string; reason: string }
  | { kind: "unclassified" };

export type AdminResolution =
  | { required: true; level: "owner" | "admin"; prefix: string; reason: string }
  | { required: false };

function prefixMatches(
  pathname: string,
  prefix: string,
  exact = false,
): boolean {
  if (exact) return pathname === prefix;
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Classify a URL path. Longest matching prefix wins across BOTH tables, so
 * `/api/admin/cash-position` resolves to `financials` even though `/api/admin`
 * has no entry, and an ungated carve-out can sit inside a gated tree.
 *
 * Returns `unclassified`, never a default-open guess, for a path no entry
 * covers. Callers decide: the runtime seams fail closed, and the build gate
 * fails the check so the classification is written down before the URL ships.
 */
export function resolveSection(pathname: string): SectionResolution {
  const path = pathname.split("?")[0].replace(/\/+$/, "") || "/";
  let best: SectionResolution = { kind: "unclassified" };
  let bestLength = -1;

  for (const entry of GATED_PATHS) {
    if (prefixMatches(path, entry.prefix) && entry.prefix.length > bestLength) {
      best = { kind: "gated", section: entry.section, prefix: entry.prefix };
      bestLength = entry.prefix.length;
    }
  }
  for (const entry of UNGATED_PATHS) {
    if (
      prefixMatches(path, entry.prefix, entry.exact) &&
      entry.prefix.length > bestLength
    ) {
      best = { kind: "ungated", prefix: entry.prefix, reason: entry.reason };
      bestLength = entry.prefix.length;
    }
  }
  return best;
}

/** The HTTP methods a route can require. A page load is a GET. */
export const DEFAULT_METHOD = "GET";

function segmentsOf(path: string): string[] {
  return path.split("/").filter(Boolean);
}

/**
 * Segment match with `*` standing for exactly one segment.
 *
 * Returns a SPECIFICITY score rather than a boolean so the caller can pick the
 * best entry: deeper wins, and at equal depth more literal segments win. That
 * second half is what stops `/api/estimates/*` claiming
 * `/api/estimates/ai-panel`, and it is the same preference Next.js applies when
 * a static route and a dynamic one could both serve a URL.
 */
function patternScore(
  path: readonly string[],
  pattern: string,
  exact = false,
): number | null {
  const parts = segmentsOf(pattern);
  if (exact ? path.length !== parts.length : path.length < parts.length) {
    return null;
  }
  let literals = 0;
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === "*") continue;
    if (parts[i] !== path[i]) return null;
    literals++;
  }
  return parts.length * 100 + literals;
}

/**
 * Does this URL and method need workspace-admin authority as well as a section?
 *
 * Independent of `resolveSection`: the two requirements stack rather than
 * override, so approving a change order needs the `financials` section AND the
 * admin role, and neither table has to know about the other.
 *
 * The method matters because most /api entries are write-only. The BEST-matching
 * entry decides, and it decides both ways: if the winning entry lists methods
 * and this is not one of them, the answer is no, and a broader entry further up
 * the tree does not get to override it. That is what lets
 * `GET /api/documents/{id}` stay open while `PATCH` on the same URL does not.
 */
function bestPattern<T extends { prefix: string; exact?: boolean }>(
  pathname: string,
  entries: readonly T[],
): T | null {
  const path = segmentsOf(pathname.split("?")[0]);
  let best: T | null = null;
  let bestScore = -1;
  for (const entry of entries) {
    const score = patternScore(path, entry.prefix, entry.exact);
    if (score !== null && score > bestScore) {
      best = entry;
      bestScore = score;
    }
  }
  return best;
}

export function resolveAdminPath(
  pathname: string,
  method: string = DEFAULT_METHOD,
): AdminResolution {
  const best = bestPattern(pathname, ADMIN_PATHS);
  if (!best) return { required: false };
  if (best.methods && !best.methods.includes(method.toUpperCase())) {
    return { required: false };
  }
  return {
    required: true,
    level: best.level ?? "admin",
    prefix: best.prefix,
    reason: best.reason,
  };
}

/**
 * Which OTHER sections may use this URL and method.
 *
 * `resolveSection` answers who OWNS a path. This answers who else needs it, and
 * the two are different questions because a screen is not confined to one area:
 * the Documents page has a project picker, a producer requests an overage from
 * inside the project, a coordinator cancels a booking from the person's record.
 * Each of those is a page in one section calling a route in another, and with
 * one section per URL every one of them was a 403 the UI could not explain.
 *
 * Empty for a path nobody else needs, which is nearly all of them.
 */
export function resolveSharedPath(
  pathname: string,
  method: string = DEFAULT_METHOD,
): (typeof SHARED_PATHS)[number] | null {
  const best = bestPattern(pathname, SHARED_PATHS);
  if (!best) return null;
  if (best.methods && !best.methods.includes(method.toUpperCase())) return null;
  return best;
}

export function resolveSharedSections(
  pathname: string,
  method: string = DEFAULT_METHOD,
): readonly AppSection[] {
  return resolveSharedPath(pathname, method)?.sections ?? [];
}

/**
 * Read grants off a Membership.permissions value. Tolerates every legacy and
 * malformed shape by returning an EMPTY list: a permissions blob that cannot
 * be understood grants nothing. Unknown keys (a section deleted from the
 * vocabulary, or a hand-edited row) are dropped rather than carried.
 */
export function parseSectionGrants(value: unknown): AppSection[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const raw = (value as { sections?: unknown }).sections;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<AppSection>();
  for (const entry of raw) if (isAppSection(entry)) seen.add(entry);
  // Ordered by the vocabulary, not by insertion, so stored rows and UI lists
  // compare equal regardless of the order an admin ticked the boxes.
  return APP_SECTION_KEYS.filter((key) => seen.has(key));
}

/** The persisted shape. Always writes the canonical order. */
export function serializeSectionGrants(sections: readonly string[]): {
  sections: AppSection[];
} {
  const seen = new Set(sections.filter(isAppSection));
  return { sections: APP_SECTION_KEYS.filter((key) => seen.has(key)) };
}

/**
 * The workspace's administrators.
 *
 * One fact with two consequences, which is why the section predicate below is
 * this one under another name rather than a second comparison someone has to
 * keep in step: an administrator holds every section implicitly, AND satisfies
 * every `admin`-level entry in ADMIN_PATHS.
 *
 * Anything else, including an absent or unrecognised role, is gated. The role
 * strings are the persisted enum values, so a lowercased display copy is NOT an
 * administrator here; that is deliberate deny-by-default, and the reason the
 * shell passes the raw role rather than the one it prints.
 */
/** The four persisted Membership.role values. */
export type MembershipRoleKey = "OWNER" | "ADMIN" | "MEMBER" | "FIELD_PRODUCER";

/**
 * What a role is CALLED, for anywhere a person reads it.
 *
 * Here rather than in the users screen that first defined it, because the
 * other place a role is shown to a human is /join, the first page a new
 * teammate ever sees, and that page printed `role.toLowerCase()` instead. A
 * field producer was invited "as field_producer".
 *
 * The persisted values stay the wire format. `holdsWorkspaceAdmin` above says
 * why: a lowercased display copy is deliberately not an administrator, so the
 * printed string and the compared string must never be the same string.
 */
export const MEMBERSHIP_ROLE_LABELS: Record<MembershipRoleKey, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  MEMBER: "Member",
  FIELD_PRODUCER: "Field producer",
};

export function holdsWorkspaceAdmin(role: string | null | undefined): boolean {
  return role === "OWNER" || role === "ADMIN";
}

/**
 * The one role that satisfies EVERY requirement this module can state.
 *
 * `admin` used to be that role, and the fast paths in app/app/layout.tsx and
 * lib/route-tenant.ts skipped the whole decision on the strength of it. Then
 * the census found PATCH and DELETE on /api/system/users/{id} guarded by
 * `requireSystemAdmin({ ownerOnly: true })`, which reads the caller's
 * Membership.role and demands OWNER. An admin no longer opens everything, so
 * the skip is an owner's alone and the seams ask THIS.
 *
 * An admin loses nothing by taking the long way: `decidePathAccess` grants
 * them every section and every `admin`-level path, so the only answer that
 * changes is the owner-only one, which the handler was going to refuse anyway.
 */
export function holdsWorkspaceOwner(role: string | null | undefined): boolean {
  return role === "OWNER";
}

/**
 * OWNER and ADMIN hold every section implicitly: see the ROLE BYPASS note at
 * the top. Kept as its own name because callers ask it for a different reason
 * than they ask `holdsWorkspaceAdmin`, and delegating means the two answers
 * cannot drift.
 */
export function roleHoldsAllSections(role: string | null | undefined): boolean {
  return holdsWorkspaceAdmin(role);
}

/** Everything this membership can open, role bypass included. */
export function grantedSections(
  role: string | null | undefined,
  permissions: unknown,
): AppSection[] {
  if (roleHoldsAllSections(role)) return [...APP_SECTION_KEYS];
  return parseSectionGrants(permissions);
}

/** The single authority predicate. Both enforcement seams call this. */
export function canAccessSection(
  role: string | null | undefined,
  permissions: unknown,
  section: AppSection,
): boolean {
  if (roleHoldsAllSections(role)) return true;
  return parseSectionGrants(permissions).includes(section);
}

/**
 * What a membership carries into an access decision: its role and the sections
 * it holds.
 *
 * An OBJECT rather than the bare section list this used to take, and the change
 * is the point of the whole exercise. A positional list let a caller supply the
 * section half and silently omit the role half, and one caller did: the sidebar
 * filtered by section, the page guard checked the role, and neither knew about
 * the other. Both fields named at every call site means a caller can no longer
 * answer half the question by accident, and the compiler said so at each of
 * them when this changed.
 */
export type MembershipAuthority = {
  role?: string | null;
  /** What `grantedSections` returned, i.e. the role bypass already applied. */
  sections?: readonly AppSection[] | null;
};

/**
 * THE authority predicate: can this membership open this path?
 *
 * Every seam asks this one function: the sidebar (lib/app-nav.ts), the page
 * gate (app/app/layout.tsx), the route wrapper (lib/route-tenant.ts). So the
 * menu cannot offer a door the gate refuses.
 *
 * Two requirements, checked in the order a person would explain them: the
 * SECTION the path belongs to, then the workspace-admin ROLE if the path needs
 * one on top. `reason` names whichever one refused, so a caller can say what
 * happened rather than only that something did.
 *
 * `allow` is only ever true for an explicitly ungated path or a held section,
 * and never for a path that needs admin held by someone who is not one. An
 * unclassified path is DENIED, before either check, and denied even for an
 * administrator: the build gate exists so that state is caught in CI, but if
 * one ever reaches production it must fail closed rather than open.
 *
 * The section half takes the RESOLVED list (what `grantedSections` returned and
 * the tenant context carries), so the role bypass is applied at the auth seam.
 * It is re-applied here for an administrator whose grants did not resolve, a
 * context built by hand, as tests and scripts do, may carry no sections at all,
 * and an owner must not be shut out of their own workspace by a missing list.
 */
export function decidePathAccess(
  pathname: string,
  authority: MembershipAuthority,
  /** Defaults to GET, which is what a page load and a nav row are. */
  method: string = DEFAULT_METHOD,
): {
  allow: boolean;
  section: AppSection | null;
  needsWorkspaceAdmin: boolean;
  /** Which requirement refused, so a caller can say the true thing. */
  refusedBy:
    "classification" | "section" | "workspaceAdmin" | "workspaceOwner" | null;
  reason: string;
} {
  const admin = resolveAdminPath(pathname, method);
  const needsWorkspaceAdmin = admin.required;
  const isAdmin = holdsWorkspaceAdmin(authority.role);
  const resolution = resolveSection(pathname);

  if (resolution.kind === "unclassified") {
    return {
      allow: false,
      section: null,
      needsWorkspaceAdmin,
      refusedBy: "classification",
      reason: `${pathname} is not classified in lib/section-permissions.ts`,
    };
  }

  const section = resolution.kind === "gated" ? resolution.section : null;
  const grants = authority.sections ?? [];
  const held =
    section === null ||
    isAdmin ||
    grants.includes(section) ||
    resolveSharedSections(pathname, method).some((shared) =>
      grants.includes(shared),
    );
  if (!held) {
    return {
      allow: false,
      section,
      needsWorkspaceAdmin,
      refusedBy: "section",
      reason: `section ${section}`,
    };
  }
  if (admin.required) {
    const satisfied =
      admin.level === "owner" ? holdsWorkspaceOwner(authority.role) : isAdmin;
    if (!satisfied) {
      return {
        allow: false,
        section,
        needsWorkspaceAdmin,
        refusedBy:
          admin.level === "owner" ? "workspaceOwner" : "workspaceAdmin",
        reason: `workspace ${admin.level}: ${admin.reason}`,
      };
    }
  }
  return {
    allow: true,
    section,
    needsWorkspaceAdmin,
    refusedBy: null,
    reason:
      resolution.kind === "ungated"
        ? resolution.reason
        : `section ${resolution.section}`,
  };
}

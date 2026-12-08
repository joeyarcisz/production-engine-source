/**
 * THE WRITTEN PAGES, AND WHAT EARNS ONE.
 *
 * One entry per DESTINATION IN A MENU, at every depth, in EVERY menu. That rule
 * is enforced by tests/platform/page-guidance.test.ts: a detail page, a `new`
 * form reached from its own list, a redirect shim, or a tab inside a record
 * does NOT get an entry, because a producer standing on one of those got there
 * from a page that already explained itself.
 *
 * Ten of these were added at once, and all ten were found by walking the menu
 * rather than by anyone noticing. Traffic was a whole nav row with no written
 * page. Pre-Pro, Deliverables, Reference and Client Requests were child rows in
 * the same state. Estimator Rates, Sessions and Import were worse than missing:
 * `resolveGuidanceTopic` matches by prefix, so they inherited the entry for
 * Estimates and for System and answered a producer's question confidently about
 * a different screen. Observability and Timeline are platform-owner rows, which
 * are still rows in a menu.
 *
 * "IN EVERY MENU" IS THE PART THAT WAS WRONG.
 *
 * The rule used to read "destination in THE menu" and the gate walked APP_NAV,
 * so it saw the sidebar and nothing else. Behind three of those sidebar rows
 * sits a second menu the pages draw themselves: Money's six tabs, Wrap's five
 * queues, Traffic's three siblings. Fourteen destinations, none of them
 * checked, and every one of them inheriting its parent's paragraph by URL
 * prefix. A producer standing on "Getting paid" opened the guidance and read a
 * confident description of Money.
 *
 * That was the same defect as Sessions and Estimator Rates, at four times the
 * size, and it survived the fix for those two because the wording of the rule
 * excluded it. Sub-nav tabs are now in lib/app-subnav.ts and the gate walks
 * that registry too, so the next tab added to any of the three fails the build
 * until it says what it holds.
 *
 * WHY THE SIBLING ENTRIES ALL NAME EACH OTHER.
 *
 * "Invoices", "Cash" and "Getting paid" are three nouns for three different
 * questions and a producer could not predict which held which. A sibling set is
 * only learnable if each member says what the others hold instead, so every one
 * of the fourteen names at least one sibling and draws the line. The test case
 * that drove the wording: "a client has not paid an invoice from three months
 * ago" has to land on Getting paid, and Invoices has to send you there.
 *
 * TWO ENTRIES HERE ARE NOT MENU DESTINATIONS AT ALL.
 *
 * `account` and `blog` are pages a member can be standing on with no row
 * anywhere pointing at them. `/app/account` is the worse of the two: it is
 * where `requireSystemPageAdmin()` sends a member who opens an owner-only
 * screen, so the app silently moves someone to a page that never explains why.
 * The gate does not require these; they are here because a page a person can
 * land on owes them a sentence.
 *
 * WHAT THE COVERAGE GATE ACTUALLY MEASURES NOW.
 *
 * The second gate asks the question the menu cannot: does a page that mounts
 * the disclosure resolve to anything. It reads every page.tsx under app/ (245
 * of them), counts a route as mounting when the page OR any layout above it
 * reaches `AdminPaperPage` or `<PageGuidance />` anywhere in its import graph,
 * and requires a topic for each one. 161 routes mount it and all 161 resolve.
 *
 * It was measuring less than that while reading green. It started at app/app
 * and never saw the other 47 pages; it rebuilt each file path from the URL,
 * which cannot be done for a route inside a `(group)` or `_folder` and dropped
 * those routes without a word; it followed three import hops and read page.tsx
 * only, so the six person-detail tabs that take their paper column from
 * app/app/people/[id]/layout.tsx were invisible. Adding an entry here is only
 * enforced over the routes that gate can see, which is why the size of that set
 * is now asserted before its contents are.
 */
import {
  decidePathAccess,
  type MembershipAuthority,
} from "./section-permissions";

export const GUIDANCE_TOPIC_IDS = [
  "getting_started",
  "contacts",
  "new_intake",
  "pipeline",
  "estimator",
  "estimator_intake",
  "estimates",
  "rate_catalog",
  "estimator_rates",
  "projects",
  "pre_pro",
  "deliverables",
  "traffic",
  "traffic_versions",
  "traffic_qc",
  "traffic_rights",
  "client_requests",
  "wrap",
  "wrap_issues",
  "wrap_actualization",
  "wrap_closeouts",
  "wrap_billing",
  "wrap_collections",
  "crew",
  "crew_invoices",
  "money",
  "money_invoices",
  "money_cash",
  "money_getting_paid",
  "money_bills",
  "money_crew_pay",
  "money_1099",
  "locations",
  "vendors",
  "sourcing",
  "network",
  "reference",
  "documents",
  "production_documents",
  "library",
  "gear",
  "calendar",
  "system",
  "users",
  "sessions",
  "import",
  "workspace",
  "integrations",
  "observability",
  "timeline",
  "account",
  "blog",
  "help",
  /*
   * THE PAGES THAT MOUNTED THE AFFORDANCE AND GOT NOTHING BACK.
   *
   * `PageGuidance` returns null when `resolveGuidanceTopic` finds no entry, and
   * AdminPaperPage mounts it on every paper page. So a route with no entry here
   * does not render a thinner explanation; it renders no "What this page is for"
   * line at all, while the page beside it has one. A producer reads that as the
   * product having opinions about some screens and not others.
   *
   * Nine of them were real, reachable, producer-facing pages. Call Sheets is the
   * worst of the nine: it is the Shoot stage of the seven-stage map the Getting
   * Started page teaches, and it is the single most-handled document in a
   * production. The earlier gate could not see any of this because it walked the
   * menu, and none of these nine is a menu destination; they are reached from
   * inside a project. "every paper page answers" below is the check that looks
   * at what renders instead of at what the menu lists.
   */
  "callsheets_all",
  "shot_lists",
  "cast",
  "casting_pipeline",
  "talent_callsheets",
  "tasks",
  "shoot_days",
  "opportunity_board",
  "plan_billing",
  "on_set",
] as const;

export type GuidanceTopicId = (typeof GUIDANCE_TOPIC_IDS)[number];

export interface GuidanceTopic {
  id: GuidanceTopicId;
  /**
   * Route prefixes this entry answers for. The LONGEST matching prefix wins, so
   * a child route can take an entry of its own from its parent.
   *
   * A destination in `APP_NAV` must appear here VERBATIM on the entry that
   * describes it, not merely resolve to some ancestor's entry.
   * tests/platform/page-guidance.test.ts enforces that, and the reason is
   * the three holes it found: Estimator Rates inherited the Estimates page,
   * Sessions and Import both inherited the System page, and a producer reading
   * any of the three got a confident answer about a different screen. A wrong
   * answer is worse than no answer, and prefix inheritance made the wrong answer
   * look deliberate.
   */
  match: string[];
  /**
   * The surface is gated by `requirePlatformOwner()` and answers 404 for a
   * workspace member. /app/help drops these before rendering so the guide
   * never offers a door the reader cannot open.
   */
  platformOwnerOnly?: true;
  title: string;
  purpose: string;
  /**
   * Where this surface sits relative to the seven stages a job travels
   * (brief, estimate, project, pre-pro, shoot, wrap, money) that
   * /app/getting-started teaches.
   *
   * REQUIRED, and required for a reason. A reader who had just learned the seven
   * stages walked the app and reported: "Sales Force, Traffic, Library,
   * Reference, Network are still nouns the map never mentions. A producer knows
   * the seven stages now and still cannot place five sidebar rows." Every one of
   * those surfaces had a written entry saying what it does. None of them said
   * where it belongs. Making the field required means the next entry cannot skip
   * the question.
   *
   * "Not a stage" is a legitimate and common answer. Say it, and say what the
   * surface is instead: a directory, a setup screen, a second line of business,
   * a view across stages. Half these rows are not steps in a job and pretending
   * otherwise is how the map stopped being trustworthy.
   */
  placement: string;
  primaryAction: { label: string; href: string };
  workflow: string[];
  warning: string;
  contextualTip: string;
  searchTerms: string[];
  relatedTopicIds: GuidanceTopicId[];
}

function topic(
  value: Omit<GuidanceTopic, "relatedTopicIds"> & {
    relatedTopicIds?: GuidanceTopicId[];
  },
): GuidanceTopic {
  return { ...value, relatedTopicIds: value.relatedTopicIds ?? [] };
}

export const GUIDANCE_TOPICS: GuidanceTopic[] = [
  topic({
    id: "getting_started",
    match: ["/app/getting-started"],
    title: "Getting Started",
    purpose:
      "Turn a live production brief into the first saved estimate, then finish only the setup that supports real work.",
    placement:
      "Before the seven stages, and above them. It is the map of the sequence, and it stays reachable after the first estimate is saved.",
    primaryAction: { label: "Generate an estimate", href: "/app/estimator" },
    workflow: [
      "Confirm the workspace context.",
      "Bring in a real brief.",
      "Generate and review the saved estimate.",
    ],
    warning:
      "A checked box or fictional example never counts as activation. Only a saved workspace estimate does.",
    contextualTip:
      "Start with the client job already in front of you. The first estimate is the activation milestone.",
    searchTerms: [
      "onboarding",
      "start",
      "setup",
      "activation",
      "first estimate",
    ],
    relatedTopicIds: ["new_intake", "estimator", "estimates"],
  }),
  topic({
    id: "on_set",
    match: ["/app/on-set"],
    title: "On Set",
    purpose:
      "Log a receipt from your phone the moment you pay it, and clear the vendor invoices that are waiting on you, without going back to the desk.",
    placement:
      "Under Projects, next to the project list. It is the shoot-day shortcut into the same receipts and vendor payments the Money tab keeps.",
    primaryAction: { label: "Snap a receipt", href: "/app/on-set" },
    workflow: [
      "Pick the project you are shooting.",
      "Snap the receipt, check what was read, and pick the budget line.",
      "Approve, schedule or mark paid the vendor invoices waiting on you.",
    ],
    warning:
      "Check the amount and budget line before saving. The reading is a draft, and a saved receipt lands in actual spend.",
    contextualTip:
      "Save each receipt as you pay it. Receipts logged the same day never pile up at wrap.",
    searchTerms: ["receipt", "on set", "phone", "petty cash", "vendor invoice", "approve payment"],
    relatedTopicIds: ["getting_started"],
  }),
  topic({
    id: "new_intake",
    match: ["/app/project-engine/new"],
    title: "New Job",
    purpose:
      "Save a client brief from files or pasted notes and start scope and estimate drafting in the background.",
    placement:
      "One of three Brief-stage doors. New Job saves the brief and drafts an estimate for the option you pick; AI Estimate compares three priced versions, and Price a Brief gives one banded price from a file.",
    primaryAction: { label: "Start a job", href: "/app/project-engine/new" },
    workflow: [
      "Add any known client, dates, budget and constraints in the optional details before starting.",
      "Choose or drop files, or submit pasted notes, to save the intake and start drafting.",
      "Review the saved intake and background status, then check the selected scenario's estimate. If a later step fails, use Open the intake to return to the saved work.",
    ],
    warning:
      "Unknown usage, travel, locations, review rounds, or delivery specs can make a precise-looking estimate wrong.",
    contextualTip:
      "This draft uses the brief, scope and reference rate tables, not the separate Estimator Rates card. Check the proposed rates before client use; a started run is not a finished estimate.",
    searchTerms: ["intake", "new intake", "brief", "rfp", "scope", "new job", "upload"],
    relatedTopicIds: ["pipeline", "estimator", "estimates"],
  }),
  /*
   * ONE HREF, ONE ENTRY, AND THE ONE PLACE THAT BROKE THE RULE.
   *
   * There used to be a second entry here, `project_engine`, whose `match` was
   * also ["/app/project-engine"]. `resolveGuidanceTopic` prefers the LONGEST
   * prefix and keeps the first on a tie, so Pipeline won and Project Engine
   * never rendered anywhere. #216's exactness test could not see it: that test
   * catches a destination INHERITING an ancestor's entry by prefix, and these
   * two collided on the same href outright, which is a different shape and one
   * nothing checked. "no two entries claim the same route" in
   * tests/platform/page-guidance.test.ts now does.
   *
   * Pipeline is the owner, and the product says so three times over: the page's
   * own heading reads "Production Pipeline", #218 titled the tab "Pipeline",
   * and the sidebar child a producer clicks is labelled Pipeline. The other
   * entry described the sidebar GROUP, and that group header renders as a
   * disclosure button rather than a link (components/app/AppNav.tsx), so it is
   * a container nobody can ever be standing on. A written page for it was
   * describing a screen that does not exist.
   *
   * Its cluster framing was worth keeping, so it moved into the placement
   * below, where a producer meets it on the screen it is about instead of on a
   * page they can never reach.
   */
  topic({
    id: "pipeline",
    match: ["/app/project-engine"],
    title: "Pipeline",
    purpose:
      "Keep each opportunity attached to the next decision, responsible person, and current production facts.",
    placement:
      "Beside the Brief stage, holding the jobs that have a brief and an owner but no accepted estimate yet. It is the list inside Bids, the sidebar group that carries a job from facts to a defensible number and also holds New Job, AI Estimate, Price a Brief, Estimates and both rate lists.",
    primaryAction: { label: "Open pipeline", href: "/app/project-engine" },
    workflow: [
      "Qualify the opportunity.",
      "Record the next action and owner.",
      "Move real scope into intake and estimating.",
    ],
    warning:
      "A stage without a next action is reporting, not pipeline control. Do not advance one just to make the pipeline look further along than the work is.",
    contextualTip:
      "Use Pipeline to answer what moves next, who owns it, and what evidence changes the odds.",
    searchTerms: [
      "pipeline",
      "opportunity",
      "lead",
      "stage",
      "follow up",
      "project engine",
      "promote",
      "deal",
    ],
    relatedTopicIds: ["new_intake", "contacts", "estimates"],
  }),
  topic({
    id: "estimator",
    match: ["/app/estimator"],
    title: "AI Estimator",
    purpose:
      "Compare Minimum, Recommended, and Premium versions of the job using the separate Estimator Rates card or an explicitly selected market baseline.",
    placement:
      "One of the three doors into the Brief stage, and the Estimate stage itself: one typed description in, three separately priced scopes out. It reads text only; Price a Brief is the door that takes a file.",
    primaryAction: { label: "Open estimator", href: "/app/estimator" },
    workflow: [
      "Describe or paste the real brief.",
      "Confirm the Estimator Rates card or market baseline, and answer any material clarification.",
      "Review all three paths and the saved estimate.",
    ],
    warning:
      "Generated totals are a producer decision aid. Verify scope, rates, assumptions, exclusions, and terms before client use.",
    contextualTip:
      "Minimum, Recommended and Premium are three different scopes of work, each with its own line items and shoot days. They are not one number with a margin around it, which is what Price a Brief's Low/Base/High is.",
    searchTerms: [
      "ai estimator",
      "generate",
      "minimum",
      "right",
      "recommended",
      "premium",
      "price",
    ],
    relatedTopicIds: [
      "new_intake",
      "estimator_intake",
      "estimates",
      "estimator_rates",
    ],
  }),
  /*
   * THE PAGE THAT WAS READING ITS SIBLING'S DESCRIPTION.
   *
   * `resolveGuidanceTopic` matches by longest prefix, so /app/estimator/intake
   * resolved to the `estimator` entry above and told a producer standing on the
   * upload box that they were about to get "Minimum, Right, and Premium
   * production paths". They were not. This route posts to /api/app/intake,
   * which generates ONE scenario (lib/intake/pipeline.ts) and then bands it at
   * 85% and 125% (lib/intake/scope-read.ts).
   *
   * That is the Sessions and Estimator Rates defect a third time, with money on
   * it: the inherited paragraph named a different output shape than the page
   * produces, so the two vocabularies in this product looked like one.
   */
  topic({
    id: "estimator_intake",
    match: ["/app/estimator/intake"],
    title: "Price a Brief",
    purpose:
      "Turn a messy brief or an attached file into one priced scope with a Low/Base/High band, a scored confidence, and the open questions behind it.",
    placement:
      "The third door into the Brief stage, beside the Estimator. It is the only one that reads a file, PDF, deck, sheet or image, and prices what it finds.",
    primaryAction: { label: "Open Price a Brief", href: "/app/estimator/intake" },
    workflow: [
      "Paste the brief, or upload the client's file.",
      "Read the Base number, then the confidence and its signals.",
      "Answer the open questions and regenerate, or send it on to the estimator for three full paths.",
    ],
    warning:
      "Low and High are not cheaper and dearer versions of the job. They are the same scope at 85% and 125% of Base, so the spread is a margin for uncertainty, not a menu to quote from. Only the Estimator prices genuinely different scopes.",
    contextualTip:
      "Confidence here is computed from real signals, extraction quality, brief completeness, a named budget, unresolved questions, and whether your own rates were readable. A low grade is telling you the band is wide, not that the page failed.",
    searchTerms: [
      "intake",
      "upload",
      "scope read",
      "price a brief",
      "low base high",
      "pdf",
      "deck",
      "confidence",
      "band",
    ],
    relatedTopicIds: ["estimator", "new_intake", "estimates"],
  }),
  topic({
    id: "rate_catalog",
    match: ["/app/estimates/catalog"],
    title: "Rate Catalog",
    purpose:
      "Keep the roles, units, and rates used by estimating aligned with how the company actually bids work.",
    placement:
      "Setup for the Estimate stage rather than a step inside a job. It is the price list a producer places line items from by hand.",
    primaryAction: {
      label: "Review rate catalog",
      href: "/app/estimates/catalog",
    },
    workflow: [
      "Check the role and billing unit.",
      "Confirm the current rate and source.",
      "Test the change in a disposable estimate before relying on it.",
    ],
    warning:
      "A plausible rate with the wrong unit can multiply an estimate silently. Verify day, hour, each, and percentage bases.",
    contextualTip:
      "Rate Catalog changes feed future estimates. They do not rewrite historical client records.",
    searchTerms: ["rate", "catalog", "price", "unit", "crew rate", "markup"],
    relatedTopicIds: ["estimator", "estimator_rates", "estimates"],
  }),
  /*
   * Two price lists, one URL prefix. `/app/estimates/rate-card` sat under the
   * Estimates entry by prefix and therefore "had guidance": a producer opening
   * Estimator Rates read a confident paragraph about the saved-estimate list.
   * The nav has said these are different lists since the row was added; the
   * guide had not caught up.
   */
  topic({
    id: "estimator_rates",
    match: ["/app/estimates/rate-card"],
    title: "Estimator Rates",
    purpose:
      "Set the rates and rules the AI estimator reads before it prices a brief, and check the exact text it is handed.",
    placement:
      "Setup for the Estimate stage, on the AI side. Rate Catalog is the other price list, the one a producer places line items from by hand. Nothing is copied between them.",
    primaryAction: {
      label: "Open Estimator Rates",
      href: "/app/estimates/rate-card",
    },
    workflow: [
      "Add the roles and rates you actually bid at.",
      "Write rules for the terms a number cannot express.",
      "Read the prompt block at the bottom to confirm the estimator receives what you meant.",
    ],
    warning:
      "A rate saved at zero and a rule with no wording both reach the estimator as nothing. The row still lists here, so a card can look full and price nothing.",
    contextualTip:
      "This page prints what the estimator is handed, word for word. Trust that block over the row count.",
    searchTerms: [
      "estimator rates",
      "rate card",
      "ai rates",
      "prompt",
      "rules",
      "market baseline",
    ],
    relatedTopicIds: ["estimator", "rate_catalog", "estimates"],
  }),
  topic({
    id: "estimates",
    match: ["/app/estimates"],
    title: "Estimates",
    purpose:
      "Review, revise, and advance saved production estimates without losing the brief or scenario history behind them.",
    placement:
      "The Estimate stage. Every path the estimator generated is saved here, and this list is what the Project stage promotes from.",
    primaryAction: { label: "Open estimates", href: "/app/estimates" },
    workflow: [
      "Open the saved estimate.",
      "Verify scenarios, line items, assumptions, and exclusions.",
      "Use the approval or project handoff only when the record is ready.",
    ],
    warning:
      "Do not send or promote a generated estimate until a producer has verified the money and client-facing scope.",
    contextualTip:
      "The authenticated estimator saves all three paths here automatically. This list is the canonical workspace record.",
    searchTerms: [
      "estimate",
      "bid",
      "scenario",
      "approval",
      "send",
      "revision",
    ],
    relatedTopicIds: ["estimator", "rate_catalog", "projects"],
  }),
  topic({
    id: "contacts",
    match: ["/app/people", "/app/contacts", "/app/clients"],
    title: "Contacts",
    purpose:
      "Keep clients, crew, talent, vendors, and relationships attached to the work and follow-up they affect.",
    placement:
      "Not a stage. It is the book every stage reads, so the person who owns a decision stays attached to the estimate, the project, and the invoice.",
    primaryAction: { label: "Open Contacts", href: "/app/people" },
    workflow: [
      "Find the person before creating a duplicate.",
      "Classify the relationship and current facts.",
      "Attach the next action, project, or estimate.",
    ],
    warning:
      "A contact record is useful only when it preserves current facts and ownership, not when it becomes an address-book duplicate.",
    contextualTip:
      "Search first, then add. The person record should explain the relationship and what happens next.",
    searchTerms: [
      "contacts",
      "people",
      "client",
      "crew",
      "talent",
      "relationship",
    ],
    relatedTopicIds: ["pipeline", "projects", "vendors"],
  }),
  topic({
    id: "projects",
    match: ["/app/production/projects", "/app/projects"],
    title: "Projects",
    purpose:
      "Run awarded work from kickoff through production, delivery, money, and wrap from one project record.",
    placement:
      "The Project stage, and the record the Pre-Pro, Shoot, and Wrap stages all write back into.",
    primaryAction: { label: "Open Projects", href: "/app/production/projects" },
    workflow: [
      "Open the active project.",
      "Work from the current phase and blocker.",
      "Keep schedule, people, documents, money, and decisions attached.",
    ],
    warning:
      "Do not create parallel truth in chat threads or loose files when the project record already owns the decision.",
    contextualTip:
      "Start with the current phase and blocker. The project should show what is ready, what is exposed, and who acts next.",
    searchTerms: [
      "projects",
      "production",
      "job",
      "phase",
      "schedule",
      "crew",
      "wrap",
    ],
    relatedTopicIds: ["estimates", "pre_pro", "calendar", "money", "documents"],
  }),
  /*
   * The four rows under Projects. All four are child entries in the sidebar and
   * all four shipped with no written page, which is exactly the shape of hole
   * the old top-level-only check could not see.
   */
  topic({
    id: "pre_pro",
    match: ["/app/pre-pro"],
    title: "Pre-Pro",
    purpose:
      "See what an awarded job still has to lock before the first shoot day: bookings, holds, permits, insurance, and travel.",
    placement:
      "The Pre-Pro stage, between Project and Shoot. This is the view across every job at once; an individual hold or booking is made from the project that owns it.",
    primaryAction: { label: "Open Pre-Pro", href: "/app/pre-pro" },
    workflow: [
      "Read the five counts for what is still outstanding.",
      "Open the queue with the nearest deadline.",
      "Resolve the item on the project that owns it.",
    ],
    warning:
      "This hub and all five of its queues are read only. Nothing here books, holds, or files anything. The write path is on the project.",
    contextualTip:
      "A count reading Unavailable is a failed read, not a zero. The two mean very different things and only one of them is good news.",
    searchTerms: [
      "pre pro",
      "prep",
      "bookings",
      "holds",
      "permits",
      "coi",
      "insurance",
      "travel",
    ],
    relatedTopicIds: ["projects", "crew", "locations", "vendors"],
  }),
  topic({
    id: "deliverables",
    match: ["/app/production/deliverables"],
    title: "Deliverables",
    purpose:
      "See every cut, master, and creator post still owed to a client, across every project at once.",
    placement:
      "After the Shoot stage and alongside Wrap. It answers what a workspace owes across all its jobs, where a project answers what is happening on one.",
    primaryAction: {
      label: "Open Deliverables",
      href: "/app/production/deliverables",
    },
    workflow: [
      "Filter to one project, or read every job at once.",
      "Work the overdue rows first.",
      "Open the project's Media tab to change a status or a date.",
    ],
    warning:
      "Two different kinds of deliverable share this page: project cuts and creator posts. They carry separate status vocabularies, so one table being empty tells you nothing about the other.",
    contextualTip:
      "This page is read only by design. Every row links back to the project tab that owns the edit.",
    searchTerms: [
      "deliverables",
      "cuts",
      "masters",
      "due",
      "creator",
      "influencer",
      "posts",
      "owed",
    ],
    relatedTopicIds: ["projects", "traffic", "wrap"],
  }),
  topic({
    id: "traffic",
    match: ["/app/traffic"],
    title: "Post",
    purpose:
      "Move a finished cut out the door: versions, QC passes, delivery confirmations, and the rights windows that expire.",
    placement:
      "After the Shoot stage, between delivery and Wrap. Deliverables says what is owed; Post is what happens to each version of it on the way out.",
    primaryAction: { label: "Open Post", href: "/app/traffic" },
    workflow: [
      "Clear the open QC passes.",
      "Check which rights windows expire inside 30 days.",
      "Send the approved version and keep the delivery confirmation.",
    ],
    warning:
      "A deliverable marked delivered on its project is not a delivery confirmation. Only a confirmation here records that a specific version actually went out, to whom, and when.",
    contextualTip:
      "The deliveries tile counts the last seven days; the table under it is the last ten delivery confirmations ever. A zero above ten rows is the normal state, not a bug.",
    searchTerms: [
      "traffic",
      "post",
      "versions",
      "qc",
      "delivery",
      "rights",
      "expiration",
      "receipt",
    ],
    relatedTopicIds: [
      "traffic_versions",
      "traffic_qc",
      "traffic_rights",
      "deliverables",
    ],
  }),
  /*
   * POST'S THREE SIBLINGS. One chain, three links: a version is the thing,
   * QC is the check run on it, Rights is the window it may run in. Said in that
   * order in all three entries, because the order is what makes them memorable.
   */
  topic({
    id: "traffic_versions",
    match: ["/app/traffic/versions"],
    title: "Versions",
    purpose:
      "Every cut and version on active jobs, with the status each one reached, most recently changed first.",
    placement:
      "Inside Post, after the Shoot stage. Versions is the thing itself, QC is the check run on it, and Rights is the window it may run in. This is the only one of the three that is a list of objects rather than a list of work.",
    primaryAction: { label: "Open Versions", href: "/app/traffic/versions" },
    workflow: [
      "Scan the versions that changed most recently.",
      "Read the status on the one you are about to ship.",
      "Open the version to reach its QC passes and delivery confirmations.",
    ],
    warning:
      "A row here is a record of a cut, not the file itself, and its status describes how far it got rather than what was sent. Only a delivery confirmation on the Post hub records that something actually went out.",
    contextualTip:
      "Deliverables answers what the client is owed. This answers which versions exist to satisfy it.",
    searchTerms: [
      "versions",
      "variants",
      "cut",
      "master",
      "edit",
      "variant status",
      "post",
    ],
    relatedTopicIds: ["traffic", "traffic_qc", "deliverables"],
  }),
  topic({
    id: "traffic_qc",
    match: ["/app/traffic/qc"],
    title: "QC",
    purpose:
      "Quality-control passes that are still open or have already failed, gathered from every active job.",
    placement:
      "Inside Post, after the Shoot stage. It is the check that stands between a version and a delivery: Versions holds the cuts, this holds the passes run on them, Rights holds where they may run.",
    primaryAction: { label: "Open QC", href: "/app/traffic/qc" },
    workflow: [
      "Take the failed passes before the pending ones.",
      "Open the version the pass belongs to.",
      "Run the check again once the fix is in.",
    ],
    warning:
      "This page lists open and failed passes only. A version nobody ever ran a check on does not appear at all, so an empty page means there is no outstanding QC work, not that everything was checked.",
    contextualTip:
      "Filtered to what still needs doing. A passed check lives on the version, not here.",
    searchTerms: [
      "qc",
      "quality control",
      "pass",
      "fail",
      "pending",
      "check",
      "review",
      "reject",
    ],
    relatedTopicIds: ["traffic", "traffic_versions", "deliverables"],
  }),
  topic({
    id: "traffic_rights",
    match: ["/app/traffic/rights"],
    title: "Rights",
    purpose:
      "The usage windows attached to delivered work: where each piece may run, until when, and which windows close soonest.",
    placement:
      "Inside Post, after the Shoot stage, and the only part of it that keeps mattering after a job is closed. Versions and QC finish when the work ships; a rights window can expire two years later.",
    primaryAction: { label: "Open Rights", href: "/app/traffic/rights" },
    workflow: [
      "Read the expirations falling inside the next 90 days.",
      "Check the full list of active windows underneath it.",
      "Renew or retire the window on the project that owns it.",
    ],
    warning:
      "An expired window does not take anything down. This page reports the date and nothing else, so a client can still be running work whose rights ended.",
    contextualTip:
      "Two lists here, 90 days at the top and every active window below. The Post hub counts 30 days, so the hub tile and this page are meant to disagree.",
    searchTerms: [
      "rights",
      "usage",
      "window",
      "expiration",
      "expiry",
      "license",
      "term",
      "renewal",
      "clearance",
    ],
    relatedTopicIds: ["traffic", "documents", "projects"],
  }),
  topic({
    id: "client_requests",
    match: ["/app/portal/requests"],
    title: "Client Requests",
    purpose:
      "Work the open portal tasks assigned to production, across every client project, in priority order.",
    placement:
      "Runs alongside the Project, Pre-Pro, and Shoot stages rather than being one of them. It is the client portal's inbox on the production side.",
    primaryAction: {
      label: "Open Client Requests",
      href: "/app/portal/requests",
    },
    workflow: [
      "Take the urgent rows first.",
      "Open the project's portal tab for the full request.",
      "Mark it done once the work is actually finished.",
    ],
    warning:
      "The list is filtered to tasks assigned to production, not to tasks a client raised. A task you assigned to yourself appears here; one you assigned to the client never does.",
    contextualTip:
      "Marking done notifies the client only when the client raised the request. Closing your own task is silent.",
    searchTerms: [
      "client requests",
      "portal",
      "tasks",
      "urgent",
      "client",
      "requests",
      "inbox",
    ],
    relatedTopicIds: ["projects", "documents", "contacts"],
  }),
  /*
   * Wrap and Crew earned nav rows (see rule 2 in lib/app-nav.ts), and the
   * Getting Started footer promises that "every screen in the product has a
   * written page in the guide". That sentence was false for both clusters.
   */
  topic({
    id: "wrap",
    match: ["/app/wrap"],
    title: "Wrap",
    purpose:
      "Close a finished job: actual costs against the budget you were awarded on, vendor and payroll closeouts, open issues, and chasing what is still owed.",
    placement:
      "The Wrap stage, between the last shoot day and the final bill. Wrap is one job being finished. Money is the company's books, and it holds the invoices, the bills, the crew payments and the bank balance.",
    primaryAction: { label: "Open Wrap", href: "/app/wrap" },
    workflow: [
      "Clear open issues on the job.",
      "Actualize costs against the accepted estimate.",
      "Close vendors and payroll, then bill and collect.",
    ],
    warning:
      "Wrap reads the budget the accepted estimate seeded. A project created by hand carries no budget, so its variance is not a comparison.",
    contextualTip:
      "All five queues are cross-project views and all five are read only. Wrap decides a job is done and what it cost; nothing here moves a dollar, and the write is on the project that owns the row.",
    searchTerms: [
      "wrap",
      "closeout",
      "actualization",
      "variance",
      "collections",
      "billing",
      "issues",
    ],
    relatedTopicIds: [
      "wrap_issues",
      "wrap_actualization",
      "wrap_closeouts",
      "wrap_billing",
      "wrap_collections",
    ],
  }),
  /*
   * WRAP'S FIVE QUEUES, AND THE BOUNDARY WITH MONEY.
   *
   * A reader who had both entries in front of them still could not predict
   * which one held a given invoice, and the reason is that "Wrap does
   * actualization and collections, Money does invoicing and bills" describes
   * the nouns without describing the split. The split that actually holds, and
   * that every one of these five entries states: WRAP IS ONE JOB BEING
   * FINISHED, MONEY IS THE COMPANY'S BOOKS. Wrap's five pages are cross-project
   * read-only queues, every row links back to the project that owns the edit,
   * and not one of them raises an invoice or pays anybody.
   *
   * Wrap Collections and Money Getting paid are the pair that actually
   * overlaps, and they are not two views of one thing: Collections reads
   * CollectionNote rows a producer wrote by hand, Getting paid computes
   * straight off the ClientInvoice records. They can disagree, and which one
   * goes stale is the useful thing to know.
   */
  topic({
    id: "wrap_issues",
    match: ["/app/wrap/issues"],
    title: "Wrap Issues",
    purpose:
      "Problems still open on jobs you are closing: damage, disputes, missing paperwork, anything that has to be settled before the job can be called done.",
    placement:
      "The first of Wrap's five queues, and the one that comes before the other four. An open issue usually changes a number Actualization has already computed and Billing is about to act on.",
    primaryAction: { label: "Open Wrap Issues", href: "/app/wrap/issues" },
    workflow: [
      "Filter to the status you are working through.",
      "Read severity before age.",
      "Open the project to resolve the issue.",
    ],
    warning:
      "This list is read only. An issue is resolved on the project that owns it, never here, so nothing you do on this page changes a row.",
    contextualTip:
      "Work Issues first. Actualization, Closeouts and Billing all read numbers an unresolved issue can still move.",
    searchTerms: [
      "wrap issues",
      "open issues",
      "damage",
      "dispute",
      "severity",
      "resolve",
      "set issues",
    ],
    relatedTopicIds: ["wrap", "wrap_actualization", "projects"],
  }),
  topic({
    id: "wrap_actualization",
    match: ["/app/wrap/actualization"],
    title: "Actualization",
    purpose:
      "What each job actually cost set against what it was estimated at, as a variance you can read per project.",
    placement:
      "Wrap's second queue, and the one that answers whether a job made money. Money answers whether the company has money, which is a different question with different rows behind it.",
    primaryAction: {
      label: "Open Actualization",
      href: "/app/wrap/actualization",
    },
    workflow: [
      "Read the most recently computed summaries at the top.",
      "Open a project whose variance sits outside the band.",
      "Recompute once Issues and Closeouts have changed the actuals.",
    ],
    warning:
      "Every row is a snapshot from the moment it was computed, and the list is ordered by when that happened rather than by how current it is. A job that changed this morning still shows last week's variance.",
    contextualTip:
      "Variance is banded, not absolute: under 5 percent reads green, under 10 percent yellow, anything above that red.",
    searchTerms: [
      "actualization",
      "variance",
      "estimate vs actual",
      "cost report",
      "margin",
      "budget",
      "overage",
    ],
    relatedTopicIds: ["wrap", "estimates", "money"],
  }),
  topic({
    id: "wrap_closeouts",
    match: ["/app/wrap/closeouts"],
    title: "Closeouts",
    purpose:
      "Vendor and payroll closeouts across the jobs you are wrapping: final invoice received, expected against actual, and whether the account is shut.",
    placement:
      "Wrap's third queue, after Issues and Actualization. Closing an account here says the job is finished with that vendor or that payroll; the payment itself happens in Money, under Bills for vendors and Crew pay for people.",
    primaryAction: { label: "Open Closeouts", href: "/app/wrap/closeouts" },
    workflow: [
      "Read vendor closeouts and payroll closeouts as two separate tables.",
      "Compare the final invoice against what was expected.",
      "Open the project to close the account.",
    ],
    warning:
      "A closeout state is not a payment, and this list is read only. A vendor marked closed here can still be owed money, and that money shows up in Money under Bills.",
    contextualTip:
      "Two tables and two kinds of payee. Vendors close on a final invoice; payroll closes on a job being ready to pay out.",
    searchTerms: [
      "closeouts",
      "vendor closeout",
      "payroll closeout",
      "final invoice",
      "close job",
      "expected vs actual",
    ],
    relatedTopicIds: ["wrap", "money_bills", "money_crew_pay"],
  }),
  topic({
    id: "wrap_billing",
    match: ["/app/wrap/billing"],
    title: "Ready to Bill",
    purpose:
      "Whether each job has cleared the checks that must pass before you can bill the client, with blocking failures kept separate from warnings.",
    placement:
      "Wrap's fourth queue, and the gate standing in front of Money. This page decides a job is ready to invoice. The invoice itself is raised in Money, under Invoices, and the Chase Log is where chasing it afterwards gets logged.",
    primaryAction: {
      label: "Open Ready to Bill",
      href: "/app/wrap/billing",
    },
    workflow: [
      "Read the latest snapshot for each project.",
      "Separate the blocking failures from the warnings.",
      "Re-check the project once you have fixed what failed.",
    ],
    warning:
      "A snapshot is only as fresh as its last run, and a project nobody has ever checked does not appear on this page at all. An absent project is not a passing one.",
    contextualTip:
      "Readiness is a check, not a bill. Re-check is the only control here that changes anything, and it changes a result rather than an invoice.",
    searchTerms: [
      "billing readiness",
      "ready to bill",
      "checks",
      "blocking",
      "recheck",
      "snapshot",
      "gate",
    ],
    relatedTopicIds: ["wrap", "money_invoices", "projects"],
  }),
  topic({
    id: "wrap_collections",
    match: ["/app/wrap/collections"],
    title: "Chase Log",
    purpose:
      "The chase log kept by hand on jobs you are closing: what each client still owes, which aging bucket it has reached, and the note somebody left last time.",
    placement:
      "Wrap's last queue, and the page most easily confused with Money. The Billing tab checks a job is ready to bill before the invoice goes out; this is the log of chasing it afterwards. It holds the per-job note somebody wrote, where Money, under Getting paid, is the same receivable computed straight off the invoices across the whole company.",
    primaryAction: { label: "Open Chase Log", href: "/app/wrap/collections" },
    workflow: [
      "Read total outstanding and how it spreads across the buckets.",
      "Filter to the bucket you are chasing today.",
      "Open the project to update the note after you make contact.",
    ],
    warning:
      "These rows are hand-written notes with a stage somebody set. Money Getting paid reads the invoices themselves, so when the two disagree this is the page that has gone stale.",
    contextualTip:
      "Use this to record a chase you have made. Use Money Getting paid to work out who to chase next.",
    searchTerms: [
      "collections",
      "ar aging",
      "outstanding",
      "chase",
      "written off",
      "aging",
      "receivable",
      "past due",
    ],
    relatedTopicIds: ["wrap", "money_getting_paid", "money_invoices"],
  }),
  topic({
    id: "crew",
    match: ["/app/crew"],
    title: "Crew",
    purpose:
      "The roster of people you book on shoot days: roles, rates, contact details, and the record a call sheet reads from.",
    placement:
      "Feeds the Pre-Pro and Shoot stages. It is the roster of the people you pay, kept as a separate book from Contacts.",
    primaryAction: { label: "Open the crew roster", href: "/app/crew" },
    workflow: [
      "Add the people you actually book.",
      "Set the role and rate you hire each one at.",
      "Book them onto a shoot day from the project's schedule.",
    ],
    warning:
      "Crew is not the same book as Contacts. Contacts holds the client side; crew holds the people you pay.",
    contextualTip:
      "A crew member added once is reusable on every later call sheet, so the roster is worth filling before the first shoot rather than during it.",
    searchTerms: [
      "crew",
      "roster",
      "gaffer",
      "grip",
      "book",
      "rate",
      "call sheet",
    ],
    relatedTopicIds: ["projects", "contacts", "crew_invoices"],
  }),
  topic({
    id: "crew_invoices",
    match: ["/app/crew-invoices"],
    title: "Crew Invoices",
    purpose:
      "Invoices your crew have submitted, and the queue where you approve them for payment.",
    placement:
      "Between the Shoot and Money stages. The invoices arrive on their own after the days are worked, and clearing the queue is part of Wrap.",
    primaryAction: { label: "Open crew invoices", href: "/app/crew-invoices" },
    workflow: [
      "Read what was submitted against the day worked.",
      "Approve or send it back with a reason.",
      "Pay it through the project's money record.",
    ],
    warning:
      "Approving here commits money against the project budget. Check the day and the rate before approving, not after.",
    contextualTip:
      "These arrive from the people, not from you, so the queue fills up on its own after a shoot. Clear it during wrap.",
    searchTerms: ["crew invoice", "payment", "approve", "payroll", "submitted"],
    relatedTopicIds: ["crew", "money", "wrap"],
  }),
  topic({
    id: "money",
    match: ["/app/financials"],
    title: "Money",
    purpose:
      "The company's books: invoices you have raised, cash in the bank, money owed to you, bills owed to vendors, and crew waiting to be paid.",
    placement:
      "The Money stage, and six tabs that split by question. Invoices is the list of documents. Cash is the bank balance. Getting paid is who owes you. Bills is vendors you owe. Crew pay is people you owe. Wrap is the other side of the same job, where a job is declared finished and ready to bill.",
    primaryAction: { label: "Open Money", href: "/app/financials" },
    workflow: [
      "Pick the tab by the question you are asking, not by the project.",
      "Separate expected, committed, invoiced, and paid money.",
      "Act on the largest current exposure.",
    ],
    warning:
      "An estimate is not cash. Keep what you committed, what you invoiced, and what you were paid separate.",
    contextualTip:
      "Use lifecycle state before totals. The same dollar means something different when expected, committed, invoiced, or paid.",
    searchTerms: [
      "money",
      "cash",
      "budget",
      "invoice",
      "bills",
      "profit",
      "variance",
      "financials",
    ],
    relatedTopicIds: [
      "money_invoices",
      "money_cash",
      "money_getting_paid",
      "money_bills",
      "money_crew_pay",
    ],
  }),
  /*
   * MONEY'S FIVE OTHER TABS.
   *
   * The sharpest version of the problem this change exists to fix. "Getting
   * paid" versus "Cash" versus "Invoices" is three plain-English nouns over
   * three routes named revenue, cashflow and invoices, and a producer had no
   * way to predict which held which. Each entry below therefore names at least
   * one sibling and says what that sibling holds instead.
   *
   * The question these were written against: "a client has not paid an invoice
   * from three months ago." It is Getting paid, because that is the queue that
   * ages invoices into buckets and carries the over-90-days signal. Invoices is
   * where you then open the document. Both entries say so.
   */
  topic({
    id: "money_invoices",
    match: ["/app/financials/invoices"],
    title: "Invoices",
    purpose:
      "Every client invoice you have raised, in one list, with what is outstanding, what is overdue, and what has already been collected.",
    placement:
      "Money's ledger tab: the list of the documents themselves. Getting paid is the queue that tells you which invoice has gone quiet and for how long, and it sends you back here to open the one it named.",
    primaryAction: { label: "Open Invoices", href: "/app/financials/invoices" },
    workflow: [
      "Read outstanding, overdue and collected across the workspace.",
      "Find the invoice by number, project or client.",
      "Create a new invoice, or open an existing row to work it.",
    ],
    warning:
      "The totals above the table count your real projects only, while the table underneath also carries the seeded walkthrough invoice, tagged as an example. A row can appear in the list without being counted in the number above it.",
    contextualTip:
      "Ask where the invoice is here. Ask which invoice is late on Getting paid.",
    searchTerms: [
      "invoices",
      "client invoice",
      "outstanding",
      "overdue",
      "collected",
      "raise invoice",
      "send invoice",
      "bill client",
    ],
    relatedTopicIds: ["money", "money_getting_paid", "wrap_billing"],
  }),
  topic({
    id: "money_cash",
    match: ["/app/financials/cashflow"],
    title: "Cash",
    purpose:
      "Read the latest recorded cash balance, its source and its age, from a QuickBooks snapshot or a balance entered by hand.",
    placement:
      "Money's recorded cash position. Invoices, Getting paid, Bills and Crew pay track amounts owed in one direction or the other; Cash shows a balance as of its recorded or synced time.",
    primaryAction: { label: "Open Cash", href: "/app/financials/cashflow" },
    workflow: [
      "Read the balance and the source it came from.",
      "Check how old the figure is.",
      "Connect QuickBooks, or record a bank balance, if there is no source at all.",
    ],
    warning:
      "A recorded balance may differ from the bank now. QuickBooks snapshots take precedence and show sync freshness; without one, a manual balance more than seven days old is flagged. Refresh or update the source before relying on it.",
    contextualTip:
      "One number and its source. What is coming in is Getting paid; what is going out is Bills and Crew pay.",
    searchTerms: [
      "cash",
      "bank balance",
      "cash on hand",
      "treasury",
      "cashflow",
      "quickbooks",
      "balance",
    ],
    relatedTopicIds: ["money", "money_getting_paid", "integrations"],
  }),
  topic({
    id: "money_getting_paid",
    match: ["/app/financials/revenue"],
    title: "Getting paid",
    purpose:
      "The chase queue for money owed to you: work sold but not yet invoiced, invoices sent but not yet paid, and how long each one has been sitting.",
    placement:
      "Money's incoming tab, and the answer to who has not paid you. Invoices is the list of documents; this is the queue that says which of them is late and by how many days, in buckets that run out past 90. Wrap Collections is the hand-written chase log on a single job.",
    primaryAction: {
      label: "Open Getting paid",
      href: "/app/financials/revenue",
    },
    workflow: [
      "Read the attention queue for anything past 90 days, or sold and still unbilled.",
      "Follow a row back to the invoice or the project behind it.",
      "Send what is ready to bill, and chase what is already late.",
    ],
    warning:
      "The ages here are computed from the invoices themselves, not from anybody's notes. Wrap's Chase Log is the hand-kept version of the same receivable, so the two can disagree, and the notes are the side that goes stale.",
    contextualTip:
      "This is the tab for an invoice nobody has paid. The over-90-days signal at the top is the three-months-ago question.",
    searchTerms: [
      "getting paid",
      "receivables",
      "ar",
      "aging",
      "chase",
      "unpaid",
      "overdue",
      "past due",
      "90 days",
      "three months",
      "not paid",
      "revenue",
      "backlog",
      "who owes me",
    ],
    relatedTopicIds: ["money_invoices", "wrap_collections", "money"],
  }),
  topic({
    id: "money_bills",
    match: ["/app/financials/procurement"],
    title: "Bills",
    purpose:
      "Money going out to vendors: what is owed, what falls due next, and which bills have run past the purchase order that approved them.",
    placement:
      "Money's outgoing tab for companies. Bills is vendors and purchase orders; Crew pay is the people you booked on shoot days. Two different sets of payees, not two views of one.",
    primaryAction: { label: "Open Bills", href: "/app/financials/procurement" },
    workflow: [
      "Read the attention queue for bills over their approved amount or past 90 days.",
      "Work the bills falling due inside 14 days.",
      "Open the vendor or the purchase order behind the row.",
    ],
    warning:
      "A bill that has run past its approved purchase order is reported here, not blocked. The approval happened upstream on the commitment, so this page tells you about the overrun after it has already happened.",
    contextualTip:
      "Vendors and purchase orders here. If the payee is a person you booked on a shoot day, that is Crew pay.",
    searchTerms: [
      "bills",
      "vendor invoice",
      "accounts payable",
      "ap",
      "purchase order",
      "po",
      "procurement",
      "owed to vendors",
      "due",
    ],
    relatedTopicIds: ["money", "money_crew_pay", "vendors"],
  }),
  topic({
    id: "money_crew_pay",
    match: ["/app/financials/payroll"],
    title: "Crew pay",
    purpose:
      "Money going out to the people you booked: the invoices crew have submitted, and the payroll closeouts waiting to be paid out.",
    placement:
      "Money's outgoing tab for people, and the end of the line that starts at Crew Invoices. Wrap Closeouts decides a job's payroll is finished; this is where it is actually paid. Bills is the same job for vendors.",
    primaryAction: { label: "Open Crew pay", href: "/app/financials/payroll" },
    workflow: [
      "Read the attention queue for overdue payouts and unreadable amounts.",
      "Issue the payroll closeouts marked ready.",
      "Pay the crew invoices that have been waiting.",
    ],
    warning:
      "A crew invoice whose amount cannot be read is listed rather than skipped. It still counts as somebody unpaid, and the totals on this page will not settle until the amount is fixed.",
    contextualTip:
      "People you booked, here. Vendors and purchase orders are Bills.",
    searchTerms: [
      "crew pay",
      "payroll",
      "payout",
      "crew invoice",
      "pay crew",
      "closeout",
      "owed to crew",
    ],
    relatedTopicIds: ["crew_invoices", "wrap_closeouts", "money_bills"],
  }),
  topic({
    id: "money_1099",
    match: ["/app/financials/1099"],
    title: "1099 prep",
    purpose:
      "Year-end 1099-NEC prep: everyone you paid in a year, who crossed the reporting line, and whose W-9 is still missing.",
    placement:
      "Money's last tab. It reads what Crew pay and Bills already recorded as paid, so a payment only counts here once it is marked paid with a date.",
    primaryAction: { label: "Open 1099 prep", href: "/app/financials/1099" },
    workflow: [
      "Pick the tax year.",
      "Request or chase the W-9 for every crew member over the line without one.",
      "Download the CSV and hand it to whoever files your 1099s by January 31.",
    ],
    warning:
      "This is the list to file from, not the filing. It cannot tell a corporation from a sole proprietor; only the payee's W-9 says whether a 1099 is due.",
    contextualTip:
      "Card and PayPal or Venmo payments are left off, because those are reported on a 1099-K.",
    searchTerms: ["1099", "1099-nec", "tax", "year end", "w-9", "w9", "contractor", "irs"],
    relatedTopicIds: ["money_crew_pay", "money_bills", "money"],
  }),
  topic({
    id: "locations",
    match: ["/app/locations"],
    title: "Locations",
    purpose:
      "Track candidate and approved locations with the production facts, access, agreements, and project links they require.",
    placement:
      "A directory the Pre-Pro stage draws on, filed under Resources. A location is a thing a job uses, not a step a job takes.",
    primaryAction: { label: "Open Locations", href: "/app/locations" },
    workflow: [
      "Search existing locations.",
      "Record production constraints and source.",
      "Attach the location to the right project.",
    ],
    warning:
      "A photo and address are not clearance. Verify access, permission, restrictions, cost, and dates separately.",
    contextualTip:
      "Record why a location works and what could stop it, not only how it looks.",
    searchTerms: ["locations", "scout", "permit", "agreement", "access"],
    relatedTopicIds: ["projects"],
  }),
  topic({
    id: "sourcing",
    match: ["/app/vendors/quotes"],
    title: "Vendor Quotes",
    purpose:
      "Compare vendor quotes against the same production need and preserve what each option includes or excludes.",
    placement:
      "Pre-Pro, on the buying side: the vendor quotes compared before a commitment is made.",
    primaryAction: { label: "Open Vendor Quotes", href: "/app/vendors/quotes" },
    workflow: [
      "Define the requirement.",
      "Collect comparable quotes.",
      "Record the selection and material tradeoff.",
    ],
    warning:
      "The lowest total is not comparable when scope, dates, freight, labor, insurance, or cancellation terms differ.",
    contextualTip:
      "Normalize the requirement first. Quote comparison is only useful when vendors priced the same need.",
    searchTerms: [
      "sourcing",
      "quote",
      "bid",
      "vendor comparison",
      "procurement",
    ],
    relatedTopicIds: ["vendors", "money"],
  }),
  topic({
    id: "vendors",
    match: ["/app/vendors"],
    title: "Vendors",
    purpose:
      "Keep production suppliers, capabilities, rates, contacts, and current reliability available for real sourcing decisions.",
    placement:
      "A directory that Pre-Pro and Money both read. A vendor is a company you work with, not a stage of a job.",
    primaryAction: { label: "Open Vendors", href: "/app/vendors" },
    workflow: [
      "Search before adding.",
      "Record capability and current contact facts.",
      "Attach quotes, projects, or follow-up evidence.",
    ],
    warning:
      "Do not treat an old rate or one successful job as a current availability promise.",
    contextualTip:
      "Useful vendor memory includes what they are good at, where they work, and the evidence behind the recommendation.",
    searchTerms: [
      "vendors",
      "suppliers",
      "rates",
      "rental house",
      "production support",
    ],
    relatedTopicIds: ["sourcing", "contacts"],
  }),
  topic({
    id: "network",
    match: ["/app/network"],
    title: "Network",
    purpose:
      "Organize the external production resources and relationships that extend the company beyond its internal roster.",
    placement:
      "A directory, not a stage. The people and companies outside your own roster you can reach when a job needs something you do not have in house.",
    primaryAction: { label: "Open Network", href: "/app/network" },
    workflow: [
      "Search the current network.",
      "Confirm capability and geography.",
      "Record the relationship owner and next proof.",
    ],
    warning:
      "A name without current capability, availability, or relationship context is not a production resource.",
    contextualTip:
      "Capture who can credibly solve what problem, and who can make the introduction.",
    searchTerms: ["network", "referral", "resource", "relationship", "partner"],
    relatedTopicIds: ["contacts", "vendors", "reference"],
  }),
  topic({
    id: "reference",
    match: ["/app/reference"],
    title: "Reference",
    purpose:
      "Scan vendors, locations, and network resources as one flat list when the only question is whether a record exists.",
    placement:
      "Not a stage. It is a compact index over the same three directories Resources already holds, kept for a fast look rather than for working a record.",
    primaryAction: { label: "Open Reference", href: "/app/reference" },
    workflow: [
      "Scan the three lists for the record.",
      "Add a vendor here if it is missing.",
      "Open Vendors, Locations, or Network to do anything more than look.",
    ],
    warning:
      "Only vendors can be added from this page. Locations and network rows are read only here, and a network resource deleted on the Network page can still appear in this list.",
    contextualTip:
      "Vendors, Locations, and Network carry the search, the filters, and the full record. This is the shortest version of the same data, not a fourth directory.",
    searchTerms: [
      "reference",
      "index",
      "vendors",
      "locations",
      "network",
      "shared",
      "baseline",
      "lookup",
    ],
    relatedTopicIds: ["vendors", "locations", "network"],
  }),
  topic({
    id: "production_documents",
    match: ["/app/documents/templates"],
    title: "Templates",
    purpose: "Choose from 50 reusable production forms, organized by category and searchable by name or purpose.",
    placement: "Inside Files. My documents holds saved work, Templates finds starting points for new documents, and Company files holds reusable company material.",
    primaryAction: { label: "Search templates", href: "/app/documents/templates" },
    workflow: [
      "Type a document name or purpose to find matching templates. Use a category to narrow your search.",
      "Use a template and choose a project or a standalone document.",
      "Fill in the details and rows, save a draft, then reopen or complete it.",
      "Print or download a copy when ready.",
    ],
    warning: "Completing a working document records its status. It does not send it, obtain a signature, book crew, or post a financial transaction. Agreement forms need your own agreement wording.",
    contextualTip: "Incomplete work can be saved as a draft. Required fields are checked when you complete the document.",
    searchTerms: ["forms", "templates", "shot list", "budget", "production documents"],
    relatedTopicIds: ["documents", "library", "projects"],
  }),
  topic({
    id: "documents",
    match: ["/app/documents"],
    title: "My documents",
    purpose:
      "Find your saved drafts and completed documents. Create document opens a separate starting point for new work.",
    placement:
      "Runs alongside every stage from Project onward. It is the paperwork a job produces and the signatures it still needs.",
    primaryAction: { label: "Open Documents", href: "/app/documents" },
    workflow: [
      "Choose the correct document or template.",
      "Confirm the project and recipient context.",
      "Track the current signed or approved state.",
    ],
    warning:
      "A generated document is not executed. Verify version, recipient, signature, and effective dates.",
    contextualTip:
      "Keep the current document attached to the project and make obsolete versions unmistakable.",
    searchTerms: [
      "documents",
      "template",
      "signature",
      "deal memo",
      "startwork",
      "file",
    ],
    relatedTopicIds: ["projects", "library"],
  }),
  topic({
    id: "library",
    match: ["/app/library"],
    title: "Company files",
    purpose:
      "Preserve reusable company material and production knowledge without confusing it with a live project record.",
    placement:
      "Outside the job entirely. Reusable company material that belongs to the company rather than to any one project, which is why it is not filed under one.",
    primaryAction: { label: "Open Company files", href: "/app/library" },
    workflow: [
      "Search for the current item.",
      "Confirm source and intended reuse.",
      "Update or share the canonical record.",
    ],
    warning:
      "Do not copy stale project material into new work without checking rights, dates, client context, and current accuracy.",
    contextualTip:
      "Library is for reusable company knowledge. Live project truth stays with the project.",
    searchTerms: [
      "library",
      "company documents",
      "knowledge",
      "reference",
      "share",
    ],
    relatedTopicIds: ["documents", "projects"],
  }),
  topic({
    id: "gear",
    match: ["/app/gear"],
    title: "Gear",
    purpose:
      "The equipment you own: name, category, a daily rate, and how many you have of each.",
    placement:
      "A directory the Pre-Pro and Shoot stages draw on, filed under Resources. Gear is a thing a job uses, not a step a job takes.",
    primaryAction: { label: "Open Gear", href: "/app/gear" },
    workflow: [
      "Add the item, its category, and how many you have.",
      "Set the daily rate.",
      "Pick it on a project's equipment list, place a hold, or book it for a shoot day.",
    ],
    warning:
      "A listed item is not a reserved one. Holds and bookings, not the row existing, are what keep it off another job's list.",
    contextualTip:
      "Drop an item straight onto an estimate instead of retyping its rate.",
    searchTerms: [
      "gear",
      "equipment",
      "inventory",
      "daily rate",
      "quantity",
      "owned gear",
    ],
    relatedTopicIds: ["projects"],
  }),
  topic({
    id: "calendar",
    match: ["/app/production/calendar"],
    title: "Calendar",
    purpose:
      "See production events and deadlines in time without separating them from the project and owner that make them actionable.",
    placement:
      "A time view across the Project, Pre-Pro, and Shoot stages. It shows when things happen; the owning project is still where they get resolved.",
    primaryAction: { label: "Open Calendar", href: "/app/production/calendar" },
    workflow: [
      "Choose the relevant time range.",
      "Open the event in project context.",
      "Confirm owner, timing, and downstream dependency.",
    ],
    warning:
      "A date without timezone, owner, or project context is not a dependable production commitment.",
    contextualTip:
      "Use Calendar to spot collisions and dependencies, then resolve them in the owning project record.",
    searchTerms: ["calendar", "schedule", "deadline", "shoot date", "event"],
    relatedTopicIds: ["projects"],
  }),
  topic({
    id: "users",
    match: ["/app/system/users"],
    title: "Users",
    purpose:
      "Review who can sign in and which role each person holds.",
    placement:
      "Setup, beneath all seven stages. It decides who can open the workspace at all.",
    primaryAction: { label: "Open Users", href: "/app/system/users" },
    workflow: [
      "Confirm the person and current need.",
      "Assign the smallest fitting role.",
      "Review access when responsibility changes.",
    ],
    warning:
      "Access changes affect real company data. Owners should verify the exact person and role before changing it.",
    contextualTip:
      "Use roles to match current responsibility. Product guidance never changes permissions automatically.",
    searchTerms: ["users", "team", "role", "access", "invite", "membership"],
    relatedTopicIds: ["system", "sessions", "workspace"],
  }),
  /*
   * Sessions and Import both sat under `/app/system` by prefix, so both "had
   * guidance" and both got the System paragraph. Sessions in particular is a
   * page where the wrong mental model has a real cost: ending a session is not
   * removing access, and only its own entry can say so.
   */
  topic({
    id: "sessions",
    match: ["/app/system/sessions"],
    title: "Sessions",
    purpose:
      "See which devices are signed in to this workspace right now, and end one that should not be.",
    placement:
      "Setup, beneath all seven stages. Users decides who may enter the workspace; Sessions decides which of their devices is still inside it.",
    primaryAction: { label: "Open Sessions", href: "/app/system/sessions" },
    workflow: [
      "Find the person and the device.",
      "Confirm it is the session you mean to end.",
      "End that one session, or sign the person out of every device.",
    ],
    warning:
      "Ending a session does not remove access. The person can sign in again immediately. Changing their membership is the change that blocks them.",
    contextualTip:
      "A session ends on that device's next request and no password changes. Use it for a lost laptop, not for an offboarding.",
    searchTerms: [
      "sessions",
      "signed in",
      "devices",
      "sign out",
      "revoke",
      "security",
      "logout",
    ],
    relatedTopicIds: ["users", "system"],
  }),
  topic({
    id: "import",
    match: ["/app/system/import"],
    title: "Import",
    purpose:
      "Bring existing vendors and locations in from a spreadsheet, and see exactly which rows did not land.",
    placement:
      "Setup, beneath all seven stages. It is how a new workspace stops being empty before the first real job runs through it.",
    primaryAction: { label: "Open Import", href: "/app/system/import" },
    workflow: [
      "Match your columns to the ones the card lists.",
      "Upload the file.",
      "Fix the rows it names and upload the whole file again.",
    ],
    warning:
      "The report shows only the rows that failed. Silence about a row means it landed, not that it was skipped.",
    contextualTip:
      "Re-uploading the same file updates rows in place instead of duplicating them, so fixing and retrying the whole file is safe.",
    searchTerms: [
      "import",
      "csv",
      "upload",
      "vendors",
      "locations",
      "spreadsheet",
      "migrate",
      "bulk",
    ],
    relatedTopicIds: ["system", "vendors", "locations"],
  }),
  topic({
    id: "workspace",
    match: ["/app/system/workspace"],
    title: "Company Profile",
    purpose:
      "Keep company name, market, sender, numbering, and defaults right for anything a client sees.",
    placement:
      "Setup, beneath all seven stages. It holds the company facts every client-facing output prints.",
    primaryAction: { label: "Open Company Profile", href: "/app/system/workspace" },
    workflow: [
      "Review company and market details.",
      "Verify client-facing sender and numbering.",
      "Test a real output before depending on changed defaults.",
    ],
    warning:
      "Company settings can change what clients see from now on. Verify the exact field and consequence before saving.",
    contextualTip:
      "Check the company name, home market, document prefix, and sender details before the first client output.",
    searchTerms: [
      "workspace",
      "company settings",
      "market",
      "timezone",
      "sender",
      "numbering",
    ],
    relatedTopicIds: ["system", "rate_catalog", "integrations"],
  }),
  topic({
    id: "integrations",
    match: ["/app/system/integrations"],
    title: "Integrations",
    purpose:
      "Connect another tool only when a specific job needs it and someone owns it.",
    placement:
      "Setup, beneath all seven stages. Mostly it serves the Money stage, which is where an external system usually needs to read or write.",
    primaryAction: {
      label: "Open Integrations",
      href: "/app/system/integrations",
    },
    workflow: [
      "Name the job it is for and who owns it.",
      "Configure the smallest required access.",
      "Test it, including what happens when it fails, before you rely on it.",
    ],
    warning:
      "Configured is not verified. Do not depend on an integration until a real test proves the expected read or write.",
    contextualTip:
      "Enable only the connection needed now, then test it against a disposable record.",
    searchTerms: [
      "integrations",
      "connect",
      "oauth",
      "api",
      "quickbooks",
      "sync",
    ],
    relatedTopicIds: ["system", "workspace"],
  }),
  topic({
    id: "system",
    match: ["/app/system"],
    title: "Company Settings",
    purpose:
      "Review the company profile, users, and connected tools that shape how your company works in Production Engine.",
    placement:
      "Setup, beneath all seven stages. Nothing here is a step in a job; everything here changes how the jobs behave.",
    primaryAction: { label: "Open System", href: "/app/system" },
    workflow: [
      "Open the exact settings page.",
      "Verify the current value and consequence.",
      "Make and test only the intended change.",
    ],
    warning:
      "System settings can affect access or client-facing behavior. Confirm the exact target before changing it.",
    contextualTip:
      "Use System for workspace controls. Product guidance does not grant access or change external systems.",
    searchTerms: ["system", "settings", "users", "workspace", "integrations"],
    relatedTopicIds: ["users", "workspace", "integrations"],
  }),
  /*
   * PLATFORM_OWNER_NAV is still a menu. Both rows are gated by
   * requirePlatformOwner(), which is a reason to keep them out of the tenant
   * sidebar, not a reason to leave the two people who can open them without a
   * written page. Both pages also mislead in a specific way that only a written
   * page can correct, which is the strongest possible argument for the entry.
   */
  topic({
    id: "observability",
    platformOwnerOnly: true,
    match: ["/app/observability"],
    title: "Observability",
    purpose:
      "Read the funnel from brief to accepted estimate, the AI usage behind it, and whether analytics capture is actually wired up.",
    placement:
      "Outside the seven stages. It is a platform-owner view of how the product is being used, not a surface any job passes through.",
    primaryAction: { label: "Open Observability", href: "/app/observability" },
    workflow: [
      "Read the four funnel counts.",
      "Open the draft estimates that were generated and never sent.",
      "Confirm the capture rows before trusting any number above them.",
    ],
    warning:
      "Every count is scoped to the workspace you are signed in to, not to the whole platform. Read it as one workspace's funnel.",
    contextualTip:
      "The three capture rows check PostHog configuration. A connected row confirms configuration, not successful event delivery.",
    searchTerms: [
      "observability",
      "funnel",
      "analytics",
      "posthog",
      "drafts",
      "llm",
      "platform",
      "uptime",
    ],
    relatedTopicIds: ["estimates", "system", "timeline"],
  }),
  topic({
    id: "timeline",
    platformOwnerOnly: true,
    match: ["/app/timeline"],
    title: "Timeline",
    purpose:
      "Read the curated build history of Production Engine by month and category, and copy a prompt for writing it up.",
    placement:
      "Outside the seven stages entirely. It is a platform-owner retrospective about the product itself, not a record of any job.",
    primaryAction: { label: "Open Timeline", href: "/app/timeline" },
    workflow: [
      "Choose a month, a category, or a saved preset.",
      "Read the milestones in view.",
      "Copy the generated prompt if you are writing the retrospective.",
    ],
    warning:
      "Nothing on this page is measured. The milestones, the commit total, and the date range are all written by hand, so the page goes stale without saying so.",
    contextualTip:
      "Treat it as an edited account of the build. Observability is the page that reads real rows.",
    searchTerms: [
      "timeline",
      "retrospective",
      "build history",
      "milestones",
      "commits",
      "changelog",
    ],
    relatedTopicIds: ["observability"],
  }),
  /*
   * TWO PAGES A PERSON CAN BE STANDING ON WITH NO ROW POINTING AT THEM.
   *
   * /app/account is the one that matters. It is ungated, so every member is
   * entitled to it, and until this change its only inbound link in the entire
   * product sat on /app/system, which is a page most members cannot open. It is
   * also the redirect target of `requireSystemPageAdmin()` (lib/system-page.ts).
   * A member with the `system` section granted therefore saw Sessions in the
   * sidebar, clicked it, and was moved without a word to a page that named
   * neither itself nor the reason. That reads as a bug, and it was the closest
   * thing in the product to a dead end.
   *
   * The sidebar now carries an Account row, so the page a bounced member lands
   * on is at least a place the menu admits exists and highlights.
   */
  topic({
    id: "account",
    match: ["/app/account"],
    title: "Account",
    purpose:
      "Your own identity in this workspace: the email you signed in with, the role you hold, the other workspaces you can switch to, and your password.",
    placement:
      "Not a stage, and not a workspace setting. System changes the company; this page changes only you. It is also where the app sends you if you open an owner-only screen, which is why you may be reading this without having asked for it.",
    primaryAction: { label: "Open Account", href: "/app/account" },
    workflow: [
      "Check which workspace you are in and which role you hold.",
      "Switch workspace if you are in the wrong one.",
      "Change your password if you need to.",
    ],
    warning:
      "Changing your password signs you out of every other device, including your phone. Your role is shown here but cannot be changed here; an owner or admin changes it under System, Users.",
    contextualTip:
      "If you arrived here after clicking something else, your role is the reason and it is printed at the top of the page.",
    searchTerms: [
      "account",
      "profile",
      "password",
      "my role",
      "switch workspace",
      "signed in as",
      "permission",
      "access denied",
      "not allowed",
      "sent back",
    ],
    relatedTopicIds: ["users", "sessions", "system"],
  }),
  topic({
    id: "blog",
    match: ["/app/blog"],
    title: "Blog",
    purpose:
      "The marketing posts on your public site: drafts, published pieces, and a readiness score naming what each post is still missing.",
    placement:
      "Outside the seven stages and outside client work altogether. Every other surface in the workspace is about a job; this one is about your own marketing.",
    primaryAction: { label: "Open Blog", href: "/app/blog" },
    workflow: [
      "Open the post, or start a new one.",
      "Clear what readiness lists as missing.",
      "Preview the post, then publish it.",
    ],
    warning:
      "Publishing changes your public website rather than a client record. Readiness counts five things and nothing more, so a post can score full marks and still read badly.",
    contextualTip:
      "Nothing on this page touches a project, an estimate, or an invoice.",
    searchTerms: [
      "blog",
      "post",
      "marketing",
      "publish",
      "draft",
      "preview",
      "website",
      "seo",
      "readiness",
    ],
    relatedTopicIds: ["library", "documents"],
  }),
  topic({
    id: "help",
    match: ["/app/help"],
    title: "Product Guide",
    purpose:
      "Find how to do something by task, page, or risk.",
    placement:
      "Above all seven stages. It is every written page in the product, in one searchable list.",
    primaryAction: { label: "Open product guide", href: "/app/help" },
    workflow: [
      "Search for the task in production language.",
      "Open the matching guide.",
      "Follow the internal action to the real work surface.",
    ],
    warning:
      "Guidance explains product workflow; it does not replace project facts, producer review, or access decisions.",
    contextualTip:
      "Search for the work you are trying to finish, such as estimate, crew, invoice, rental, or rate.",
    searchTerms: ["help", "guide", "how to", "support", "search"],
    relatedTopicIds: ["getting_started"],
  }),

  /*
   * THE ALL-PROJECTS VIEWS, AND WHY THEY NEEDED THEIR OWN ENTRIES.
   *
   * Each of the next five is a cross-project index of a thing that is CREATED
   * inside a single project. That asymmetry is the whole reason a newcomer gets
   * stuck on them: the page lists call sheets and offers no way to make one, so
   * it reads as broken rather than as a reading view. Every `workflow` below
   * says where the record is born before it says what this page does with it.
   */
  topic({
    id: "callsheets_all",
    match: ["/app/production/callsheets"],
    title: "Call Sheets",
    purpose:
      "Read every call sheet in the workspace on one page, across all projects, to check what each crew has been told before the day arrives.",
    placement:
      "The Shoot stage, seen across every job at once. A call sheet belongs to one shoot day on one project and is created there; this page is the reading view over all of them.",
    primaryAction: {
      label: "Open a project",
      href: "/app/production/projects",
    },
    workflow: [
      "Open the project and its shoot day, and build the call sheet there.",
      "Come here to compare call times, locations and crew counts across jobs.",
      "Open any row to edit the sheet or send it to the crew.",
    ],
    warning:
      "There is no create button on this page, and that is deliberate rather than missing: a call sheet with no project and no shoot day has nothing to say. Start from Projects.",
    contextualTip:
      "Use this the night before a shoot week to check that every day already has a sheet and a call time.",
    searchTerms: [
      "call sheet",
      "call time",
      "crew call",
      "shoot day",
      "schedule",
    ],
    relatedTopicIds: ["projects", "pre_pro", "talent_callsheets"],
  }),
  topic({
    id: "shot_lists",
    match: ["/app/production/shotlists"],
    title: "Shot Lists",
    purpose:
      "Hold the shots a job has to come home with, so the day is planned against a list rather than against memory.",
    placement:
      "Between Pre-Pro and the Shoot stage. The list is written in prep on one project and worked through on the day; this page reads every project's lists together.",
    primaryAction: {
      label: "Open a project",
      href: "/app/production/projects",
    },
    workflow: [
      "Build the list inside the project while the treatment and boards are still moving.",
      "Assign shots to a shoot day so the schedule and the list agree.",
      "Work the field view on the day and tick shots as they are captured.",
    ],
    warning:
      "A shot list that is never opened on set is planning theatre. If the day is run off a printed page instead, the ticks here stop meaning anything and the wrap review reads the wrong story.",
    contextualTip:
      "The field view is the one built for a phone on set. Open that rather than this index once the day starts.",
    searchTerms: ["shot list", "shots", "coverage", "field", "board"],
    relatedTopicIds: ["projects", "pre_pro", "callsheets_all"],
  }),
  topic({
    id: "cast",
    match: ["/app/production/cast"],
    title: "Cast and Talent",
    purpose:
      "Keep every performer the workspace has worked with in one roster, with the details a booking and a call sheet need.",
    placement:
      "Pre-Pro, and a directory rather than a stage. The roster outlives any one job; a booking attaches a person from it to a project.",
    primaryAction: { label: "Open the roster", href: "/app/production/cast" },
    workflow: [
      "Add the performer once, with contact, agency and wardrobe details.",
      "Book them onto a project, which is what puts them on that job's call sheet.",
      "Keep the roster entry current so the next job starts from real details.",
    ],
    warning:
      "Editing a roster entry changes the person everywhere they are booked, including on call sheets already sent. Fix a one-job detail on the booking, not on the roster.",
    contextualTip:
      "Treat this the way you treat Contacts: one record per human, reused, rather than a fresh row per job.",
    searchTerms: ["cast", "talent", "performer", "actor", "roster", "booking"],
    relatedTopicIds: ["casting_pipeline", "contacts", "pre_pro"],
  }),
  topic({
    id: "casting_pipeline",
    match: ["/app/production/cast/pipeline"],
    title: "Casting Pipeline",
    purpose:
      "Track where each talent booking has got to, from an offer out to a confirmed performer, across every project at once.",
    placement:
      "Pre-Pro. The roster answers who exists; this answers who is actually booked, on what, and whether they have said yes.",
    primaryAction: {
      label: "Open the casting pipeline",
      href: "/app/production/cast/pipeline",
    },
    workflow: [
      "Book a performer onto a project from the roster.",
      "Move the booking as the offer, hold and confirmation come back.",
      "Confirm before the call sheet goes out, because that is what the sheet prints.",
    ],
    warning:
      "An unconfirmed booking still prints on a call sheet. The sheet does not distinguish a held performer from a confirmed one, so a stale row here becomes a person the crew is expecting who never agreed to come.",
    contextualTip:
      "Check this against the call sheet before it is sent, not after.",
    searchTerms: ["casting", "booking", "offer", "hold", "confirmed", "talent"],
    relatedTopicIds: ["cast", "callsheets_all", "pre_pro"],
  }),
  topic({
    id: "talent_callsheets",
    match: ["/app/production/talent-callsheets"],
    title: "Talent Call Sheets",
    purpose:
      "Give performers a sheet with their own call, their own location and nothing else, separate from the crew sheet.",
    placement:
      "The Shoot stage, beside the crew call sheet rather than inside it. Same day, different audience, and deliberately a different document.",
    primaryAction: {
      label: "Open a project",
      href: "/app/production/projects",
    },
    workflow: [
      "Confirm the booking in the casting pipeline first.",
      "Build the talent sheet for the shoot day from inside the project.",
      "Send it to the performer or their agent, and keep the crew sheet for crew.",
    ],
    warning:
      "The crew sheet carries rates, crew phone numbers and internal notes. Sending it to talent or an agency is how that leaves the building. This document exists so that never has to happen.",
    contextualTip:
      "One sheet per performer per day. An agent forwarding it to the wrong person should still learn nothing about anybody else.",
    searchTerms: [
      "talent call sheet",
      "actor",
      "performer",
      "agent",
      "call time",
    ],
    relatedTopicIds: ["callsheets_all", "casting_pipeline", "cast"],
  }),
  topic({
    id: "shoot_days",
    match: ["/app/production/schedule"],
    title: "Shoot Days",
    purpose:
      "Hold one day of production: its date, its crew, its gear and the call sheet that tells everyone where to be.",
    placement:
      "The Shoot stage, and the unit the whole stage is built on. A project schedules days; a day carries the call sheet, the report and the hot costs.",
    primaryAction: {
      label: "Open a project",
      href: "/app/production/projects",
    },
    workflow: [
      "Add the day to the project once the dates are real.",
      "Attach crew, gear and locations, then build the call sheet from it.",
      "Log the report and hot costs against the day while the day is still fresh.",
    ],
    warning:
      "Days are created inside a project, not here. A day with no project has no budget to charge and no crew to call, which is why the old standalone create link now sends you back to Projects.",
    contextualTip:
      "One row per shooting day. A travel day or a prep day is still a day if it costs money.",
    searchTerms: [
      "shoot day",
      "schedule",
      "production day",
      "dpr",
      "hot costs",
    ],
    relatedTopicIds: ["callsheets_all", "projects", "pre_pro"],
  }),
  topic({
    id: "tasks",
    match: ["/app/production/tasks"],
    title: "Tasks",
    purpose:
      "Carry the internal to-do list for production work, separate from anything a client can see.",
    placement:
      "Not a stage. A view across all of them, holding the small internal jobs that keep a project moving and that no other screen owns.",
    primaryAction: { label: "Open tasks", href: "/app/production/tasks" },
    workflow: [
      "Create the task against the project it belongs to.",
      "Give it an owner, because an unowned task is a note.",
      "Filter to actions needed when you want the short list rather than the archive.",
    ],
    warning:
      "These are internal and stay internal. A client-facing request belongs in Client Requests, where the client can see it and answer it.",
    contextualTip:
      "The actions-needed filter is the working view. The full list is for auditing what has already been cleared.",
    searchTerms: ["task", "todo", "checklist", "internal", "assignment"],
    relatedTopicIds: ["projects", "client_requests"],
  }),
  /*
   * TWO SCREENS, BOTH CALLED PIPELINE, AND ONLY ONE IN THE MENU.
   *
   * /app/project-engine is the sidebar's Pipeline and lists deals and briefs.
   * This is a second, older board over the Opportunity model, still live, still
   * reachable from the /app/leads redirect and any bookmark. Nothing in either
   * entry used to say the other existed, so a producer who found both had two
   * screens with one name and no way to tell which was which. The `placement`
   * here names the difference outright, which is the least this can do while the
   * duplication itself is an open product question.
   */
  topic({
    id: "opportunity_board",
    match: ["/app/pipeline"],
    title: "Opportunity Board",
    purpose:
      "Track inbound opportunities as cards on a board, from first contact through to an estimate going out.",
    placement:
      "Beside the Brief stage. This is the older of the workspace's two pipeline views and works on opportunities and contacts; the sidebar's Pipeline, under Bids, works on briefs and deals. Both are live. If you only want one, the sidebar one is the one the rest of the product is wired to.",
    primaryAction: {
      label: "Open the opportunity board",
      href: "/app/pipeline",
    },
    workflow: [
      "Capture the opportunity against a contact.",
      "Log the activity that moved it, so the card carries evidence rather than a feeling.",
      "Send real scope into intake and estimating once it is worth pricing.",
    ],
    warning:
      "An estimate raised here and an estimate raised from a brief both land in Estimates, so the same job can appear twice if it is entered on both boards.",
    contextualTip:
      "Check whether the job already exists under Bids before adding a card for it.",
    searchTerms: ["opportunity", "kanban", "board", "lead", "crm", "pipeline"],
    relatedTopicIds: ["pipeline", "contacts", "estimates"],
  }),
  topic({
    id: "plan_billing",
    match: ["/app/settings"],
    title: "Plan and Billing",
    purpose:
      "Show what this workspace is paying for, how many operator seats it holds, and when a trial runs out, and open Stripe to change any of it.",
    placement:
      "Not a stage. A setup screen, and the one that decides whether the workspace stays open after a trial ends.",
    primaryAction: { label: "Open plan and billing", href: "/app/settings" },
    workflow: [
      "Check the plan, the seats in use and the trial or period end date.",
      "Open the Stripe portal to change plan, seats or the card on file.",
      "Add operators from System, Users; seat count is what the plan charges for.",
    ],
    warning:
      "A trial ending does not warn anybody first. This page is where the date lives, so read it before the last week rather than after.",
    contextualTip:
      "Card details are entered on Stripe's own pages and never inside this product.",
    searchTerms: [
      "billing",
      "plan",
      "subscription",
      "trial",
      "seats",
      "stripe",
      "invoice",
      "upgrade",
    ],
    relatedTopicIds: ["users", "workspace", "account"],
  }),
];

function matches(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function resolveGuidanceTopic(pathname: string): GuidanceTopic | null {
  let best: { topic: GuidanceTopic; length: number } | null = null;
  for (const candidate of GUIDANCE_TOPICS) {
    for (const prefix of candidate.match) {
      if (!matches(pathname, prefix)) continue;
      if (!best || prefix.length > best.length) {
        best = { topic: candidate, length: prefix.length };
      }
    }
  }
  return best?.topic ?? null;
}

export function guidanceTopicById(id: GuidanceTopicId): GuidanceTopic | null {
  return GUIDANCE_TOPICS.find((candidate) => candidate.id === id) ?? null;
}

/**
 * The catalogue as one reader may actually open it.
 *
 * `decidePathAccess()` answers "allow" for the two platform-owner surfaces on
 * purpose: it models workspace sections, and platform ownership is enforced a
 * layer below it by `requirePlatformOwner()`. So the only place that can make
 * this cut is the catalogue itself, and it has to, because /app/help is the
 * one screen that lists a topic to a reader who is not standing on its page.
 */
export function guidanceTopicsFor(isPlatformOwner: boolean): GuidanceTopic[] {
  if (isPlatformOwner) return GUIDANCE_TOPICS;
  return GUIDANCE_TOPICS.filter((topic) => !topic.platformOwnerOnly);
}

/** One exit in the guidance strip: a door, and the words on it. */
export interface GuidanceExit {
  href: string;
  label: string;
}

/**
 * The exits a reader standing on `topic` is offered, filtered to the ones their
 * membership can actually open.
 *
 * A function rather than JSX in the component because the property worth
 * holding is about the SET of hrefs, and a test that has to mount a client
 * component inside a Next router to read them would be testing the router. The
 * component maps this to <Link>s and decides nothing.
 *
 * A null authority offers nothing. Undefined is not everything: every surface
 * that renders the strip today sits under AppShell, which publishes the
 * authority, so a tree that forgot it should go quiet rather than open up.
 *
 * The two guide links are ungated and survive for every membership. They still
 * go through the same filter, so nothing here is the exception that outlives
 * the rule it was written under.
 */
export function guidanceExits(
  topic: GuidanceTopic,
  authority: MembershipAuthority | null,
): GuidanceExit[] {
  const canOpen = (href: string) =>
    authority !== null && decidePathAccess(href, authority).allow;

  const exits: GuidanceExit[] = [];

  // The primary action points at the surface the entry describes, which is
  // usually the one the reader is already on. A dead control is not an offer.
  const action = topic.primaryAction;
  if (resolveGuidanceTopic(action.href)?.id !== topic.id) {
    exits.push({ href: action.href, label: action.label });
  }

  for (const id of topic.relatedTopicIds) {
    // A registry entry that disappears quietly stops being offered rather than
    // breaking the page that referenced it.
    const entry = guidanceTopicById(id);
    if (entry) {
      exits.push({ href: entry.primaryAction.href, label: entry.title });
    }
  }

  exits.push({ href: "/app/help", label: "All guides" });
  exits.push({ href: "/app/getting-started", label: "The seven stages" });

  return exits.filter((exit) => canOpen(exit.href));
}

/**
 * Feature-page content model.
 *
 * WHY THIS EXISTS
 * ---------------
 * `lib/growth-content.ts` covers problem- and alternative-intent queries
 * ("production estimate margin leakage", "notion production management
 * alternative"). It deliberately does not cover capability queries: the
 * "<thing> software" searches that make up most category demand and that
 * every competitor answers with a dedicated page.
 *
 * Each entry below is one indexable page for one shipped capability. The
 * `proof` array on every page names the real routes that implement it, so a
 * claim on this site can be checked against the repo rather than trusted.
 * That constraint is the point: nothing here describes roadmap work, and a
 * page must be deleted or reworded if its surfaces are removed.
 *
 * Verified against the tree on 2026-08-16, and every product claim rechecked
 * against the code on 2026-09-26. See each page's `proof` list.
 */

export const FEATURE_BASE_PATH = "/features";

export type FeatureStage = "Plan" | "Shoot" | "Money" | "Client";

export interface FeatureCapability {
  title: string;
  body: string;
}

export interface FeatureComparisonRow {
  /** The capability being compared. */
  dimension: string;
  /** What a planning-only production tool typically stops at. */
  planningTool: string;
  /** What Production Engine does, stated only where the repo backs it. */
  engine: string;
}

export interface FeaturePage {
  slug: string;
  stage: FeatureStage;
  /** The search intent this page is written to answer. */
  intent: string;
  /** Short human label for nav, lists, and cross-links. The `intent` string
   * is a search term and reads badly as UI copy once title-cased. */
  navLabel: string;
  metaTitle: string;
  /** On-page H1. */
  title: string;
  description: string;
  /** Standfirst under the H1. */
  dek: string;
  /** The operating problem this capability exists to remove. */
  problem: string;
  capabilities: FeatureCapability[];
  /** Real implementing surfaces. Keep accurate; this is the honesty gate.
   * The pages stopped printing it on 2026-09-24; it is for maintainers now. */
  proof: string[];
  comparison: FeatureComparisonRow[];
  faqs: { question: string; answer: string }[];
  related: string[];
}

export const featurePages: FeaturePage[] = [
  // ── PLAN ────────────────────────────────────────────────────────────────
  {
    slug: "call-sheet-software",
    stage: "Plan",
    intent: "call sheet software",
    navLabel: "Call sheets",
    metaTitle: "Call Sheet Software for Commercial Production | Production Engine",
    title: "Call sheets that stay attached to the project you already staffed",
    description:
      "Build producer-side call sheets from the crew, cast, weather, meals, vehicles, and hospital already on the job, while CallSheet handles crew confirm and Sun Path.",
    dek:
      "A call sheet should be built from the crew, cast, locations, and schedule already on the job, not retyped into a template at 9pm. Crew confirm and Sun Path are CallSheet at https://calltimes.app/.",
    problem:
      "Most teams rebuild the same call sheet every shoot day in a document that knows nothing about the production. Crew changes in one place and not the other, the sunset time is copied from last week, and nobody can say for certain who actually opened it.",
    capabilities: [
      {
        title: "Import crew and cast instead of retyping",
        body:
          "Pull the crew and cast already attached to the project onto the sheet, then adjust individual call times. They're linked to the project, so a change upstream shows up here too.",
      },
      {
        title: "Every block the day actually needs",
        body:
          "Crew calls, cast calls, run of day, meals, vehicles, key contacts, emergency contacts, nearest hospital, and per-day notes each get their own section instead of one notes field.",
      },
      {
        title: "Weather and sun times on the sheet",
        body:
          "Weather and sunrise/sunset are pulled for the sheet's own date and location, so the light window on the sheet matches where and when you shoot.",
      },
      {
        title: "Share the producer-side sheet from the job",
        body:
          "A share link covers anyone outside the crew list. Talent call sheets are a separate document. Crew confirm, the tap the crew actually makes, and Sun Path are CallSheet, not this page.",
      },
      {
        title: "Multi-day productions stay coherent",
        body:
          "Sheets pick up the project's shoot days, so day numbering, hotels, and the day's schedule track the production instead of the document.",
      },
    ],
    proof: [
      "app/app/production/callsheets: build, edit, and send crew call sheets",
      "app/app/production/talent-callsheets: separate talent-facing sheets with cast import",
      "app/api/production/callsheets/[id]/crew, /cast-calls, /run-of-day, /meals, /vehicles, /notes",
      "app/api/production/callsheets/[id]/key-contacts, /emergency-contacts, /hospital",
      "app/api/production/callsheets/[id]/weather and /weather/sun",
      "app/api/production/callsheets/[id]/send, /share, /recipients",
      "lib/call-sheet-print.tsx and lib/talent-call-sheet-print.tsx: print output",
      "lib/call-sheet-days.ts: shoot-day resolution, day labels, hotel assignment",
    ],
    comparison: [
      {
        dimension: "Source of crew data",
        planningTool: "A contact list kept for the document",
        engine: "The crew already booked on the project, with rates attached",
      },
      {
        dimension: "Crew confirm",
        planningTool: "A document they were emailed",
        engine: "CallSheet at calltimes.app is what the crew confirms",
      },
      {
        dimension: "Cost connection",
        planningTool: "None, because the sheet is a document",
        engine: "The crew booking carries its agreed rate into the budget",
      },
    ],
    faqs: [
      {
        question: "Can we send talent a different sheet than the crew?",
        answer:
          "Yes. Talent call sheets are a separate document with their own cast import, recipients, and send flow, so talent never sees crew or vendor detail.",
      },
      {
        question: "Do we have to build the call sheet from scratch each day?",
        answer:
          "No. Sheets pick up the project's shoot days and import the crew and cast already on the project. You adjust the day instead of rebuilding the document.",
      },
      {
        question: "Can people without accounts open the call sheet?",
        answer:
          "Yes. Each producer-side sheet has a share link along with its recipient list, so a client, vendor, or day player can open it without an account.",
      },
      {
        question: "Is Production Engine the call sheet the crew confirms?", // pragma: allowlist secret
        answer:
          "No. Production Engine keeps the shoot-day details on the job so rates and costs stay attached. Crew confirm and Sun Path are CallSheet at https://calltimes.app/.",
      },
    ],
    related: ["shot-list-software", "production-scheduling-software", "daily-production-report-software"],
  },
  {
    slug: "shot-list-software",
    stage: "Plan",
    intent: "shot list software",
    navLabel: "Shot lists",
    metaTitle: "Shot List Software with Coverage Tracking | Production Engine",
    title: "Shot lists that tell you what you still have not covered",
    description:
      "Build shot lists with cast, creative references, and capture packs, then track what's still uncovered against what actually got shot.",
    dek:
      "A shot list only matters if it survives contact with the day. What matters at 4pm is what you're still missing, not what you planned.",
    problem:
      "Shot lists usually live in a spreadsheet that gets printed once and never updated. By wrap nobody can say whether the list got covered, and the gap turns up in the edit weeks later when reshooting costs real money.",
    capabilities: [
      {
        title: "Shots as entries, not spreadsheet rows",
        body:
          "Each shot carries its own detail, attached cast, and creative references, so the list holds the intent behind the setup instead of a one-line description.",
      },
      {
        title: "Coverage gaps against the real day",
        body:
          "Mark shots done as you get them, and the list shows what's still uncovered while the crew is still on location.",
      },
      {
        title: "Capture packs for the people shooting it",
        body:
          "Generate a focused pack from the list for the camera team instead of sending the full production document.",
      },
      {
        title: "Bulk import existing lists",
        body:
          "Bring shots in from the spreadsheet you already built instead of retyping a list that's already approved.",
      },
    ],
    proof: [
      "app/app/production/shotlists: shot list management",
      "app/api/production/shotlists/[id]/shots: per-shot records",
      "app/api/production/shotlists/[id]/shots/[shotId]/cast and /creative-refs",
      "app/api/production/shotlists/[id]/shots/import: bulk import",
      "app/api/production/shotlists/[id]/capture-pack: camera-team output",
      "app/api/shoot/coverage-gaps/[shotListId]: uncovered-shot reporting",
      "app/api/production/shotlists/[id]/share: external share link",
    ],
    comparison: [
      {
        dimension: "Coverage question",
        planningTool: "Check items off by hand",
        engine: "Coverage gaps pulled from the shots marked done",
      },
      {
        dimension: "Creative intent",
        planningTool: "A description field",
        engine: "Creative references and cast attached to each shot",
      },
      {
        dimension: "On-day output",
        planningTool: "Print the whole list",
        engine: "A capture pack scoped to the camera team",
      },
    ],
    faqs: [
      {
        question: "Can we import a shot list we already built in a spreadsheet?",
        answer:
          "Yes. Shots support bulk import, so an approved list doesn't have to be retyped to move in.",
      },
      {
        question: "How does coverage tracking work?",
        answer:
          "The list shows which shots aren't marked done yet, so you can answer what's left on the day instead of in the edit.",
      },
    ],
    related: ["call-sheet-software", "daily-production-report-software", "production-scheduling-software"],
  },
  {
    slug: "production-scheduling-software",
    stage: "Plan",
    intent: "production scheduling software",
    navLabel: "Scheduling",
    metaTitle: "Production Scheduling Software for Commercial Shoots | Production Engine",
    title: "One schedule that the call sheet, the crew, and the budget all read from",
    description:
      "Schedule shoot days, cast, locations, deliverables, and tasks in one place, and let each call sheet pick up its day's schedule.",
    dek:
      "Scheduling is not a calendar problem. It is the point where dates, people, locations, and money either agree with each other or quietly stop agreeing.",
    problem:
      "The schedule lives in one tool, the crew booking in another, and the budget in a spreadsheet. When a day moves, three places have to be updated by hand and at least one of them will not be.",
    capabilities: [
      {
        title: "Shoot days as one entry, not three",
        body:
          "Each shoot day is one entry that call sheets, hotels, and day numbering all follow, so a change moves through the plan instead of getting retyped in each place.",
      },
      {
        title: "Cast, locations, and deliverables on the same spine",
        body:
          "Scheduling covers what the production owes and where it happens, not just when, so the plan holds the commitments rather than pointing at them.",
      },
      {
        title: "Holds before confirmation",
        body:
          "Pre-production holds are tracked and confirmed explicitly, so a pencilled date is visibly different from a booked one.",
      },
      {
        title: "Task boards attached to the project",
        body:
          "Production tasks live against the project alongside the schedule rather than in a separate workspace that has to be reconciled.",
      },
    ],
    proof: [
      "app/app/production/schedule and app/app/production/calendar",
      "app/app/production/cast, /deliverables, /tasks",
      "app/app/locations: location records the schedule and call sheets resolve against",
      "app/api/pre-pro/holds and /holds/[id]/confirm: hold then confirm",
      "lib/call-sheet-days.ts: shoot-day resolution shared with call sheets",
      "app/app/timeline: cross-project timeline view",
    ],
    comparison: [
      {
        dimension: "Schedule change",
        planningTool: "Update the calendar, then the documents",
        engine: "One shoot-day entry that the call sheet and day count follow",
      },
      {
        dimension: "Hold state",
        planningTool: "A note in the title",
        engine: "A hold entry, then a separate confirm step",
      },
      {
        dimension: "Cross-project view",
        planningTool: "One project at a time",
        engine: "Holds listed across every active project",
      },
    ],
    faqs: [
      {
        question: "Does the schedule connect to the call sheet?",
        answer:
          "Yes. The schedule and the call sheet both follow the same shoot-day entry, so day numbering and the day's detail stay consistent between the two.",
      },
      {
        question: "Can we see more than one production at a time?",
        answer:
          "For holds, yes. Every pencilled and confirmed hold across your active projects is on one list, so you see a conflict before you book it. There isn't a combined schedule view across jobs yet.",
      },
    ],
    related: ["call-sheet-software", "crew-management-software", "shot-list-software"],
  },
  {
    slug: "crew-management-software",
    stage: "Plan",
    intent: "crew management software",
    navLabel: "Crew and deal memos",
    metaTitle: "Crew Management and Booking Software | Production Engine",
    title: "Book crew once and let the rate follow them through the job",
    description:
      "Manage crew, contacts, and vendor networks with deal memos, start work paperwork, COI tracking, and booked rates that carry into the budget.",
    dek:
      "The expensive part of crewing is not finding people. It is that the rate you agreed, the paperwork you collected, and the amount you eventually pay are tracked in three unrelated places.",
    problem:
      "A rate gets agreed over text, a deal memo is drafted in a document, insurance certificates sit in an inbox, and payroll rebuilds the whole picture from memory at wrap. Nobody can prove what was agreed without a search.",
    capabilities: [
      {
        title: "One crew profile, used everywhere",
        body:
          "Book someone once and their agreed rate lands in the job's budget. Call sheets leave rates off on purpose, so nobody on the crew sees anyone else's rate.",
      },
      {
        title: "Deal memos that stay with the booking",
        body:
          "Deal memos keep the agreed rate and terms with the booking instead of in a loose attachment, so they're easy to find later.",
      },
      {
        title: "Start work and compliance paperwork",
        body:
          "Start work packets, COI requests, and COI records are tracked per production, so the missing certificate is visible before the shoot day rather than during it.",
      },
      {
        title: "Crew invoicing and payroll close",
        body:
          "Crew invoices are tied to the crew member, and payroll closeout is its own step at wrap, so you can see who is paid and what is still open.",
      },
    ],
    proof: [
      "app/app/crew, app/app/people, app/app/contacts, app/app/network",
      "app/api/pre-pro/deal-memos: deal memo records",
      "app/api/pre-pro/startwork: start work packets",
      "app/api/pre-pro/coi-requests and /coi-records: insurance tracking",
      "app/api/crew-invoices: crew invoicing",
      "app/api/wrap/payroll-closeouts: payroll close at wrap",
      "app/crew-profile: crew-facing profile capture",
    ],
    comparison: [
      {
        dimension: "Rate agreed",
        planningTool: "Lives in the deal memo document",
        engine: "Saved with the booking and carried into the job's budget",
      },
      {
        dimension: "Insurance certificates",
        planningTool: "Not tracked",
        engine: "COI requests and files tracked per production",
      },
      {
        dimension: "Payment",
        planningTool: "Handled outside the tool",
        engine: "Crew invoices and a payroll closeout step at wrap",
      },
    ],
    faqs: [
      {
        question: "Do crew fill in their own details?",
        answer:
          "Yes. Crew add their own details through a crew profile page, which keeps things current without your producers typing it in.",
      },
      {
        question: "Does this handle insurance certificates?",
        answer:
          "COI requests and COI records are tracked per production, so an outstanding certificate is a visible state rather than something remembered.",
      },
    ],
    related: ["call-sheet-software", "production-payroll-software", "production-scheduling-software"],
  },

  // ── SHOOT ───────────────────────────────────────────────────────────────
  {
    slug: "daily-production-report-software",
    stage: "Shoot",
    intent: "daily production report software",
    navLabel: "Daily reports and hot costs",
    metaTitle: "Daily Production Report and Hot Cost Software | Production Engine",
    title: "Know what the day cost before the day is over",
    description:
      "Daily production reports with setups, company moves, set issues, weather events, and hot costs captured on the shoot day rather than reconstructed at wrap.",
    dek:
      "Overage is cheapest to handle on the day it happens. Every hour between the overtime and the report is an hour the number cannot be acted on.",
    problem:
      "The DPR is filled in the next morning from memory, hot costs are estimated at wrap, and the first real variance number arrives weeks later when the only available response is absorbing it.",
    capabilities: [
      {
        title: "Reports written on the day",
        body:
          "DPRs start and wrap against the shoot day and hold setups, company moves, and the day's actual shape rather than a summary written afterwards.",
      },
      {
        title: "Hot costs while they are still hot",
        body:
          "Hot costs are captured against the day, so the overage conversation happens with a number instead of an impression.",
      },
      {
        title: "Set issues and weather events, logged against the day",
        body:
          "Delays, incidents, and weather are logged against the shoot day, which is what lets you show a client why the day ran long.",
      },
      {
        title: "A shoot day card",
        body:
          "The shoot day card is built from the report, so nobody keeps a second copy up to date.",
      },
    ],
    proof: [
      "app/api/shoot/dprs: daily production reports",
      "app/api/shoot/dprs/[id]/start and /wrap: day lifecycle",
      "app/api/shoot/dprs/[id]/setups and /company-moves",
      "app/api/shoot/dprs/[id]/command-card: generated day view",
      "app/api/shoot/hot-costs: on-day cost capture",
      "app/api/shoot/set-issues and /weather-events",
      "app/api/finance/[projectId]/hot-cost-snapshots: snapshots into finance",
    ],
    comparison: [
      {
        dimension: "When cost is known",
        planningTool: "After wrap, from invoices",
        engine: "On the day, from hot costs captured against the DPR",
      },
      {
        dimension: "Overage evidence",
        planningTool: "Recalled in a meeting",
        engine: "Set issues and weather events logged against the day",
      },
      {
        dimension: "Finance connection",
        planningTool: "None",
        engine: "Hot costs logged on the day count as spend on the job",
      },
    ],
    faqs: [
      {
        question: "What is a hot cost?",
        answer:
          "A cost known on the shoot day before invoices arrive: overtime, meal penalties, additional gear, an extra vehicle. Captured on the day it becomes a number you can still act on.",
      },
      {
        question: "Does the DPR connect to the budget?",
        answer:
          "Yes. Hot costs logged on the day count as spend on the job, so the estimated final cost moves during the shoot rather than after it.",
      },
    ],
    related: ["production-budgeting-software", "shot-list-software", "wrap-and-closeout-software"],
  },

  // ── MONEY ───────────────────────────────────────────────────────────────
  {
    slug: "production-budgeting-software",
    stage: "Money",
    intent: "production budgeting software",
    navLabel: "Budgets and commitments",
    metaTitle: "Production Budgeting Software with Live Actuals | Production Engine",
    title: "A budget that updates itself as the production commits money",
    description:
      "Build budgets from an approved estimate, then track commitments, change orders, purchase orders, overage approvals, and estimated final cost against them.",
    dek:
      "A budget stops being useful the moment it becomes a document. What a production actually needs is a running answer to one question: where will this land.",
    problem:
      "The budget is built once in a spreadsheet, the approved estimate is retyped into it, and from that point the real number lives in someone's head. Estimated final cost is a guess until the last invoice arrives.",
    capabilities: [
      {
        title: "The approved estimate becomes the budget",
        body:
          "An approved client option converts into the project and its initial budget without retyping line totals, so the number the client agreed to is the number the project starts from.",
      },
      {
        title: "Commitments, not just spend",
        body:
          "Purchase orders and vendor commitments are tracked as they are made, which is what separates money already promised from money already paid.",
      },
      {
        title: "Estimated final cost as a live figure",
        body:
          "EFC is computed against commitments and actuals rather than maintained by hand, so the landing number moves when the production moves.",
      },
      {
        title: "Change orders and overage with an approval path",
        body:
          "Change orders get submitted, approved, or rejected, and overage requests move through approval steps instead of a hallway conversation.",
      },
    ],
    proof: [
      "app/api/finance/[projectId]/efc: estimated final cost",
      "app/api/finance/[projectId]/commitments and /actualization",
      "app/api/finance/[projectId]/hot-cost-snapshots and /revenue",
      "app/api/finance/overage-requests/[id]/advance and /resolve",
      "app/api/change-orders/[id]/submit, /approve, /reject",
      "app/api/purchase-orders/[id]/cancel",
      "app/api/estimates/[id]/convert: approved estimate to project budget",
      "app/app/financials/cashflow and /revenue",
    ],
    comparison: [
      {
        dimension: "Budget origin",
        planningTool: "Typed into a template",
        engine: "Converted from the approved client estimate",
      },
      {
        dimension: "Committed money",
        planningTool: "Not tracked",
        engine: "Purchase orders and vendor commitments tracked separately from spend",
      },
      {
        dimension: "Where it lands",
        planningTool: "Known after the last invoice",
        engine: "Estimated final cost computed against commitments and actuals",
      },
      {
        dimension: "Scope change",
        planningTool: "An email",
        engine: "Change orders and overage requests with an approval path",
      },
    ],
    faqs: [
      {
        question: "Do we have to rebuild the budget after the client approves?",
        answer:
          "No. Approving an option converts the estimate into the project and its initial budget, so the approved totals carry over without re-entry.",
      },
      {
        question: "What is EFC?",
        answer:
          "Estimated final cost, meaning where the production is projected to land given what has been committed and actualized so far. It is computed rather than maintained by hand, so it moves with the job.",
      },
      {
        question: "Can we approve overage requests in the app?",
        answer:
          "Yes. Overage requests move through approval steps, and change orders get submitted, approved, or rejected, so scope growth leaves a trail.",
      },
    ],
    related: ["production-estimating-software", "daily-production-report-software", "wrap-and-closeout-software"],
  },
  {
    slug: "production-estimating-software",
    stage: "Money",
    intent: "production estimating software",
    navLabel: "Estimating",
    metaTitle: "Production Estimate Software for Commercial Production | Production Engine", // pragma: allowlist secret
    title: "Turn a brief into an estimate built on your own rate card",
    description:
      "Generate structured production estimates from a brief using your company rate card, present client options, and record approval that creates the project budget.",
    dek:
      "Estimating is where margin is won or lost, and it is usually done fastest and with the least structure of anything a production company does.",
    problem:
      "A brief arrives, a senior producer spends a day in a spreadsheet, and the assumptions behind the number live nowhere. Two weeks later nobody can reconstruct why a line was priced the way it was, or which version the client actually approved.",
    capabilities: [
      {
        title: "Brief to structured line items",
        body:
          "Describe the job and get proposed line items, assumptions, warnings, and a total for each option for a producer to review. The output is a draft to check, not an answer.",
      },
      {
        title: "Priced on your rate card, not a generic average",
        body:
          "Your company's labor and package rates come first. Where your card has no match, the line falls back to a standard rate and says so in its rate basis.",
      },
      {
        title: "Client options that stay attached to the estimate",
        body:
          "Issue options for the client to choose between without disconnecting them from the estimate, so the option they pick and the underlying math are the same thing.",
      },
      {
        title: "Approval that creates the project",
        body:
          "A valid client approval logs the option they picked and creates the project and initial budget together, which removes the retyping step where numbers usually drift.",
      },
      {
        title: "A paper trail you can reconstruct",
        body:
          "Options, line math, and assumptions are saved with the estimate, and a copy is kept each time the client responds, so you can tell later what was approved.",
      },
    ],
    proof: [
      "app/api/estimates: estimate records",
      "app/api/estimates/ai and /ai-panel: AI line-item generation",
      "app/api/estimates/catalog: rate and package catalog",
      "app/api/estimates/public/[token]/respond: client-facing option approval",
      "app/api/estimates/[id]/convert: approval creates project and budget",
      "app/api/estimates/[id]/send, /share, /view-token, /duplicate",
      "app/api/rate-cards: tenant rate card",
    ],
    comparison: [
      {
        dimension: "Rate source",
        planningTool: "A generic template or industry average",
        engine: "Your company rate card, with unmatched lines left visible",
      },
      {
        dimension: "Client presentation",
        planningTool: "Export to PDF and email",
        engine: "A hosted option review that logs the decision",
      },
      {
        dimension: "After approval",
        planningTool: "Retype the approved number into a budget",
        engine: "Approval converts into the project and its initial budget",
      },
      {
        dimension: "Version history",
        planningTool: "Filenames",
        engine: "A saved copy each time the client responds",
      },
    ],
    faqs: [
      {
        question: "Does the software set our prices?",
        answer:
          "No. It proposes structure (line items, assumptions, and warnings) against your rate card. The producer reviews and decides. Where the rate card has no match, the gap is shown rather than filled with an invented number.",
      },
      {
        question: "Can we present more than one option?",
        answer:
          "Yes. Options are issued to the client and stay attached to the estimate, so choosing one shows which version was approved.",
      },
      {
        question: "What happens when the client approves?",
        answer:
          "The option they picked is logged and the project and its initial budget are created from it, so the approved totals are not retyped.",
      },
    ],
    related: ["production-budgeting-software", "client-portal-software", "production-payroll-software"],
  },
  {
    slug: "production-payroll-software",
    stage: "Money",
    intent: "production payroll software",
    navLabel: "Payroll and vendor invoices",
    metaTitle: "Production Payroll and Crew Payment Software | Production Engine",
    title: "Get the crew paid and payroll closed without a side spreadsheet",
    description:
      "Run crew invoicing, payroll closeouts, vendor invoices, and purchase orders from the job, with crew and vendors already on it.",
    dek:
      "Payroll is where you find out whether the job's numbers were real. When crew invoices, payroll, and vendor bills sit in three places, nobody can say what has been paid.",
    problem:
      "Crew invoices arrive by email, the payroll company keeps its own totals, and vendor bills sit in someone's inbox. The margin stays a guess until all three are chased down.",
    capabilities: [
      {
        title: "Crew invoices the crew confirms",
        body:
          "Each crew invoice is tied to the crew member, the producer fills in the pay summary, and the crew member confirms it and says how to be paid.",
      },
      {
        title: "Payroll closeouts at wrap",
        body:
          "Closing out payroll is a step in wrap with its own status, not a task someone has to remember to do.",
      },
      {
        title: "Vendor invoices, quotes, and commitments",
        body:
          "Vendor quotes, commitments, and invoices are kept as separate entries, which is what lets committed money be told apart from invoiced money.",
      },
      {
        title: "Accounting handoff",
        body:
          "A QuickBooks reconciliation screen lets you compare what production has against what accounting has, instead of assuming they match.",
      },
    ],
    proof: [
      "app/app/financials/payroll: payroll surface",
      "app/api/crew-invoices: crew invoicing",
      "app/api/wrap/payroll-closeouts: payroll close at wrap",
      "app/api/vendor-invoices, /vendor-quotes, /vendor-commitments",
      "app/app/financials/qb-reconcile: QuickBooks reconciliation",
      "app/app/financials/procurement and /invoices",
      "app/w9: contractor tax detail capture",
    ],
    comparison: [
      {
        dimension: "Crew invoices",
        planningTool: "Handled outside the tool",
        engine: "The crew member confirms it and says how to be paid",
      },
      {
        dimension: "Vendor money",
        planningTool: "Not tracked",
        engine: "Quotes, commitments, and invoices kept separate",
      },
      {
        dimension: "Accounting",
        planningTool: "Export and hope",
        engine: "A reconciliation screen against QuickBooks",
      },
    ],
    faqs: [
      {
        question: "Does this replace our accountant?",
        answer:
          "No. It makes the handoff easy to check. Client and crew invoices go to QuickBooks from here, and a reconciliation screen lets you compare the two instead of retyping anything.",
      },
      {
        question: "Do you collect contractor tax information?",
        answer:
          "There is a W-9 screen, so the paperwork required to pay a contractor is collected on the job rather than chased down separately.",
      },
    ],
    related: ["crew-management-software", "production-budgeting-software", "wrap-and-closeout-software"],
  },
  {
    slug: "wrap-and-closeout-software",
    stage: "Money",
    intent: "production wrap and closeout software",
    navLabel: "Wrap and closeout",
    metaTitle: "Production Wrap, Actualization and Closeout Software | Production Engine",
    title: "Close the job on real numbers instead of closing the file",
    description:
      "Run wrap as tracked steps: actuals, vendor and payroll closeouts, billing readiness, collections and aging, archive checks, and a close step.",
    dek:
      "Most production tools stop at wrap. But wrap is where the margin is actually decided, where invoices are still unsent, and where the lesson from the job gets written down or lost.",
    problem:
      "The shoot ends, the team moves to the next job, and closeout becomes whatever anyone remembers to chase. Invoices go out late, vendor balances linger, and the company never learns what the job really made.",
    capabilities: [
      {
        title: "Actuals against the budget",
        body:
          "Wrap has a step for matching actuals to the budget, which is what turns a projected margin into a known one.",
      },
      {
        title: "A real check before you invoice",
        body:
          "Production Engine works out whether a job is ready to invoice, and you can run the check again, so it isn't a judgment call made under time pressure.",
      },
      {
        title: "Vendor and payroll closeouts",
        body:
          "Each closeout has its own status, so an open vendor balance is visible instead of discovered later.",
      },
      {
        title: "Collections and aging",
        body:
          "What the client owes, and how long they've owed it, is tracked against the closed job. That's the difference between having invoiced and having been paid.",
      },
      {
        title: "Archive, checked",
        body:
          "You can verify the archive, so the deliverable and where it's stored are confirmed, not assumed.",
      },
      {
        title: "Lessons before the team forgets",
        body:
          "What the job taught you gets written down on the project while it's fresh, which is the only way a company's estimates get better over time.",
      },
    ],
    proof: [
      "app/app/wrap/actualization, /billing, /closeouts, /collections, /issues",
      "app/api/wrap/billing-readiness and /billing-readiness/check",
      "app/api/wrap/vendor-closeouts and /payroll-closeouts",
      "app/api/wrap/collections and /collections/aging",
      "app/api/wrap/archive-records and /archive-records/[id]/verify",
      "app/api/wrap/learning-capture/[projectId]",
      "app/api/wrap/open-issues and /packets",
      "app/api/wrap/projects/[id]/close and /reopen",
    ],
    comparison: [
      {
        dimension: "Scope of the tool",
        planningTool: "Ends at the shoot",
        engine: "Runs through actuals, billing, collections, and archive",
      },
      {
        dimension: "Margin",
        planningTool: "Calculated later in a spreadsheet",
        engine: "Actuals matched to the budget as a wrap step",
      },
      {
        dimension: "Getting paid",
        planningTool: "Outside the system",
        engine: "Billing readiness, collections, and aging",
      },
      {
        dimension: "What the job taught you",
        planningTool: "None",
        engine: "Lessons written down on the project",
      },
    ],
    faqs: [
      {
        question: "What does billing readiness check?",
        answer:
          "Whether the project is really ready to invoice. The check is worked out from the job itself and you can rerun it, so the call rests on the job, not on someone's memory.",
      },
      {
        question: "Can a closed project be reopened?",
        answer:
          "Yes. Closing and reopening are both actions you take on purpose, because late vendor invoices and adjustments happen on real jobs.",
      },
    ],
    related: ["production-budgeting-software", "production-payroll-software", "daily-production-report-software"],
  },

  // ── CLIENT ──────────────────────────────────────────────────────────────
  {
    slug: "client-portal-software",
    stage: "Client",
    intent: "client portal for video production",
    navLabel: "Client portal",
    metaTitle: "Client Portal Software for Production Companies | Production Engine",
    title: "Give the client one place to look instead of a thread to search",
    description:
      "A branded client portal for approvals, tasks, files, assets, screening links, and notifications. Clients never need a seat in your workspace.",
    dek:
      "Clients don't want to log in to your production system. They want to know what's waiting on them, and to find the file you sent three weeks ago.",
    problem:
      "Approvals live in email, files live in a drive link that expired, and the client's last question was answered in a thread nobody can find. Every status request costs a producer twenty minutes.",
    capabilities: [
      {
        title: "Approvals saved on the estimate",
        body:
          "Clients review estimate options from a link and approve one there, so the approval lives on the estimate, not in a sentence buried in an email.",
      },
      {
        title: "Files that stay reachable",
        body:
          "Deliverables and assets download through the portal's own links, so they don't die with a drive link and access doesn't stay open by accident.",
      },
      {
        title: "Tasks the client can actually see",
        body:
          "The client sees what's waiting on them, which is most of what a status email is for.",
      },
      {
        title: "Screening links for cuts",
        body:
          "Cuts go to the client through the portal instead of a separate video tool with its own access list.",
      },
      {
        title: "Clients don't need a seat",
        body:
          "The portal is separate from your workspace, so a client never needs a seat in it to weigh in.",
      },
    ],
    proof: [
      "app/portal and app/api/portal: client-facing surface",
      "app/api/portal/login, /access, /me: separate client access path",
      "app/api/portal/projects/[projectId]/tasks, /files, /assets",
      "app/api/portal/projects/[projectId]/screening: review cuts",
      "app/api/portal/projects/[projectId]/notifications",
      "app/api/portal/download/[token] and [token]/file",
      "app/api/estimates/public/[token]/respond: client option approval",
    ],
    comparison: [
      {
        dimension: "Client access",
        planningTool: "A seat in your workspace, or nothing",
        engine: "The portal, with no seat in your workspace",
      },
      {
        dimension: "Approval record",
        planningTool: "An email reply",
        engine: "The approval saved on the estimate",
      },
      {
        dimension: "File links",
        planningTool: "Third-party links that expire",
        engine: "Downloads served from the project through the portal",
      },
    ],
    faqs: [
      {
        question: "Do clients need an account in our workspace?",
        answer:
          "No. The portal is separate from your workspace, so clients weigh in without taking a seat or seeing your internal production detail.",
      },
      {
        question: "Can clients approve estimates through it?",
        answer:
          "Yes. They review the options from a link and their answer is saved on the estimate. Approving one is what creates the project budget.",
      },
    ],
    related: ["production-estimating-software", "wrap-and-closeout-software", "call-sheet-software"],
  },
];

export const featurePageBySlug = new Map(
  featurePages.map((page) => [page.slug, page]),
);

export function getFeaturePage(slug: string): FeaturePage | undefined {
  return featurePageBySlug.get(slug);
}

export function getRelatedFeaturePages(page: FeaturePage): FeaturePage[] {
  return page.related
    .map((slug) => featurePageBySlug.get(slug))
    .filter((related): related is FeaturePage => Boolean(related));
}

export function featurePath(slug: string): string {
  return `${FEATURE_BASE_PATH}/${slug}`;
}

export function featureCanonical(slug: string): string {
  return `https://production-engine.com${featurePath(slug)}`;
}

export const FEATURE_STAGES: readonly FeatureStage[] = [
  "Plan",
  "Shoot",
  "Money",
  "Client",
] as const;

export const FEATURE_STAGE_BLURB: Record<FeatureStage, string> = {
  Plan: "Everything that has to be true before the truck rolls.",
  Shoot: "What the day actually cost, captured while the day is still running.",
  Money: "Bid, budget, commit, pay, match actuals, collect, close.",
  Client: "What your client sees, kept apart from what your team works in.",
};

export function featurePagesByStage(stage: FeatureStage): FeaturePage[] {
  return featurePages.filter((page) => page.stage === stage);
}

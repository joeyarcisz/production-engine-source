import { z } from "zod";

import { navTrailFor } from "./app-nav";
import { formatAdminDate } from "./dates";
import { formatCents } from "./money";
import { EXAMPLE_REMOVAL_HREF, exampleProjectHref } from "./example-project";
import {
  decidePathAccess,
  holdsWorkspaceAdmin,
  type AppSection,
} from "./section-permissions";

/**
 * Bumped from 1 when Getting Started stopped being a checklist.
 *
 * Version 1 shipped ten cards in three buckets. It could tell a producer what
 * to tick, and it could not tell them what this software IS: a job travels
 * brief, estimate, project, pre-pro, shoot, wrap, invoice, and nothing on the
 * page said so. Version 2 renders that sequence and lets the checklist shrink
 * to the errands it always was.
 *
 * `normalizeStoredOnboardingProgress` rewrites the version on every read and
 * drops step ids it no longer knows, so a stored row from version 1 needs no
 * migration and cannot resurrect a retired step.
 */
export const ONBOARDING_VERSION = 2;

/**
 * Steps a person completes by SAYING SO, because no database row proves it.
 *
 * `workspace` joined this list in version 2. See STEP_DEFINITIONS for why the
 * automatic version of that step was reporting a confirmation nobody performed.
 */
export const MANUAL_ONBOARDING_STEP_IDS = ["workspace", "guided_example"] as const;

/**
 * Persisted rate-source disclosure. This is intentionally not a visible
 * checklist step: it authorizes baseline-priced generation for one user and
 * must survive normal onboarding dismissal/restart behavior.
 */
export const MARKET_BASELINE_ACKNOWLEDGEMENT = "market_baseline" as const;
const STORED_ONBOARDING_ACKNOWLEDGEMENT_IDS = [
  ...MANUAL_ONBOARDING_STEP_IDS,
  MARKET_BASELINE_ACKNOWLEDGEMENT,
] as const;

export type ManualOnboardingStepId =
  (typeof MANUAL_ONBOARDING_STEP_IDS)[number];
export type OnboardingRole = "OWNER" | "ADMIN" | "MEMBER" | "FIELD_PRODUCER";
export type OnboardingStepId =
  | "workspace"
  | "first_brief"
  | "first_estimate"
  | "contact"
  | "rate_catalog"
  | "team"
  | "integrations"
  | "guided_example";

/**
 * The stages a commercial job actually travels through in this product.
 *
 * Verified against the routes and the write paths, not against a diagram:
 *
 *   brief     POST /api/scope-engine/briefs        -> Brief
 *   estimate  POST /api/app/estimates/ai, /api/estimates -> Estimate
 *   project   POST /api/estimates/[id]/convert     -> Estimate.ACCEPTED + Project
 *   pre_pro   POST /api/production/callsheets      -> CallSheet
 *   shoot     POST /api/production/schedule        -> ScheduleDay
 *   wrap      POST /api/wrap/packets               -> WrapPacket
 *   money     POST /api/production/projects/[id]/invoices -> ClientInvoice
 *
 * Two deliberate departures from the obvious eight-box drawing:
 *
 * AWARD IS NOT A STAGE. There is no award page and no award record. Accepting
 * an estimate is what creates the project (`convert/route.ts` sets
 * `status: "ACCEPTED"` and creates the Project in one transaction), so award is
 * the EDGE between estimate and project, and it is drawn as one. Giving it a
 * box would have invented a destination a producer could not visit.
 *
 * POST IS NOT A STAGE HERE. `ProjectPhase` carries a `post` value, but no route
 * owns post and no model counts it, so a post box could only ever read "nothing
 * yet" forever. A stage with no write path is a lie with a link on it.
 */
export type OnboardingStageId =
  | "brief"
  | "estimate"
  | "project"
  | "pre_pro"
  | "shoot"
  | "wrap"
  | "money";

/**
 * WHERE EACH NUMBER ON THIS PAGE ACTUALLY LIVES IN THE PRODUCT.
 *
 * lib/section-permissions.ts declares /app/getting-started ungated, with the
 * reason "shows only what the viewer can already reach". This table is what
 * makes that sentence true for the COUNTS; `canOpen` below does it for the
 * links. Before both existed the page read the whole workspace: a member
 * granted nothing still learned how many estimates had been written, how many
 * projects were open, and how many invoices had gone out.
 *
 * An AREA is one body of records plus the URL a producer opens to read them.
 * The section comes from that URL through `decidePathAccess`, exactly as
 * `filterAppNav` derives a nav row's section from its href, rather than being
 * annotated with a section key here. That is what keeps the page from becoming
 * a second authority: a URL that changes section changes this page's answer
 * with it, and no key typed here can disagree with the gate.
 *
 * The mapping is by WHERE THE ROWS ARE READ, not by what writes them, because
 * the question is what the viewer could already have seen for themselves. Call
 * sheets are the one that looks surprising: the Pre-pro stage counts them, but
 * /app/pre-pro holds bookings, holds, permits, COIs and travel, and a call
 * sheet is only ever opened from inside a project. So the count is `production`
 * and a pre-pro coordinator sees the stage, its doors, and no number.
 */
export const ONBOARDING_DATA_AREAS = {
  /** Brief rows, listed on the pipeline. */
  briefs: "/app/project-engine",
  /** Estimates, accepted estimates, and the rates they are priced on. */
  estimates: "/app/estimates",
  /** People. */
  contacts: "/app/people",
  /** Projects, call sheets, shoot days, and the guided example project. */
  production: "/app/production/projects",
  /** Wrap packets. */
  wrap: "/app/wrap",
  /** Client invoices and project budgets. */
  money: "/app/financials",
  /** What signup filled in, the member list, and enabled integrations. */
  workspace: "/app/system/workspace",
} as const;

export type OnboardingDataArea = keyof typeof ONBOARDING_DATA_AREAS;

export interface OnboardingVisibility {
  /** True where the viewer can open the surface those records live on. */
  areas: Record<OnboardingDataArea, boolean>;
  /**
   * The same predicate `filterAppNav` uses for the sidebar, so a link on this
   * page and a row in the menu can never answer the question differently.
   */
  canOpen: (href: string) => boolean;
}

/**
 * What this viewer is entitled to see on Getting Started.
 *
 * Called TWICE per snapshot, by design: lib/onboarding.ts calls it to decide
 * which counts to QUERY, and `buildOnboardingSnapshot` calls it to decide what
 * to EMIT. It is a pure function of (role, grants), so the two answers are the
 * same answer and a count that was never read can never be printed as zero.
 *
 * ABSENT GRANTS MEAN NO GRANTS. `heldSections` is optional because callers that
 * build a context by hand may not carry it, and the fail-closed reading is the
 * only safe one.
 *
 * The ROLE travels with the grants rather than being resolved into them here.
 * `decidePathAccess` takes a `MembershipAuthority` and applies the OWNER/ADMIN
 * bypass itself, so an owner never depends on a grant row existing, and the
 * admin-only pages ADMIN_PATHS names are refused to a member who was granted
 * their section. Substituting "every section" for an owner would have answered
 * only the first of those and quietly got the second wrong: a member holding
 * `system` can open Plan & Billing and not Sessions, and this page lists both.
 */
export function onboardingVisibility(
  role: OnboardingRole,
  heldSections?: readonly AppSection[] | null,
): OnboardingVisibility {
  const authority = { role, sections: heldSections ?? [] };
  const canOpen = (href: string) => decidePathAccess(href, authority).allow;
  const areas = {} as Record<OnboardingDataArea, boolean>;
  for (const key of Object.keys(ONBOARDING_DATA_AREAS) as OnboardingDataArea[]) {
    areas[key] = canOpen(ONBOARDING_DATA_AREAS[key]);
  }
  return { areas, canOpen };
}

export interface OnboardingSignals {
  workspaceConfigured: boolean;
  briefCount: number;
  estimateCount: number;
  /**
   * Estimates the client said yes to. This is the award, and it is the count
   * that proves a workspace understands the hinge in the middle of the map.
   */
  acceptedEstimateCount: number;
  personCount: number;
  projectCount: number;
  callSheetCount: number;
  shootDayCount: number;
  wrapPacketCount: number;
  invoiceCount: number;
  /**
   * Projects that actually carry a budget. Counted separately from projects
   * because only the estimate-conversion path seeds one; a project created by
   * hand has none, and the map must not claim a budget that is not there.
   */
  projectBudgetCount: number;
  activeMemberCount: number;
  /**
   * Rates the workspace has actually PRICED, across the rate catalog and its
   * rate cards. Placeholder rows carrying no amount are excluded on purpose;
   * lib/rate-catalog-status.ts owns the test and explains why.
   */
  rateEntryCount: number;
  /**
   * Rates on the ONE rate card the AI estimator's prompt actually renders.
   *
   * Deliberately separate from rateEntryCount, because the two answer
   * different questions and a workspace can score above zero on the first
   * while this is still zero. Pricing the rate catalog writes CatalogItem;
   * the prompt reads the priced rows of the default RateCard and nothing
   * else. lib/rate-cards.ts owns the definition and every surface that makes
   * a claim about what a price was built on reads it from there.
   */
  estimatorRateCardCount: number;
  /** The configured market named in the baseline acknowledgement. */
  homeMarket?: string;
  /** Derived from this user's persisted onboarding acknowledgement. */
  marketBaselineAcknowledged?: boolean;
  enabledIntegrationCount: number;
  exampleProjectId: string | null;
  /**
   * WHAT SIGNUP WROTE IN THE OWNER'S NAME, FOR THE ARRIVAL NOTE.
   *
   * These four are optional, unlike every count above, because they answer a
   * different question. The counts are always answerable: zero is a real
   * answer. A tenant identity is not: a workspace whose TenantConfig row is
   * missing has no company name, a workspace that was provisioned rather than
   * signed up for has no trial, and the callers that build signals by hand to
   * assert something about the pipeline map have no business inventing either.
   * Absent means "say nothing", which is what `buildArrival` does with them.
   */
  companyName?: string;
  /** TenantConfig.documentNumberPrefix, derived at signup from the name. */
  documentNumberPrefix?: string;
  /** Tenant.status. The arrival names a trial only when this is TRIALING. */
  tenantStatus?: string;
  /** Existing tenant write gate, without exposing billing details to restricted members. */
  workspaceWritable?: boolean;
  /** Tenant.trialEndsAt as an ISO string, or null when there is no trial. */
  trialEndsAt?: string | null;
  /**
   * The specific records the next step can name. Optional for the same reason
   * as the identity fields above: a signals object built by hand has none, and
   * absent means the step falls back to the counts.
   */
  focus?: OnboardingFocus;
}

/** An estimate the next step can name, already stripped to what it prints. */
export interface OnboardingFocusEstimate {
  id: string;
  /** Null on a row written before numbering, which the sentence then omits. */
  estimateNumber: string | null;
  title: string;
  /** Null for the Unassigned placeholder client, which is nobody to name. */
  clientName: string | null;
  totalCents: number;
  /** Whole days since the date the step is about. Read by the caller's clock. */
  daysAgo: number;
}

/** A project the next step can name. */
export interface OnboardingFocusProject {
  id: string;
  name: string;
  /** Written out already, so the page never formats a date twice. */
  startsOn: string | null;
  /** Whole days until the first shoot day, or null when none is set. */
  daysUntil: number | null;
}

/**
 * WHICH RECORD IS WAITING, NOT HOW MANY.
 *
 * The counts can say "1 estimate is saved and none has been accepted", which
 * is true and gives a producer nothing to do with it. These name the one row
 * the next step is about, so the action opens that row, not a list.
 *
 * Every field is read only where the viewer can open the records behind it
 * (lib/onboarding.ts), and the example project never appears: a step that
 * says "send the example's estimate" is the same lie the counts had to shed.
 * Each field is null when nothing qualifies, and the windows that decide
 * "qualifies" live in the query, beside the clock that measures them.
 */
export interface OnboardingFocus {
  /** A client answered an estimate and nobody here has read the answer. */
  clientReply: OnboardingFocusEstimate | null;
  /** The most recently edited priced draft, touched in the last two weeks. */
  draftToSend: OnboardingFocusEstimate | null;
  /** The sent estimate waiting longest for an answer, five to thirty days. */
  awaitingAnswer: OnboardingFocusEstimate | null;
  /** The soonest open project with no call sheet, shooting within three weeks. */
  sheetlessProject: OnboardingFocusProject | null;
  /** A wrapped or complete project with no client invoice. */
  uninvoicedProject: OnboardingFocusProject | null;
}

export interface StoredOnboardingProgress {
  version: number;
  completedSteps: string[];
  dismissedAt: string | null;
}

export interface OnboardingStep {
  id: OnboardingStepId;
  stage: "activation" | "setup" | "training";
  title: string;
  description: string;
  href: string;
  actionLabel: string;
  complete: boolean;
  status: "complete" | "current" | "not_started";
  source: "workspace" | "manual";
  /**
   * What this workspace holds for the step right now, in words. Null when the
   * step has no count behind it. Lets the errand list state a fact instead of
   * a bare "Not started".
   */
  detail: string | null;
}

/** How work arrives at a stage, and whether this workspace has done it yet. */
export interface OnboardingStageEntry {
  /** The rule, always true, that teaches how the two stages connect. */
  rule: string;
  /** Live proof this workspace has already made the move, or null. */
  evidence: string | null;
}

/**
 * One route into a stage.
 *
 * Two stages have more than one, and in both cases the doors are not
 * interchangeable, which is what a producer could not tell:
 *
 * BRIEF has three: the Estimator, the Scope read, and New Intake. All three
 * write a Brief. The map's dominant action sent people to the first, the stage
 * link offered the third, and the second was reachable only from a link inside
 * the first, with nothing anywhere saying they were three doors into one room.
 *
 * The Brief doors carry a second load the Shoot doors do not. Two of them
 * answer in DIFFERENT VOCABULARIES, Minimum/Right/Premium against
 * Low/Base/High, and those are not the same three numbers: the estimator
 * prices three separate scopes, while the scope read prices one scope and puts
 * a fixed band around it (lib/intake/scope-read.ts, 85% and 125%). A producer
 * had no way to learn that from the product. `does` is where it gets said.
 *
 * SHOOT has Projects and the Calendar. Only one of them can create a shoot day.
 * The stage used to link the Calendar alone, which is a page a new workspace
 * can reach and then do nothing on, because ScheduleDay is written from
 * /app/production/projects/[id]/schedule/new and nowhere else.
 */
export interface OnboardingStageDoor {
  href: string;
  /** The link's own words. */
  label: string;
  /**
   * What this door does that the others do not.
   *
   * Kept as short as the choice allows, which for the Brief stage is longer
   * than one sentence: two of its doors hand back differently-shaped answers
   * under different names, and a producer who is not told so reads the two as
   * the same three numbers.
   */
  does: string;
  /** Where it sits in the sidebar. Null when the menu has no row for it. */
  menuTrail: string[] | null;
}

export interface OnboardingPipelineStage {
  id: OnboardingStageId;
  /** What a producer calls this part of a job. */
  name: string;
  /** What lives here, in the producer's nouns. */
  holds: string;
  href: string;
  linkLabel: string;
  /**
   * Every way in, primary first. Always at least one, and `href`/`linkLabel`
   * mirror `doors[0]` so a reader of the older shape sees the same primary.
   *
   * When there is one door the surface renders it as a plain link, exactly as
   * before. `does` is only worth a producer's attention when there is a choice
   * to make.
   */
  doors: OnboardingStageDoor[];
  /**
   * The primary door's sidebar path, read from lib/app-nav.ts.
   *
   * This is the fix for the map and the menu being two vocabularies. The map
   * says Project; the sidebar has a Bids group (once Project Engine) AND a Projects group,
   * with Estimates filed inside the first. Rather than rename a nav section
   * that people already navigate by memory, every stage now prints the path to
   * itself, and prints it from the nav source rather than from a string typed
   * here. A stage the menu cannot reach resolves to null, and
   * tests/platform/onboarding-nav-reachability.test.ts fails on it.
   */
  menuTrail: string[] | null;
  /**
   * Real rows this workspace holds here, with the guided example excluded, or
   * NULL when the viewer is not entitled to the number.
   *
   * Null is not zero and the surface must not render it as one. A stage is
   * drawn whenever the viewer can open one of its doors, which is what makes
   * this page worth having for a restricted member; the count is a separate
   * question, answered by whether they can open the surface those rows are
   * read on. A pre-pro coordinator gets the Pre-pro stage and no call-sheet
   * total. See ONBOARDING_DATA_AREAS.
   */
  count: number | null;
  /** The count's own noun, so the number never floats without a unit. */
  unit: { one: string; many: string };
  /** True once this workspace holds anything here. Never true of a null count. */
  reached: boolean;
  /** The one stage the next action points at. At most one is true. */
  current: boolean;
  /** Null on the first stage; every later stage states how work gets in. */
  entry: OnboardingStageEntry | null;
}

/**
 * The one thing worth doing next, and the reason it is next.
 *
 * `tone` exists so a six-month-old workspace is not handed an invented chore.
 * At `steady` this is orientation, and the surface renders it quietly.
 */
export interface OnboardingNextAction {
  /**
   * The stage this points at, or null when it points off the map.
   *
   * Null happens in exactly one state: a membership that holds none of the
   * sections the sequence runs through, so there is no stage to mark. The
   * action still exists and still goes somewhere the viewer can open, because
   * an empty screen that explains itself beats an empty screen.
   */
  stageId: OnboardingStageId | null;
  headline: string;
  reason: string;
  /**
   * A condition the producer should know about BEFORE taking this action,
   * rather than discovering it on the far side of the click.
   *
   * The page can otherwise contradict itself: the Estimate stage says paths are
   * priced "off your rate catalog", the setup list says "No rate carries an
   * amount yet", and the dominant action sends you to the estimator anyway.
   * Three true statements that do not add up unless you already know the
   * estimator falls back to market baselines. The estimator itself says so
   * plainly once you arrive, but arriving is too late to be a choice.
   *
   * Null when there is nothing to warn about, which is the normal case.
   */
  caveat: string | null;
  label: string;
  href: string;
  tone: "start" | "continue" | "steady";
  /**
   * The production lesson behind this step, in one sentence: why a working
   * producer does this now. Null when the step is orientation, or when it
   * points off the map. Kept apart from `reason` so the reason can stay a
   * statement about THIS workspace and the lesson a statement about the trade.
   */
  lesson?: string | null;
  /**
   * One line about the record this step names, printed under the headline.
   * Null on the count-based steps, whose `reason` is orientation prose the
   * one-screen hub deliberately does not print (#624). A fact about a row the
   * producer made is different: it is the reason they would click.
   */
  fact?: string | null;
}

/** The finished job a producer can read instead of starting their own. */
export interface OnboardingWorkedExample {
  present: boolean;
  /**
   * The ANNOTATED INDEX at .../[id]/guide, not the project itself.
   *
   * The button here used to read "Open the finished job", which named neither
   * of the two things it could have been. What it opens is a page of stops:
   * each one names a tool, says what the example already holds there, and
   * gives one small thing to try, with a link through to the real page. Its own
   * heading is "Learn Projects by running one". A producer clicking a button
   * called "the finished job" and landing on a reading list has been told
   * something untrue about their own workspace.
   */
  href: string;
  /**
   * The example project's own pages, with no annotations, reached the way any
   * other project is. Offered next to the walkthrough because a producer who
   * already knows what they are looking at should not have to go through a
   * tour to see the records.
   */
  projectHref: string;
  /**
   * Where the fiction gets deleted, so nobody feels stuck with it, or null
   * when that screen is not the viewer's to open. Removal lives in workspace
   * settings, which is a different section from the project the example is.
   */
  removalHref: string | null;
}

/**
 * The workspace saying out loud what signup just created in somebody's name.
 *
 * THE DEFECT THIS CLOSES. A person clicked "Confirm and open workspace" and the
 * software created a company, started a 14-day trial, and dropped a complete
 * fictional job into their records, then rendered a page whose first words were
 * "Do this next". Nothing anywhere acknowledged that any of it had happened.
 * The producer's first minute was a chore handed to a stranger.
 *
 * IT IS AN ACKNOWLEDGMENT, NOT A CELEBRATION, and it is four facts:
 *
 *   1. This workspace exists, it is called this, and it is yours.
 *   2. It is a trial, and here is the day it ends. A real date, not a counter.
 *   3. A finished job in here is fiction. Said BEFORE they walk to Contacts or
 *      Money and meet a stranger's records with no warning. The hub explains
 *      the example properly further down; this is the one-line heads-up.
 *   4. Client paperwork will carry this document prefix, which the product
 *      derived from the company name and nobody chose. It is the one setup
 *      value with an irreversible client-facing consequence, and it sits below
 *      the fold in a list called Workspace setup.
 *
 * IT RETIRES ITSELF. Null once the workspace is activated or the hub is
 * dismissed, which is why there is no dismiss control: a thing that stops
 * appearing on its own needs nobody's permission to go.
 */
export interface OnboardingArrival {
  /** The company name signup recorded. Never blank; a blank one yields null. */
  companyName: string;
  /** True only while the tenant is on a self-serve trial. */
  trialing: boolean;
  /**
   * The last day of the trial, already written out, or null when the tenant
   * carries no end date.
   *
   * Formatted HERE rather than in the browser. The hub is a client component
   * that also renders on the server, and a date formatted twice in two time
   * zones is a hydration mismatch on the first screen a customer ever sees.
   */
  trialEndsOn: string | null;
  /**
   * The four characters signup took off the front of the company name. They
   * print on every estimate and invoice number that leaves the building, they
   * are not applied retroactively, and the producer has never seen them.
   */
  documentNumberPrefix: string;
  /** Where the prefix is changed. */
  settingsHref: string;
}

export interface OnboardingSnapshot {
  version: number;
  role: OnboardingRole;
  activated: boolean;
  activationStepId: "first_estimate";
  dismissed: boolean;
  estimatorRateSource: {
    homeMarket: string | null;
    source: "rate_card" | "market_baseline" | null;
    choiceRequired: boolean;
  };
  /**
   * Every number the page could print, with NULL where the viewer is not
   * entitled to it.
   *
   * This object is served verbatim by /api/app/onboarding, so hiding a count in
   * the component would not have hidden it: the leak was the payload. Null here
   * is backed by a query that was never run: see lib/onboarding.ts.
   */
  counts: {
    briefs: number | null;
    estimates: number | null;
    acceptedEstimates: number | null;
    people: number | null;
    projects: number | null;
    callSheets: number | null;
    shootDays: number | null;
    wrapPackets: number | null;
    invoices: number | null;
    projectBudgets: number | null;
    activeMembers: number | null;
    rateEntries: number | null;
    enabledIntegrations: number | null;
  };
  progress: {
    completed: number;
    total: number;
    percent: number;
    activationCompleted: number;
    activationTotal: number;
    label: string;
  };
  stages: OnboardingPipelineStage[];
  /**
   * The first-visit acknowledgment, or null once this workspace is no longer
   * new. Null is the whole retirement mechanism: the surface renders what is
   * here and never decides for itself when a workspace has stopped arriving.
   */
  arrival: OnboardingArrival | null;
  nextAction: OnboardingNextAction;
  /**
   * True while the workspace is still on its way to its first real project
   * and has something to do. The app shell reads it to carry `nextAction` as a
   * single in-flow line on every page; false retires that line everywhere.
   */
  journeyActive: boolean;
  /**
   * Which of the do-it-here helpers this viewer may run, asked of the same
   * gate as the routes they write through, so a helper is never drawn for a
   * write that would come back 403.
   */
  quickSetup: {
    /** Set a day rate and kit fee on the estimator's rate card, inline. */
    rates: boolean;
    /** Paste a client list into the client importer, inline. */
    clients: boolean;
  };
  directProjectAction: { label: string; href: string; reason: string } | null;
  workedExample: OnboardingWorkedExample;
  steps: OnboardingStep[];
}

const StepSchema = z.enum(MANUAL_ONBOARDING_STEP_IDS);

export const OnboardingMutationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("complete_step"), stepId: StepSchema }).strict(),
  z.object({ action: z.literal("acknowledge_market_baseline") }).strict(),
  z.object({ action: z.literal("dismiss_onboarding") }).strict(),
  z.object({ action: z.literal("restart_onboarding") }).strict(),
]);

export type OnboardingMutation = z.infer<typeof OnboardingMutationSchema>;

type StepDefinition = Omit<OnboardingStep, "complete" | "status" | "detail"> & {
  ownerOnly?: boolean;
  completeWhen: (signals: OnboardingSignals, manual: Set<string>) => boolean;
  /**
   * Takes `manual` as well as `signals` because a step whose truth is partly a
   * person's assertion has to be able to say so. Without it the workspace step
   * kept reading "Nobody has read them yet" after somebody had.
   */
  detail?: (signals: OnboardingSignals, manual: Set<string>) => string | null;
};

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

const STEP_DEFINITIONS: StepDefinition[] = [
  {
    id: "first_brief",
    stage: "activation",
    title: "Bring in a real brief",
    description:
      "Use the job in front of you. Paste the brief, upload it, or describe the scope directly in the estimator.",
    href: "/app/project-engine/new",
    actionLabel: "Open New Job",
    source: "workspace",
    completeWhen: (signals) => signals.briefCount > 0,
    detail: (signals) =>
      signals.briefCount > 0 ? plural(signals.briefCount, "brief", "briefs") : null,
  },
  {
    id: "first_estimate",
    stage: "activation",
    title: "Generate the first estimate",
    description:
      "Production Engine prices three workable paths on your rate catalog and saves the result to the workspace.",
    href: "/app/estimator",
    actionLabel: "Generate your first estimate",
    source: "workspace",
    completeWhen: (signals) => signals.estimateCount > 0,
    detail: (signals) =>
      signals.estimateCount > 0
        ? plural(signals.estimateCount, "estimate", "estimates")
        : null,
  },
  {
    /**
     * WHY THIS STEP NOW NEEDS A CLICK.
     *
     * It used to complete on `workspaceConfigured` alone, which is true when
     * companyName, homeMarket and documentNumberPrefix are non-empty. Signup
     * writes all three. So a workspace that had existed for four seconds
     * reported "Confirm the workspace: COMPLETE" on the first screen its owner
     * ever saw, and nobody had confirmed anything.
     *
     * That is the defect lib/onboarding.ts already fixed twice, for the fixture
     * contact count and for the rate catalog: A ROW THAT EXISTS IS NOT A
     * DECISION THE CUSTOMER MADE. The values here are worse than a seeded row,
     * because they are guesses the product made on the owner's behalf and they
     * are printed on client-facing PDFs.
     *
     * The alternative was to rename the step to describe what actually
     * happened. Rejected: an honest label with no action leaves the real
     * failure in place, which is a first estimate leaving the building under
     * the wrong company name or document prefix. The completion rule is now
     * BOTH halves, the fields must be filled AND an owner must say they read
     * them, and the copy states that signup filled them in so the click is an
     * informed one rather than a reflex.
     */
    id: "workspace",
    stage: "setup",
    title: "Check what signup filled in",
    description:
      "Signup guessed your company name, home market, and document prefix. They print on every estimate and call sheet that leaves here, so read them once and say they are right.",
    href: "/app/system/workspace",
    actionLabel: "Open workspace settings",
    source: "manual",
    ownerOnly: true,
    completeWhen: (signals, manual) =>
      signals.workspaceConfigured && manual.has("workspace"),
    detail: (signals, manual) => {
      if (!signals.workspaceConfigured) return "One or more fields are empty.";
      return manual.has("workspace")
        ? "Read and confirmed."
        : "Signup filled these in. Nobody has read them yet.";
    },
  },
  {
    id: "rate_catalog",
    stage: "setup",
    title: "Verify the rate catalog",
    description:
      "Confirm the rates and units your company actually uses before relying on generated estimate totals.",
    href: "/app/estimates/catalog",
    actionLabel: "Review rates",
    source: "workspace",
    ownerOnly: true,
    completeWhen: (signals) => signals.rateEntryCount > 0,
    detail: (signals) =>
      signals.rateEntryCount > 0
        ? plural(signals.rateEntryCount, "priced rate", "priced rates")
        : "No rate carries an amount yet.",
  },
  {
    id: "contact",
    stage: "setup",
    title: "File the client contact",
    description:
      "Contacts are not a stage of the job. They are the book every stage reads, so the person who owns the decision stays attached to the estimate, the project, and the invoice.",
    href: "/app/people",
    actionLabel: "Open Contacts",
    source: "workspace",
    completeWhen: (signals) => signals.personCount > 0,
    detail: (signals) =>
      signals.personCount > 0
        ? plural(signals.personCount, "contact", "contacts")
        : null,
  },
  {
    id: "team",
    stage: "setup",
    title: "Add your team",
    description:
      "Give each producer the smallest role they need. Company owners stay responsible for who has access.",
    href: "/app/system/users",
    actionLabel: "Review users",
    source: "workspace",
    ownerOnly: true,
    completeWhen: (signals) => signals.activeMemberCount > 1,
    detail: (signals) =>
      plural(signals.activeMemberCount, "active member", "active members"),
  },
  {
    id: "integrations",
    stage: "setup",
    title: "Connect the systems you use",
    description:
      "Turn on only the tool you need for the job at hand, and test it before you rely on it.",
    href: "/app/system/integrations",
    actionLabel: "Review integrations",
    source: "workspace",
    ownerOnly: true,
    completeWhen: (signals) => signals.enabledIntegrationCount > 0,
    detail: (signals) =>
      signals.enabledIntegrationCount > 0
        ? plural(signals.enabledIntegrationCount, "connected", "connected")
        : null,
  },
];

type StageDefinition = Omit<
  OnboardingPipelineStage,
  "count" | "reached" | "current" | "entry" | "href" | "linkLabel" | "menuTrail"
> & {
  count: (signals: OnboardingSignals) => number;
  /** Where this stage's own rows are read. Null count when it is closed. */
  countArea: OnboardingDataArea;
  entry: ((signals: OnboardingSignals) => OnboardingStageEntry) | null;
  /**
   * Where the rows the ENTRY quotes are read, which is usually the previous
   * stage rather than this one. The `rule` is a fact about the product and is
   * always shown; the `evidence` is a count and is not.
   */
  evidenceArea: OnboardingDataArea | null;
};

/** Written without a menu trail; `buildOnboardingSnapshot` reads that from nav. */
type DoorDefinition = Omit<OnboardingStageDoor, "menuTrail">;

const STAGE_DEFINITIONS: (Omit<StageDefinition, "doors"> & {
  doors: DoorDefinition[];
})[] = [
  {
    id: "brief",
    name: "Brief",
    holds:
      "The job as the client described it. All three doors save the same brief; they differ in what they capture and what they price.",
    unit: { one: "brief", many: "briefs" },
    count: (signals) => signals.briefCount,
    countArea: "briefs",
    entry: null,
    evidenceArea: null,
    doors: [
      {
        href: "/app/estimator",
        label: "AI Estimate",
        does: "Text in, three priced scopes out: minimum, right, premium.",
      },
      {
        href: "/app/estimator/intake",
        label: "Price a Brief",
        does: "The one door that prices a file. One scope, a low/high band, and the questions it could not settle.",
      },
      {
        href: "/app/project-engine/new",
        label: "New Job",
        does: "A form, for tracking the job as a deal before it is priced.",
      },
    ],
  },
  {
    id: "estimate",
    name: "Estimate",
    holds:
      "Three priced paths off your rate catalog, with the assumptions written out, so the client argues with the scope and not the number.",
    doors: [
      {
        href: "/app/estimates",
        label: "Estimates",
        does: "Every estimate this workspace has written.",
      },
    ],
    unit: { one: "estimate", many: "estimates" },
    count: (signals) => signals.estimateCount,
    countArea: "estimates",
    evidenceArea: "briefs",
    entry: (signals) => ({
      rule: "Priced from the brief, on the rates you set.",
      evidence:
        signals.briefCount > 0
          ? `${plural(signals.briefCount, "brief", "briefs")} in`
          : null,
    }),
  },
  {
    id: "project",
    name: "Project",
    holds:
      "The awarded job. Schedule, crew, documents, tasks, budget and delivery all hang off it.",
    unit: { one: "project", many: "projects" },
    count: (signals) => signals.projectCount,
    countArea: "production",
    evidenceArea: "estimates",
    doors: [
      {
        href: "/app/production/projects",
        label: "Projects",
        does: "Every awarded job.",
      },
    ],
    entry: (signals) => ({
      /* The single most load-bearing sentence on the page. It sits exactly
         where a producer looks for the answer to "so how do I start a job".
         It names the button, because a producer who read this sentence and
         then went hunting for the word "accept" used to find a control called
         "Convert to Project" instead, and only on an estimate already at
         Sent. Both halves are now said out loud, here and in the builder. */
      rule: "Accepting an estimate is the award. Once it is at Sent, Accept · Create Project makes the project and seeds its budget. For an already-booked job, start a project directly; that route does not seed an estimate budget.",
      evidence:
        signals.acceptedEstimateCount > 0
          ? `${plural(signals.acceptedEstimateCount, "estimate", "estimates")} accepted`
          : null,
    }),
  },
  {
    id: "pre_pro",
    name: "Pre-pro",
    holds:
      "Crew bookings, holds, permits, COIs, travel, and the call sheet the crew actually reads.",
    doors: [
      {
        href: "/app/pre-pro",
        label: "Pre-pro",
        does: "Bookings, holds, permits, COIs and travel, across every project.",
      },
    ],
    unit: { one: "call sheet", many: "call sheets" },
    count: (signals) => signals.callSheetCount,
    /* NOT `pre_pro`, which is the section of this stage's own door. A call
       sheet is opened from inside a project and nowhere else, so the number is
       production's to disclose. A coordinator granted only pre-pro keeps the
       stage and the link, and is told no total. */
    countArea: "production",
    evidenceArea: "production",
    entry: (signals) => ({
      rule: "Opens with the project. Crew and locations come from your own book.",
      evidence:
        signals.projectCount > 0
          ? `${plural(signals.projectCount, "project", "projects")} open`
          : null,
    }),
  },
  {
    id: "shoot",
    name: "Shoot",
    holds:
      "The days themselves, each carrying a schedule and, on the day, a production report.",
    unit: { one: "shoot day", many: "shoot days" },
    count: (signals) => signals.shootDayCount,
    countArea: "production",
    evidenceArea: "production",
    /*
     * THE CALENDAR IS NOT WHERE THIS STARTS, AND IT USED TO BE THE ONLY LINK.
     *
     * A shoot day is a ScheduleDay, and the only surface that creates one is
     * /app/production/projects/[id]/schedule/new, reached from a project's
     * Schedule tab. The Calendar reads /api/production/schedule and renders
     * what is already there; its "+ New Event" button writes a CalendarEvent,
     * which is a different model and never a shoot day.
     *
     * So a producer on day one followed this stage to a page with no projects
     * on it, an empty grid, and one button that could not do the thing the
     * stage had just named. Projects is now the primary door and it says what
     * to do when you get there; the Calendar stays, demoted and honest about
     * what it is for.
     */
    doors: [
      {
        href: "/app/production/projects",
        label: "Projects",
        does: "The project's Schedule tab is the only place a shoot day is created.",
      },
      {
        href: "/app/production/calendar",
        label: "Calendar",
        does: "Every day on one grid. It shows them and cannot add them.",
      },
    ],
    entry: (signals) => ({
      rule: "Added on a project's Schedule tab, so a project comes first. A call sheet is built against a day.",
      evidence:
        signals.callSheetCount > 0
          ? plural(signals.callSheetCount, "call sheet", "call sheets")
          : null,
    }),
  },
  {
    id: "wrap",
    name: "Wrap",
    holds:
      "Closing the job: actuals against the budget, closeouts, open issues, and the packet that records it.",
    doors: [
      {
        href: "/app/wrap",
        label: "Wrap",
        does: "Issues, actuals, closeouts and collections, across every project.",
      },
    ],
    unit: { one: "wrap packet", many: "wrap packets" },
    count: (signals) => signals.wrapPacketCount,
    countArea: "wrap",
    evidenceArea: "production",
    entry: (signals) => ({
      rule: "Starts when the last day wraps, and compares actuals against the estimate you won on.",
      evidence:
        signals.shootDayCount > 0
          ? `${plural(signals.shootDayCount, "day", "days")} scheduled`
          : null,
    }),
  },
  {
    id: "money",
    name: "Money",
    holds:
      "Client invoices and what is still owed to you. Deposits can bill before the shoot; the rest bills against the project budget.",
    unit: { one: "client invoice", many: "client invoices" },
    doors: [
      {
        href: "/app/financials",
        label: "Money",
        does: "Invoices, vendor bills, treasury, revenue and payroll.",
      },
    ],
    count: (signals) => signals.invoiceCount,
    countArea: "money",
    evidenceArea: "money",
    entry: (signals) => ({
      rule: "Bills against the project budget, which came from the accepted estimate.",
      /* Reads projectBudgetCount, not projectCount. Only the estimate
         conversion seeds a budget, so a hand-made project has none, and
         inferring one from the project count would claim a number this
         workspace does not hold. */
      evidence:
        signals.projectBudgetCount > 0
          ? `${plural(signals.projectBudgetCount, "budget", "budgets")} seeded`
          : null,
    }),
  },
];

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function clampCount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

export function emptyStoredOnboardingProgress(): StoredOnboardingProgress {
  return {
    version: ONBOARDING_VERSION,
    completedSteps: [],
    dismissedAt: null,
  };
}

export function normalizeStoredOnboardingProgress(
  progress: StoredOnboardingProgress | null | undefined,
): StoredOnboardingProgress {
  if (!progress) return emptyStoredOnboardingProgress();
  return {
    version: ONBOARDING_VERSION,
    completedSteps: sortedUnique(
      progress.completedSteps.filter((value) =>
        (STORED_ONBOARDING_ACKNOWLEDGEMENT_IDS as readonly string[]).includes(value),
      ),
    ),
    dismissedAt: progress.dismissedAt ?? null,
  };
}

export function applyOnboardingMutation(
  current: StoredOnboardingProgress,
  mutation: OnboardingMutation,
  now = new Date(),
): StoredOnboardingProgress {
  const normalized = normalizeStoredOnboardingProgress(current);

  switch (mutation.action) {
    case "complete_step":
      return {
        ...normalized,
        completedSteps: sortedUnique([
          ...normalized.completedSteps,
          mutation.stepId,
        ]),
      };
    case "acknowledge_market_baseline":
      return {
        ...normalized,
        completedSteps: sortedUnique([
          ...normalized.completedSteps,
          MARKET_BASELINE_ACKNOWLEDGEMENT,
        ]),
      };
    case "dismiss_onboarding":
      return { ...normalized, dismissedAt: now.toISOString() };
    case "restart_onboarding":
      return {
        ...emptyStoredOnboardingProgress(),
        completedSteps: normalized.completedSteps.includes(
          MARKET_BASELINE_ACKNOWLEDGEMENT,
        )
          ? [MARKET_BASELINE_ACKNOWLEDGEMENT]
          : [],
      };
  }
}

/** "a", "a and b", "a, b, and c". The Oxford comma is deliberate. */
function listSentence(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

/**
 * The focus records this viewer may be told about, and nothing else.
 *
 * lib/onboarding.ts already skips the queries a viewer is not entitled to, so
 * in production this is the identity. It is here because the contract is the
 * one place every caller passes through: a script or test that hands in focus
 * records by hand still cannot put an estimate in front of a member who cannot
 * open estimates.
 */
function visibleFocus(
  focus: OnboardingFocus | undefined,
  visibility: OnboardingVisibility,
): OnboardingFocus | undefined {
  if (!focus) return undefined;
  const { areas } = visibility;
  return {
    clientReply: areas.estimates ? focus.clientReply ?? null : null,
    draftToSend: areas.estimates ? focus.draftToSend ?? null : null,
    awaitingAnswer: areas.estimates ? focus.awaitingAnswer ?? null : null,
    sheetlessProject: areas.production ? focus.sheetlessProject ?? null : null,
    uninvoicedProject:
      areas.production && areas.money ? focus.uninvoicedProject ?? null : null,
  };
}

/**
 * The orientation a running workspace gets, built only from numbers the viewer
 * is entitled to. An owner reads the same sentence as before; a member who
 * holds Projects and not Money reads it without the invoice total rather than
 * being told one.
 */
function steadyReason(
  signals: OnboardingSignals,
  visibility: OnboardingVisibility,
): string {
  const parts: string[] = [];
  if (visibility.areas.production) {
    parts.push(plural(signals.projectCount, "project", "projects"));
    parts.push(plural(signals.callSheetCount, "call sheet", "call sheets"));
  }
  if (visibility.areas.money) {
    parts.push(plural(signals.invoiceCount, "client invoice", "client invoices"));
  }
  return `${listSentence(parts)} in this workspace. Nothing here needs your attention; the map is just where the work sits.`;
}

function estimateHref(id: string): string {
  return `/app/estimates/${id}`;
}

/** "PE-2026-004", or "your estimate" for a row written before numbering. */
function estimateLabel(estimate: OnboardingFocusEstimate): string {
  return estimate.estimateNumber ?? "your estimate";
}

/** `PE-2026-004 "Kitchen spot" for Acme, $12,400.00`, dropping what is absent. */
function describeEstimate(estimate: OnboardingFocusEstimate): string {
  const number = estimate.estimateNumber ? `${estimate.estimateNumber} ` : "";
  const client = estimate.clientName ? ` for ${estimate.clientName}` : "";
  const total = estimate.totalCents > 0 ? `, ${formatCents(estimate.totalCents)}` : "";
  return `${number}"${estimate.title}"${client}${total}`;
}

function daysAgoPhrase(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

function daysUntilPhrase(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

/**
 * A candidate action, plus every surface it depends on.
 *
 * `needs` is the whole grant story for this function. It lists the URLs that
 * must be open before the candidate may be offered, and it covers BOTH halves
 * of the problem: the destination the button goes to, and the surface whose
 * numbers the sentence quotes. The pre-pro branch is the one that shows why the
 * second half is not optional: its button goes to /app/pre-pro but its reason
 * names the project count, so a coordinator granted only pre-pro would have
 * been told how many projects the workspace has open.
 */
type NextActionCandidate = Omit<OnboardingNextAction, "caveat"> & {
  needs: readonly string[];
};

/**
 * The one stage worth pointing at, chosen from real rows the viewer can see.
 *
 * Read in order, and stop at the first gap the workspace actually has AND the
 * viewer is allowed to act on. This is NOT a forced order: every stage the
 * viewer can open stays linked and clickable, and a producer who wants to start
 * at Money can. It only decides where the single dominant action points, so the
 * page never shows two competing primaries.
 *
 * The last two candidates are the grant-aware floor. A membership that holds
 * part of the sequence is sent to the first part it holds; a membership that
 * holds none of it is told so, and sent to the guide, which is ungated. Neither
 * one invents a destination that would answer 404.
 */
function decideNextActionBase(
  signals: OnboardingSignals,
  visibility: OnboardingVisibility,
  openStages: readonly { id: OnboardingStageId; name: string; href: string }[],
): Omit<OnboardingNextAction, "caveat"> {
  const candidates: NextActionCandidate[] = [];
  const focus = signals.focus;

  // A client who answered comes before everything, including a first job:
  // an unread yes, or an unread "can you take a day off it", is the most
  // time-sensitive thing a workspace can hold.
  if (focus?.clientReply) {
    const reply = focus.clientReply;
    candidates.push({
      stageId: "estimate",
      headline: `${reply.clientName ?? "Your client"} answered ${estimateLabel(reply)}`,
      reason: `${describeEstimate(reply)} got an answer ${daysAgoPhrase(reply.daysAgo)}, and nobody here has read it yet.`,
      fact: `${describeEstimate(reply)} got an answer ${daysAgoPhrase(reply.daysAgo)}, and nobody here has read it yet.`,
      lesson:
        "A client's answer is either the award or a revision request, and both go stale fast: the dates and crew you priced are held by nothing until you respond.",
      label: "Read the answer",
      href: estimateHref(reply.id),
      tone: "continue",
      needs: [estimateHref(reply.id)],
    });
  }

  if (signals.estimateCount === 0 && !(visibility.areas.production && signals.projectCount > 0)) {
    candidates.push({
      stageId: "estimate",
      headline: "Price a real job",
      reason:
        "Nothing has been priced in this workspace yet. Start with the job in front of you. Accepting an estimate creates its project and seeds the budget. An already-booked job can also start directly as a project.",
      lesson:
        "Every job starts as a price. Pricing the next real job here, rather than the example, is the fastest way to learn the workspace, because everything after it is built from that estimate.",
      label: "Open the estimator",
      href: "/app/estimator",
      tone: "start",
      needs: ["/app/estimator"],
    });
  }

  if (focus?.draftToSend) {
    const draft = focus.draftToSend;
    candidates.push({
      stageId: "estimate",
      headline: `Send ${estimateLabel(draft)}${draft.clientName ? ` to ${draft.clientName}` : ""}`,
      reason: `${describeEstimate(draft)} is saved as a draft, last edited ${daysAgoPhrase(draft.daysAgo)}. The client has not seen it.${draft.clientName ? "" : " Pick the client on the estimate first; it is still Unassigned."}`,
      fact: `${describeEstimate(draft)} is saved as a draft, last edited ${daysAgoPhrase(draft.daysAgo)}. The client has not seen it.${draft.clientName ? "" : " Pick the client on the estimate first; it is still Unassigned."}`,
      lesson:
        "The bid is what the client says yes to, and their yes is the award that opens the job. Sending emails a link where they can read it and accept it.",
      label: "Open the estimate",
      href: estimateHref(draft.id),
      tone: "continue",
      needs: [estimateHref(draft.id)],
    });
  }

  if (focus?.uninvoicedProject) {
    const project = focus.uninvoicedProject;
    candidates.push({
      stageId: "money",
      headline: `Invoice ${project.name}`,
      reason: `${project.name} is wrapped and no client invoice has gone out for it.`,
      fact: `${project.name} is wrapped and no client invoice has gone out for it.`,
      lesson:
        "Invoicing at wrap, while the actuals are fresh, is what gets a job paid on the terms you bid. Every week after wrap is a week added to when the money arrives.",
      label: "Open invoicing",
      href: `/app/production/projects/${project.id}/invoicing`,
      tone: "continue",
      needs: [`/app/production/projects/${project.id}/invoicing`, ONBOARDING_DATA_AREAS.money],
    });
  }

  if (focus?.sheetlessProject) {
    const project = focus.sheetlessProject;
    const sentence =
      project.startsOn && project.daysUntil !== null
        ? `${project.name} shoots ${project.startsOn}, ${daysUntilPhrase(project.daysUntil)}, and has no call sheet yet.`
        : `${project.name} is open with no shoot date and no call sheet yet.`;
    candidates.push({
      stageId: "pre_pro",
      headline: `Build the call sheet for ${project.name}`,
      reason: sentence,
      fact: sentence,
      lesson:
        "The call sheet is the one page every person on set reads: call times, the address, parking, the nearest hospital. Crew expect it the day before, and it is built from the shoot days, crew, and locations in pre-pro.",
      label: "Open call sheets",
      href: `/app/production/projects/${project.id}?tab=callsheets`,
      tone: "continue",
      needs: [`/app/production/projects/${project.id}/callsheets`],
    });
  }

  if (focus?.awaitingAnswer) {
    const waiting = focus.awaitingAnswer;
    candidates.push({
      stageId: "project",
      headline: `Follow up on ${estimateLabel(waiting)}`,
      reason: `${describeEstimate(waiting)} went out and has had no answer; it was last changed ${daysAgoPhrase(waiting.daysAgo)}.`,
      fact: `${describeEstimate(waiting)} went out and has had no answer; it was last changed ${daysAgoPhrase(waiting.daysAgo)}.`,
      lesson:
        "Most yeses arrive by phone or email, not through the link. When the client agrees, use Accept · Create Project on the estimate: that is the award, and it opens the project with the estimate as its budget.",
      label: "Open the estimate",
      href: estimateHref(waiting.id),
      tone: "continue",
      needs: [estimateHref(waiting.id)],
    });
  }

  if (signals.acceptedEstimateCount === 0 && signals.projectCount === 0) {
    candidates.push({
      stageId: "project",
      headline: "Accept an estimate",
      reason: `${plural(signals.estimateCount, "estimate is", "estimates are")} saved and none has been accepted. Accepting one is the award: it creates the project and seeds the budget every later number is measured against.`,
      lesson:
        "In production the award is the hinge: before it, everything is a bid; after it, the same numbers become the budget the job is run against.",
      label: "Open estimates",
      href: "/app/estimates",
      tone: "continue",
      needs: ["/app/estimates"],
    });
  }

  if (signals.projectCount > 0 && signals.callSheetCount === 0) {
    candidates.push({
      stageId: "pre_pro",
      headline: "Take the project into pre-pro",
      reason: `${plural(signals.projectCount, "project is", "projects are")} open with no call sheet yet. Pre-pro is where the shoot days, the crew bookings, and the sheet the crew reads on the morning get built.`,
      lesson:
        "Pre-pro turns the budget into a plan: who is booked, where you shoot, and the call sheet crew read the night before.",
      label: "Open pre-pro",
      href: "/app/pre-pro",
      tone: "continue",
      needs: ["/app/pre-pro", ONBOARDING_DATA_AREAS.production],
    });
  }

  candidates.push({
    stageId: "project",
    headline: "The sequence is running",
    reason: steadyReason(signals, visibility),
    label: "Open projects",
    href: "/app/production/projects",
    tone: "steady",
    needs: [ONBOARDING_DATA_AREAS.production],
  });

  const offered = candidates.find((candidate) =>
    candidate.needs.every((href) => visibility.canOpen(href)),
  );
  if (offered) {
    const { needs: _needs, ...action } = offered;
    return action;
  }

  const first = openStages[0];
  if (first) {
    return {
      stageId: first.id,
      headline: "Start where you have access",
      reason:
        "This workspace grants access one section at a time, and the sequence below shows only the sections you hold. The rest of the job is somebody else's to run, so nothing on it is waiting on you.",
      label: `Open ${first.name}`,
      href: first.href,
      tone: "steady",
    };
  }

  return {
    stageId: null,
    headline: "No part of the job is open to you yet",
    reason:
      "A workspace owner grants access one section at a time, and this membership holds none of the sections a job travels through. Ask the owner of this workspace for the sections you need. Until then the guide explains what each one is for.",
    label: "Open the guide",
    href: "/app/help",
    tone: "steady",
  };
}

/**
 * The dominant action, plus anything the producer should know before taking it.
 *
 * Split from decideNextActionBase so the caveat is attached in exactly one
 * place. A fifth branch added to the base function inherits this check instead
 * of silently shipping without one.
 */
function decideNextAction(
  signals: OnboardingSignals,
  visibility: OnboardingVisibility,
  openStages: readonly { id: OnboardingStageId; name: string; href: string }[],
): OnboardingNextAction {
  const base = decideNextActionBase(signals, visibility, openStages);

  // Only worth saying where the action actually leads somewhere that prices
  // money. Telling a producer about the rate catalog while pointing them at
  // pre-pro is noise, and noise is what makes real warnings ignorable.
  const pricesMoney = base.href === "/app/estimator";

  // The condition is what the ESTIMATOR got, not what the workspace owns.
  //
  // This gated on rateEntryCount, which counts priced rows across the rate
  // catalog and every rate card. The prompt renders the priced rows of one
  // rate card. Pricing the rate catalog, which is exactly what the setup step
  // below tells a producer to do, raises that count and leaves the card empty,
  // so the caveat went quiet in the one state most likely to reach a real
  // workspace: an owner who followed the instructions, believed the estimate
  // was on their numbers, and got market baselines.
  //
  // Two wordings because the two situations call for different next moves, and
  // the second one must not accuse a producer of skipping work they did.
  const marketLabel = signals.homeMarket?.trim()
    ? `${signals.homeMarket.trim()} market`
    : "configured market";
  const baselineAcknowledged = manualRateSourceChoice(signals);
  const caveat = !pricesMoney || signals.estimatorRateCardCount > 0
    ? null
    : baselineAcknowledged
      ? `You chose the ${marketLabel} baseline for this workspace. These numbers are a starting point rather than your company rate card; review them before anything goes to a client.`
    : signals.rateEntryCount === 0
      ? `Choose a rate source before generating: set up the rate card this estimator reads, or explicitly use the ${marketLabel} baseline. No rate in your catalog carries an amount yet.`
      : `Choose a rate source before generating: move the rates you want into this estimator's rate card, or explicitly use the ${marketLabel} baseline. This estimator does not read your priced catalog.`;

  return { ...base, lesson: base.lesson ?? null, fact: base.fact ?? null, caveat };
}

function manualRateSourceChoice(signals: OnboardingSignals): boolean {
  return Boolean(
    signals.marketBaselineAcknowledged && signals.homeMarket?.trim(),
  );
}

/**
 * Where the document prefix is changed. The same href the "Check what signup
 * filled in" errand already points at, written once so the two cannot drift.
 */
const WORKSPACE_SETTINGS_HREF = "/app/system/workspace";

/**
 * The arrival note, or null.
 *
 * FOUR WAYS TO GET NULL, and all four are the same principle: say nothing
 * rather than say something untrue, or something that is not yours to read.
 *
 * Activated or dismissed means the workspace is not new any more. Activation is
 * the first saved estimate, so a producer who has priced a job is never shown
 * this again, and nobody had to close it.
 *
 * No company name means there is no identity to acknowledge. Signup always
 * writes one, so an empty name is a missing TenantConfig row rather than a
 * customer who declined to type; printing "  is set up" would be worse than
 * silence, and the setup errand below already reports the empty field.
 *
 * NOT THE VIEWER'S TO READ is the one added here. Everything this note says is
 * workspace settings and billing: the trial and the day it ends, the document
 * prefix, and a link into /app/system/workspace to change it. All of that is
 * the `system` section. It is written for the person who just created the
 * workspace, which is the person who holds that section; an invited member
 * reading it is being handed their employer's billing status and a link that
 * would answer 404.
 */
function buildArrival(
  signals: OnboardingSignals,
  activated: boolean,
  dismissed: boolean,
  visibility: OnboardingVisibility,
): OnboardingArrival | null {
  if (activated || dismissed) return null;
  if (!visibility.canOpen(WORKSPACE_SETTINGS_HREF)) return null;

  const companyName = (signals.companyName ?? "").trim();
  if (!companyName) return null;

  /* Read off the status rather than off the date. A tenant carrying an expired
     trialEndsAt with a paid status is a paying customer, and telling them they
     are on a trial would be a billing claim the product cannot support. */
  const trialing = signals.tenantStatus === "TRIALING";
  const trialEnds = trialing ? formatAdminDate(signals.trialEndsAt) : "";

  return {
    companyName,
    trialing,
    trialEndsOn: trialEnds || null,
    documentNumberPrefix: (signals.documentNumberPrefix ?? "").trim(),
    settingsHref: WORKSPACE_SETTINGS_HREF,
  };
}

/**
 * The whole page, for one viewer.
 *
 * `heldSections` is what makes the page's ungated status honest. Everything
 * below is filtered through it: a stage is drawn only when one of its doors is
 * open, a count is printed only when the surface holding those rows is open, a
 * setup errand is listed only when its own page is open, and the dominant
 * action is chosen from what is left. See `onboardingVisibility`.
 *
 * It is OPTIONAL and its absence means NO GRANTS, which is the only safe
 * default. OWNER and ADMIN take the role bypass and are unaffected either way,
 * so the callers that build a snapshot by hand for an owner keep the answer
 * they always had.
 */
export function buildOnboardingSnapshot(
  rawSignals: OnboardingSignals,
  rawProgress: StoredOnboardingProgress | null | undefined,
  role: OnboardingRole,
  heldSections?: readonly AppSection[] | null,
): OnboardingSnapshot {
  const visibility = onboardingVisibility(role, heldSections);
  const signals: OnboardingSignals = {
    workspaceConfigured: Boolean(rawSignals.workspaceConfigured),
    briefCount: clampCount(rawSignals.briefCount),
    estimateCount: clampCount(rawSignals.estimateCount),
    acceptedEstimateCount: clampCount(rawSignals.acceptedEstimateCount),
    personCount: clampCount(rawSignals.personCount),
    projectCount: clampCount(rawSignals.projectCount),
    callSheetCount: clampCount(rawSignals.callSheetCount),
    shootDayCount: clampCount(rawSignals.shootDayCount),
    wrapPacketCount: clampCount(rawSignals.wrapPacketCount),
    invoiceCount: clampCount(rawSignals.invoiceCount),
    projectBudgetCount: clampCount(rawSignals.projectBudgetCount),
    activeMemberCount: clampCount(rawSignals.activeMemberCount),
    rateEntryCount: clampCount(rawSignals.rateEntryCount),
    estimatorRateCardCount: clampCount(rawSignals.estimatorRateCardCount),
    homeMarket: rawSignals.homeMarket?.trim() || undefined,
    marketBaselineAcknowledged: false,
    enabledIntegrationCount: clampCount(rawSignals.enabledIntegrationCount),
    exampleProjectId: rawSignals.exampleProjectId || null,
    companyName: rawSignals.companyName,
    documentNumberPrefix: rawSignals.documentNumberPrefix,
    tenantStatus: rawSignals.tenantStatus,
    workspaceWritable: rawSignals.workspaceWritable === true,
    trialEndsAt: rawSignals.trialEndsAt ?? null,
    focus: visibleFocus(rawSignals.focus, visibility),
  };
  const progress = normalizeStoredOnboardingProgress(rawProgress);
  signals.marketBaselineAcknowledged = progress.completedSteps.includes(
    MARKET_BASELINE_ACKNOWLEDGEMENT,
  );
  const baselineChoiceReady = Boolean(
    signals.marketBaselineAcknowledged && signals.homeMarket,
  );
  const manual = new Set(progress.completedSteps);
  // The shared predicate, not a fourth copy of the comparison. Getting Started
  // is the product's other list of doors, so `ownerOnly` here has to mean
  // exactly what ADMIN_PATHS means in the sidebar; the test in
  // tests/platform/onboarding-nav-reachability.test.ts checks that every step
  // pointing at an admin-only page carries the flag.
  const canManageWorkspace = holdsWorkspaceAdmin(role);

  /* Two filters, and the second one is the grant filter. An errand whose own
     page answers 404 for this viewer is not an errand, it is a dead link with a
     chore attached, and it would also drag its count onto the screen: the
     "File the client contact" row prints the contact total. Filtering the
     DEFINITIONS rather than the built steps keeps `firstIncompleteActivation`
     and the progress fractions counting the same list the viewer can see. */
  const definitions = STEP_DEFINITIONS.filter(
    (definition) =>
      (!definition.ownerOnly || canManageWorkspace) &&
      visibility.canOpen(definition.href),
  );
  if (signals.exampleProjectId && visibility.areas.production) {
    definitions.push({
      id: "guided_example",
      stage: "training",
      title: "Read the walkthrough",
      description:
        "A guided pass over a complete fictional job. Each stop names one tool, shows what the example already holds there, and gives you one thing to try. It is training data and never counts as your own work.",
      href: exampleProjectHref(signals.exampleProjectId),
      actionLabel: "Open the walkthrough",
      source: "manual",
      completeWhen: (_signals, completed) => completed.has("guided_example"),
    });
  }

  const completion = definitions.map((definition) =>
    definition.completeWhen(signals, manual),
  );
  const firstIncompleteActivation = definitions.findIndex(
    (definition, index) =>
      definition.stage === "activation" && !completion[index],
  );
  const steps = definitions.map<OnboardingStep>((definition, index) => ({
    id: definition.id,
    stage: definition.stage,
    title: definition.title,
    description: definition.description,
    href: definition.href,
    actionLabel: definition.actionLabel,
    source: definition.source,
    complete: completion[index],
    status: completion[index]
      ? "complete"
      : index === firstIncompleteActivation
        ? "current"
        : "not_started",
    detail: definition.detail?.(signals, manual) ?? null,
  }));

  /* PASS ONE: which stages survive, and which of their doors.
     A stage is drawn when the viewer can open at least one way in, which is the
     same rule `filterAppNav` applies to a parent nav row with children, decided
     by the same predicate. A door the gate would refuse is dropped, so the map
     cannot offer six doors to a member who can open one. When filtering leaves
     a single door the surface renders the plain-link form it always used. */
  const openStages = STAGE_DEFINITIONS.map((definition) => ({
    definition,
    /* Menu trails are read from lib/app-nav.ts on every build rather than
       stored as a string. That is the whole point: the map cannot quote a menu
       path the menu does not have, and relabelling a nav section relabels the
       map with it. */
    doors: definition.doors
      .map<OnboardingStageDoor>((door) => ({
        ...door,
        menuTrail: navTrailFor(door.href),
      }))
      .filter((door) => visibility.canOpen(door.href)),
  })).filter((entry) => entry.doors.length > 0);

  /* PASS TWO: the dominant action, chosen from what pass one left standing, so
     it can fall back to a stage the viewer actually holds instead of pointing
     at a 404. */
  const nextAction = decideNextAction(
    signals,
    visibility,
    openStages.map(({ definition, doors }) => ({
      id: definition.id,
      name: definition.name,
      href: doors[0].href,
    })),
  );

  const stages = openStages.map<OnboardingPipelineStage>(
    ({ definition, doors }) => {
      const count = visibility.areas[definition.countArea]
        ? clampCount(definition.count(signals))
        : null;
      const primary = doors[0];
      /* The RULE is a fact about how this product works and is always shown;
         it is what makes the map teach. The EVIDENCE is a count out of the
         previous stage, so it travels with that stage's own entitlement. */
      const entry = definition.entry ? definition.entry(signals) : null;
      const showEvidence =
        definition.evidenceArea !== null &&
        visibility.areas[definition.evidenceArea];
      return {
        id: definition.id,
        name: definition.name,
        holds: definition.holds,
        href: primary.href,
        linkLabel: primary.label,
        doors,
        menuTrail: primary.menuTrail,
        unit: definition.unit,
        count,
        reached: count !== null && count > 0,
        current: definition.id === nextAction.stageId,
        entry: entry && !showEvidence ? { ...entry, evidence: null } : entry,
      };
    },
  );

  const completed = completion.filter(Boolean).length;
  const activationSteps = steps.filter((step) => step.stage === "activation");
  const activationCompleted = activationSteps.filter((step) => step.complete).length;
  /* Activation is "somebody here has priced a job", which is a fact about the
     estimates section. A viewer who cannot open estimates is not told it, so
     the bare boolean does not become the last surviving version of the leak
     the counts below just closed. False rather than true, because false is the
     answer that keeps /app landing them on this page rather than redirecting
     them into a section they may not hold. */
  const activated = visibility.areas.estimates && signals.estimateCount > 0;
  const dismissed = Boolean(progress.dismissedAt);
  const percent = steps.length === 0 ? 0 : Math.round((completed / steps.length) * 100);

  /** The number, or null where the viewer cannot open the rows behind it. */
  const visible = (area: OnboardingDataArea, count: number): number | null =>
    visibility.areas[area] ? count : null;

  const exampleVisible =
    Boolean(signals.exampleProjectId) && visibility.areas.production;

  return {
    version: ONBOARDING_VERSION,
    role,
    activated,
    activationStepId: "first_estimate",
    dismissed,
    estimatorRateSource: {
      homeMarket: signals.homeMarket ?? null,
      source:
        signals.estimatorRateCardCount > 0
          ? "rate_card"
          : baselineChoiceReady
            ? "market_baseline"
            : null,
      choiceRequired:
        signals.estimatorRateCardCount === 0 &&
        !baselineChoiceReady,
    },
    counts: {
      briefs: visible("briefs", signals.briefCount),
      estimates: visible("estimates", signals.estimateCount),
      acceptedEstimates: visible("estimates", signals.acceptedEstimateCount),
      people: visible("contacts", signals.personCount),
      projects: visible("production", signals.projectCount),
      callSheets: visible("production", signals.callSheetCount),
      shootDays: visible("production", signals.shootDayCount),
      wrapPackets: visible("wrap", signals.wrapPacketCount),
      invoices: visible("money", signals.invoiceCount),
      projectBudgets: visible("money", signals.projectBudgetCount),
      activeMembers: visible("workspace", signals.activeMemberCount),
      rateEntries: visible("estimates", signals.rateEntryCount),
      enabledIntegrations: visible("workspace", signals.enabledIntegrationCount),
    },
    progress: {
      completed,
      total: steps.length,
      percent,
      activationCompleted,
      activationTotal: activationSteps.length,
      label: activated
        ? `Activated, ${completed} of ${steps.length} setup steps`
        : `Not activated, ${activationCompleted} of ${activationSteps.length}`,
    },
    stages,
    arrival: buildArrival(signals, activated, dismissed, visibility),
    /* The first run ends at the first real project, which is where the job
       stops being a bid. Until then the same step follows the producer onto
       every page as one line; after it, the step lives here only. Steady
       orientation is never carried: it has nothing for anyone to do. */
    journeyActive:
      !dismissed &&
      nextAction.tone !== "steady" &&
      nextAction.stageId !== null &&
      signals.projectCount === 0,
    nextAction,
    quickSetup: {
      rates:
        signals.workspaceWritable === true &&
        visibility.canOpen("/app/estimates/rate-card") &&
        decidePathAccess("/api/rate-cards", { role, sections: heldSections ?? [] }, "POST").allow,
      /* The importer's page and its route carry two requirements, the
         `system` section and the workspace-admin role; asking the path
         answers both, which is the lesson TrialNotice's canImport learned. */
      clients:
        signals.workspaceWritable === true &&
        visibility.canOpen("/app/system/import") &&
        decidePathAccess("/api/admin/import/clients", { role, sections: heldSections ?? [] }, "POST").allow,
    },
    directProjectAction:
      signals.workspaceWritable === true &&
      visibility.areas.production &&
      signals.projectCount === 0 &&
      visibility.canOpen("/app/production/projects/new") &&
      decidePathAccess("/api/production/projects", { role, sections: heldSections ?? [] }, "POST").allow
        ? {
            label: "Start a project directly",
            href: "/app/production/projects/new",
            reason: "Already booked? Add the project now, then plan its brief, shoot days and crew.",
          }
        : null,
    workedExample: {
      /* The example IS a project, and both links into it are project URLs, so
         it is offered only to a viewer who holds Projects. Removal is a
         separate question with a separate answer: it lives in workspace
         settings, so an owner gets the link and a member who can read the
         example but not change the workspace keeps the sentence without it. */
      present: exampleVisible,
      href: exampleVisible
        ? exampleProjectHref(signals.exampleProjectId as string)
        : "",
      /* "book" is the Production Book, which is where the walkthrough's own
         first link sends people. It is the example project as a project, with
         none of the tour around it. */
      projectHref: exampleVisible
        ? exampleProjectHref(signals.exampleProjectId as string, "book")
        : "",
      removalHref: visibility.canOpen(EXAMPLE_REMOVAL_HREF)
        ? EXAMPLE_REMOVAL_HREF
        : null,
    },
    steps,
  };
}

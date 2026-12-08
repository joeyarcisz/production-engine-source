/**
 * Project Engine deal lifecycle derivation.
 *
 * One job carries three disconnected status vocabularies (BriefStatus,
 * EstimateStatus, ProjectStatus/Phase) and nothing reconciles them. This
 * module derives a single canonical `lifecycleStage` per deal plus a
 * trustworthy headline ceiling, and surfaces the data-integrity problems
 * the Project Drafts list used to hide.
 *
 * Hard rules baked in here (verified against live GLM data, 2026-05-30):
 *   - `promoted` is driven by a real linked production project
 *     (`brief.projectId`), NOT by `brief.status === "promoted"`. Both
 *     directions of disagreement exist in production and are flagged.
 *   - The headline ceiling comes from the ACTIVE, non-expired estimate on
 *     the recommended path, never from an expired one. When the recommended
 *     estimate is expired/declined, an active estimate on another scenario
 *     supersedes it (with a flag); if nothing is active the deal is terminal
 *     Lost / Expired and the stale figure is shown only with a warning.
 *   - Amounts are integer cents (Estimate.totalCents / EstimateScenario.totalCents),
 *     formatted at the display edge via formatCents.
 *
 * Pure and framework-agnostic so it is unit-testable without Prisma.
 */

import type { ProjectPhase } from "@prisma/client";
import { isClosedProject } from "@/lib/project-phase";
export type LifecycleStage =
  | "intake"
  | "shaping"
  | "priced"
  | "proposed"
  | "awarded"
  | "promoted"
  | "lost_expired";

export const LIFECYCLE_LABELS: Record<LifecycleStage, string> = {
  intake: "New",
  shaping: "Drafting",
  priced: "Priced",
  proposed: "Sent to client",
  awarded: "Awarded",
  promoted: "Became a project",
  lost_expired: "Lost / Expired",
};

/** Filter chips on the Project Drafts list. Counts derive from one dataset. */
export type ChipKey = "all" | "active" | "promoted" | "lost_expired";

export const CHIP_LABELS: Record<ChipKey, string> = {
  all: "All",
  active: "Active",
  promoted: "Now projects",
  lost_expired: "Lost / Expired",
};

export type FlagTone = "warn" | "info";

export type DealFlagCode =
  | "expired-headline"
  | "recommended-path-superseded"
  | "declined-headline"
  | "recommended-path-declined"
  | "duplicate-scenario"
  | "name-drift"
  | "status-promoted-no-project"
  | "has-project-status-not-promoted";

export interface DealFlag {
  code: DealFlagCode;
  label: string;
  tone: FlagTone;
}

const FLAG_META: Record<DealFlagCode, { label: string; tone: FlagTone }> = {
  "expired-headline": {
    label: "Main estimate expired",
    tone: "warn",
  },
  "recommended-path-superseded": {
    label: "Recommended option expired, showing the current one",
    tone: "info",
  },
  // A declined bid is not a lapsed one. The client answered, so the follow-up
  // is a conversation about what would win it, not a re-quote on a date.
  "declined-headline": {
    label: "Client declined the main estimate",
    tone: "warn",
  },
  "recommended-path-declined": {
    label: "Client declined the recommended option, showing the current one",
    tone: "info",
  },
  "duplicate-scenario": { label: "Two estimates in the same option", tone: "warn" },
  "name-drift": { label: "Brief and estimate have different names", tone: "warn" },
  "status-promoted-no-project": {
    label: "Marked as a project, but no project is linked",
    tone: "warn",
  },
  "has-project-status-not-promoted": {
    label: "Linked to a project, but not marked as one",
    tone: "info",
  },
};

function flag(code: DealFlagCode): DealFlag {
  return { code, ...FLAG_META[code] };
}

// ── Input shape (Prisma-agnostic) ──────────────────────────────────────

export type EstimateStatusLike =
  | "DRAFT"
  | "SENT"
  | "ACCEPTED"
  | "DECLINED"
  | "EXPIRED"
  | "REVISION_REQUESTED"
  | string;

export interface DeriveEstimate {
  estimateNumber: string;
  status: EstimateStatusLike;
  validUntil: Date | null;
  totalCents: number;
  /** The estimate's client company (its Client record's name). */
  clientName: string | null;
  /** The person the estimate is addressed to (its Contact record's name). */
  contactName: string | null;
}

export interface DeriveScenario {
  label: string; // "A" | "B" | "C"
  totalCents: number;
  estimate: DeriveEstimate | null;
}

export interface DeriveProject {
  id: string;
  title: string;
  phase: string;
  status: string;
  deletedAt: Date | null;
}

export interface DeriveBriefInput {
  status: string; // BriefStatus
  projectId: string | null;
  clientName: string | null;
  contactName: string | null;
  hasScopeSnapshot: boolean;
  scenarios: DeriveScenario[];
  project: DeriveProject | null;
}

export interface DerivedDeal {
  stage: LifecycleStage;
  stageLabel: string;
  isPromoted: boolean;
  isTerminal: boolean;
  isActive: boolean; // pre-promotion, non-terminal
  headlineTotalCents: number | null; // integer cents
  headlineIsExpired: boolean;
  /** The headline estimate was declined by the client. Never also expired. */
  headlineIsDeclined: boolean;
  headlineEstimateNumber: string | null;
  pathsFilled: number;
  pathsTotal: number;
  flags: DealFlag[];
  productionPhase: string | null;
  /** True only when the linked project was moved to Deleted. Its pages 404,
   *  so a forward link must NOT be rendered in this case. */
  productionDeleted: boolean;
  /** True when the linked project was closed through Wrap. It also carries
   *  deletedAt, but its Book still renders it read-only, and the brief is that
   *  job's record: its writes refuse (lib/wrap-access.ts). */
  productionClosed: boolean;
  /** Precise human label for an off-active linked project: "Deleted",
   *  "Archived", or "Closed". Null when the project is active/normal. */
  productionStateLabel: string | null;
}

// ── Estimate predicates ────────────────────────────────────────────────

/** A live, time-sensitive estimate that has lapsed (or was marked EXPIRED). */
export function isExpiredEstimate(
  est: DeriveEstimate | null,
  now: Date,
): boolean {
  if (!est) return false;
  if (est.status === "EXPIRED") return true;
  // Only in-flight statuses lapse by date. ACCEPTED is won; DECLINED is
  // terminal-by-status and handled separately; neither "expires".
  const timeSensitive =
    est.status === "DRAFT" ||
    est.status === "SENT" ||
    est.status === "REVISION_REQUESTED";
  return Boolean(timeSensitive && est.validUntil && est.validUntil < now);
}

/** Usable as a trustworthy headline: not expired, not declined. */
export function isActiveEstimate(
  est: DeriveEstimate | null,
  now: Date,
): boolean {
  if (!est) return false;
  if (est.status === "DECLINED") return false;
  if (isExpiredEstimate(est, now)) return false;
  return (
    est.status === "DRAFT" ||
    est.status === "SENT" ||
    est.status === "ACCEPTED" ||
    est.status === "REVISION_REQUESTED"
  );
}

const STATUS_RANK: Record<string, number> = {
  ACCEPTED: 4,
  SENT: 3,
  REVISION_REQUESTED: 2,
  DRAFT: 1,
};

/** Best active estimate: most advanced status, then highest total. */
function pickBestActive(
  estimates: DeriveEstimate[],
  now: Date,
): DeriveEstimate | null {
  const active = estimates.filter((e) => isActiveEstimate(e, now));
  if (active.length === 0) return null;
  return active.sort((a, b) => {
    const r = (STATUS_RANK[b.status] ?? 0) - (STATUS_RANK[a.status] ?? 0);
    return r !== 0 ? r : b.totalCents - a.totalCents;
  })[0];
}

function stageFromStatus(status: EstimateStatusLike): LifecycleStage {
  if (status === "ACCEPTED") return "awarded";
  if (status === "SENT" || status === "REVISION_REQUESTED") return "proposed";
  return "priced"; // DRAFT (active)
}

/** Recommended path is scenario B, else the first scenario carrying an
 *  estimate, else the first scenario. Mirrors the brief workspace. */
function recommendedScenario(
  scenarios: DeriveScenario[],
): DeriveScenario | null {
  return (
    scenarios.find((s) => s.label === "B") ??
    scenarios.find((s) => s.estimate) ??
    scenarios[0] ??
    null
  );
}

/** Two names disagree only when both are present and differ, ignoring case
 *  and surrounding spaces. A missing name on either side is not drift. */
function namesDiffer(a: string | null, b: string | null): boolean {
  if (!a?.trim() || !b?.trim()) return false;
  return a.trim().toLowerCase() !== b.trim().toLowerCase();
}

/** Heuristic: a client/deal name string that carries an unresolved data note
 *  (e.g. "Logan's Ranch / Nolan's Ranch (note: confirm correct name)"). Shared
 *  with the Live links view so name-drift is detected the same way everywhere. */
export function looksLikeDataNote(clientName: string | null): boolean {
  if (!clientName) return false;
  return /\b(note|discrepancy|confirm|references?)\b/i.test(clientName);
}

// ── Stalled scope runs ─────────────────────────────────────────────────

/**
 * The scope-engine generate route stamps `status: "analyzing"` on entry and
 * only clears it from its own catch, so a run the producer navigated away from
 * parks the brief there for good. The workspace gated its auto-fire on
 * `status === "draft"`, which left the page's primary Shape-scope button doing
 * nothing, permanently, with no way back.
 *
 * The route caps at `maxDuration = 300` seconds, so an `analyzing` brief
 * untouched for longer than that has no run left in flight and is safe to
 * start again. Keep this in step with that route's maxDuration
 * (tests/platform/scope-run-resumable.test.ts asserts they match).
 */
export const SCOPE_RUN_MAX_MS = 300 * 1000;

export function isScopeRunResumable(
  brief: { status: string; hasScopeSnapshot: boolean; updatedAt: Date },
  now: Date = new Date(),
): boolean {
  if (brief.status !== "analyzing") return false;
  if (brief.hasScopeSnapshot) return false;
  return now.getTime() - brief.updatedAt.getTime() > SCOPE_RUN_MAX_MS;
}

// ── Main deriver ───────────────────────────────────────────────────────

export function deriveDealLifecycle(
  brief: DeriveBriefInput,
  now: Date = new Date(),
): DerivedDeal {
  const flags: DealFlag[] = [];
  const scenarios = brief.scenarios;

  // Duplicate scenario slots (no DB unique on briefId+label).
  const labelCounts = scenarios.reduce<Record<string, number>>((m, s) => {
    m[s.label] = (m[s.label] ?? 0) + 1;
    return m;
  }, {});
  if (Object.values(labelCounts).some((n) => n > 1)) {
    flags.push(flag("duplicate-scenario"));
  }

  const rec = recommendedScenario(scenarios);
  const recEst = rec?.estimate ?? null;
  const allEstimates = scenarios
    .map((s) => s.estimate)
    .filter((e): e is DeriveEstimate => Boolean(e));
  const bestActive = pickBestActive(allEstimates, now);

  let stage: LifecycleStage;
  let drivingEst: DeriveEstimate | null = null;
  let headlineIsExpired = false;
  let headlineIsDeclined = false;

  if (brief.projectId) {
    // Canonical: a real linked production project means promoted.
    stage = "promoted";
    drivingEst = isActiveEstimate(recEst, now) ? recEst : bestActive ?? recEst;
  } else if (isActiveEstimate(recEst, now)) {
    stage = stageFromStatus(recEst!.status);
    drivingEst = recEst;
  } else if (recEst && (recEst.status === "DECLINED" || isExpiredEstimate(recEst, now))) {
    const declined = recEst.status === "DECLINED";
    if (bestActive) {
      // Recommended path is dead but another scenario carries an active
      // estimate: surface the live number, and say which way it died.
      stage = stageFromStatus(bestActive.status);
      drivingEst = bestActive;
      if (declined) {
        flags.push(flag("recommended-path-declined"));
      } else {
        flags.push(flag("expired-headline"));
        flags.push(flag("recommended-path-superseded"));
      }
    } else {
      // Nothing supersedes it: terminal. Show the figure with a flag rather
      // than silently trusting it, naming a decline as a decline.
      stage = "lost_expired";
      drivingEst = recEst;
      headlineIsExpired = !declined;
      headlineIsDeclined = declined;
      flags.push(flag(declined ? "declined-headline" : "expired-headline"));
    }
  } else if (bestActive) {
    // Recommended slot has no estimate yet, but another is priced.
    stage = stageFromStatus(bestActive.status);
    drivingEst = bestActive;
  } else {
    stage = brief.hasScopeSnapshot ? "shaping" : "intake";
    drivingEst = null;
  }

  // Name drift: the brief and its driving estimate name a different client
  // company, or a different contact person, or the client name carries an
  // embedded data-quality note. Compare like with like. This used to set the
  // brief's client company against the estimate's contact person, which can
  // never match, so every brief with both filled in was flagged, including the
  // example jobs every new workspace starts with.
  const estClient = drivingEst?.clientName ?? recEst?.clientName ?? null;
  const estContact = drivingEst?.contactName ?? recEst?.contactName ?? null;
  const clientDrift = namesDiffer(brief.clientName, estClient);
  const contactDrift = namesDiffer(brief.contactName, estContact);
  if (clientDrift || contactDrift || looksLikeDataNote(brief.clientName)) {
    flags.push(flag("name-drift"));
  }

  // Status-vocabulary disagreements (the "nothing reconciles" problem).
  if (brief.status === "promoted" && !brief.projectId) {
    flags.push(flag("status-promoted-no-project"));
  }
  if (brief.projectId && brief.status !== "promoted") {
    flags.push(flag("has-project-status-not-promoted"));
  }

  const isPromoted = stage === "promoted";
  const isTerminal = stage === "lost_expired";

  return {
    stage,
    stageLabel: LIFECYCLE_LABELS[stage],
    isPromoted,
    isTerminal,
    isActive: !isPromoted && !isTerminal,
    headlineTotalCents: drivingEst ? drivingEst.totalCents : null,
    headlineIsExpired,
    headlineIsDeclined,
    headlineEstimateNumber: drivingEst?.estimateNumber ?? null,
    pathsFilled: scenarios.filter((s) => s.estimate).length,
    pathsTotal: Math.max(3, scenarios.length),
    flags,
    productionPhase: isPromoted ? brief.project?.phase ?? null : null,
    productionDeleted: Boolean(
      brief.project && brief.project.deletedAt !== null && !isClosedProject(brief.project),
    ),
    productionClosed: Boolean(brief.project && isClosedProject(brief.project)),
    productionStateLabel: productionStateLabel(brief.project),
  };
}

/** Precise label for an off-active linked project. A job closed through Wrap
 *  also carries deletedAt, so it is named first; otherwise soft-delete wins
 *  because the production route 404s on it. A healthy closed/wrapped project
 *  must not read as "Archived". */
function productionStateLabel(project: DeriveProject | null): string | null {
  if (!project) return null;
  if (isClosedProject(project)) return "Closed";
  if (project.deletedAt !== null) return "Deleted";
  if (project.status === "archived") return "Archived";
  if (project.status === "closed") return "Closed";
  return null;
}

/** Which chip a derived deal belongs to (a deal is in exactly one). */
export function chipForDeal(deal: DerivedDeal): Exclude<ChipKey, "all"> {
  if (deal.isPromoted) return "promoted";
  if (deal.isTerminal) return "lost_expired";
  return "active";
}

export function countChips(deals: DerivedDeal[]): Record<ChipKey, number> {
  const counts: Record<ChipKey, number> = {
    all: deals.length,
    active: 0,
    promoted: 0,
    lost_expired: 0,
  };
  for (const deal of deals) counts[chipForDeal(deal)] += 1;
  return counts;
}

/** One-line next move shown on each row. */
export function nextMoveFor(deal: DerivedDeal): string {
  switch (deal.stage) {
    case "intake":
      return "Read the brief and set the scope: days, crew and gear.";
    case "shaping":
      return "Compare bid paths, then price the recommended scenario.";
    case "priced":
      return "Review the estimate and decide if it is ready to send.";
    case "proposed":
      return "Awaiting client response on the sent proposal.";
    case "awarded":
      return "Turn it into a project to start kickoff.";
    case "promoted":
      return "Open the production project to continue.";
    case "lost_expired":
      return deal.headlineIsDeclined
        ? "The client declined. Ask what would win it, or re-bid."
        : "Re-quote or revisit, the headline estimate has lapsed.";
  }
}

const PHASE_LABELS: Record<ProjectPhase, string> = {
  brief: "Brief",
  scope_bid: "Scope / Bid",
  awarded: "Awarded",
  pre_pro: "Pre-Production",
  shoot: "Shoot",
  post: "Post",
  wrap: "Wrap",
  closed: "Closed",
};

export function productionPhaseLabel(phase: string | null): string | null {
  if (!phase) return null;
  return PHASE_LABELS[phase as ProjectPhase] ?? phase;
}

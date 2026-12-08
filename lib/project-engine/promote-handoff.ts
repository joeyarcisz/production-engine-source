/**
 * Promotion handoff: carry the brief's structured intake into the project, and
 * keep the brief <-> project relationship reconcilable and traceable.
 *
 * Canonical source of truth after promotion: the Project and its structured
 * child records. The Brief + its ScopeSnapshots become a frozen origin
 * reference. The brief may keep changing, but those changes never silently flow
 * into the project, they surface as a "brief changed since promotion" flag and
 * reconciliation warnings, with an explicit operator re-sync.
 *
 * The pure builders/comparators here are unit-tested. seedHandoffRecords runs
 * post-commit, best-effort, so it can never break the core promotion.
 */

// ── Inputs (Prisma-agnostic) ───────────────────────────────────────────

export type ScopeSeverity = "low" | "medium" | "high" | string;

export interface ScopeRiskInput {
  id: string;
  text: string;
  severity: ScopeSeverity;
  mitigation: string | null;
}
export interface ScopeTextItem {
  id: string;
  text: string;
}
export interface HandoffSnapshot {
  risks: ScopeRiskInput[];
  assumptions: ScopeTextItem[];
  exclusions: ScopeTextItem[];
}

// ── Severity maps ──────────────────────────────────────────────────────

/** ScopeRiskSeverity (low/medium/high) -> SafetyRisk RiskSeverity (UPPER). */
export function toRiskSeverity(s: ScopeSeverity): "LOW" | "MEDIUM" | "HIGH" {
  if (s === "high") return "HIGH";
  if (s === "low") return "LOW";
  return "MEDIUM";
}

function clip(text: string, max = 120): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trim()}...` : t;
}

// ── ProjectRisk rows seeded from the brief (DoD 3 + feeds the AP, DoD 6) ──

export interface ProjectRiskSeed {
  findingKey: string;
  generatedBy: string;
  status: string;
  title: string;
  category: string;
  severity: string;
  probability: string;
  impact: string;
  reason: string;
  recommendedAction: string;
  sourceType: string;
  sourceId: string;
}

export function buildProjectRiskSeeds(snap: HandoffSnapshot): ProjectRiskSeed[] {
  const rows: ProjectRiskSeed[] = [];
  for (const r of snap.risks) {
    rows.push({
      findingKey: `brief_risk_${r.id}`,
      generatedBy: "brief_promotion",
      status: "open",
      title: clip(r.text),
      category: "scope",
      severity: r.severity === "high" || r.severity === "low" ? r.severity : "medium",
      probability: "medium",
      impact: r.severity === "high" || r.severity === "low" ? r.severity : "medium",
      reason: r.text,
      recommendedAction: r.mitigation?.trim() || "Confirm mitigation with the brief.",
      sourceType: "scope_risk",
      sourceId: r.id,
    });
  }
  // Assumptions to protect + boundary conditions (exclusions) carried as
  // structured items so they surface on the Protect surface, not just notes.
  for (const a of snap.assumptions) {
    rows.push({
      findingKey: `brief_assumption_${a.id}`,
      generatedBy: "brief_promotion",
      status: "open",
      title: clip(a.text),
      category: "assumption",
      severity: "low",
      probability: "medium",
      impact: "low",
      reason: `Assumption to protect, carried from the brief: ${a.text}`,
      recommendedAction: "Protect this assumption or flag the change.",
      sourceType: "scope_assumption",
      sourceId: a.id,
    });
  }
  for (const e of snap.exclusions) {
    rows.push({
      findingKey: `brief_boundary_${e.id}`,
      generatedBy: "brief_promotion",
      status: "open",
      title: clip(e.text),
      category: "boundary",
      severity: "low",
      probability: "low",
      impact: "medium",
      reason: `Boundary condition (out of scope), carried from the brief: ${e.text}`,
      recommendedAction: "Hold this boundary; treat additions as a change order.",
      sourceType: "scope_exclusion",
      sourceId: e.id,
    });
  }
  return rows;
}

export interface SafetyRiskSeed {
  sequence: string;
  description: string;
  severity: "LOW" | "MEDIUM" | "HIGH";
  mitigation: string;
  sortOrder: number;
}

export function buildSafetyRiskSeeds(risks: ScopeRiskInput[]): SafetyRiskSeed[] {
  return risks.map((r, idx) => ({
    sequence: "Pre-production",
    description: r.text,
    severity: toRiskSeverity(r.severity),
    mitigation: r.mitigation?.trim() || "Confirm mitigation with the brief.",
    sortOrder: idx,
  }));
}

// ── Brief <-> project reconciliation (DoD 4) ───────────────────────────

export interface ReconcileBrief {
  title: string;
  clientName: string | null;
  contactCompany: string | null;
  targetStartDate: Date | null;
  targetEndDate: Date | null;
  budgetHint: number | null;
}
export interface ReconcileProject {
  title: string;
  clientName: string | null;
  startDate: Date | null;
  endDate: Date | null;
  budgetLow: number | null;
  budgetHigh: number | null;
}
export interface ReconcileFlag {
  field: "title" | "client" | "dates" | "budget";
  label: string;
  briefValue: string;
  projectValue: string;
}

function dayStr(d: Date | null): string {
  return d ? d.toISOString().slice(0, 10) : "not set";
}
function diffStr(a: string | null, b: string | null): boolean {
  return Boolean(a && b && a.trim().toLowerCase() !== b.trim().toLowerCase());
}

/** Surface divergence between a promoted project and its originating brief on
 *  the shared fields, rather than letting them silently differ. */
export function reconcileBriefProject(
  brief: ReconcileBrief,
  project: ReconcileProject,
): ReconcileFlag[] {
  const flags: ReconcileFlag[] = [];

  if (diffStr(brief.title, project.title)) {
    flags.push({
      field: "title",
      label: "Title differs from the originating brief",
      briefValue: brief.title,
      projectValue: project.title,
    });
  }

  // Compare against the field that actually seeded project.clientName at
  // promotion (contact.company), so a brief whose free-text clientName differs
  // from its contact company does not read as a false divergence.
  const briefClient = brief.contactCompany ?? brief.clientName ?? null;
  if (diffStr(briefClient, project.clientName)) {
    flags.push({
      field: "client",
      label: "Client differs from the originating brief",
      briefValue: briefClient ?? "not set",
      projectValue: project.clientName ?? "not set",
    });
  }

  const startDiff =
    brief.targetStartDate && project.startDate
      ? dayStr(brief.targetStartDate) !== dayStr(project.startDate)
      : false;
  const endDiff =
    brief.targetEndDate && project.endDate
      ? dayStr(brief.targetEndDate) !== dayStr(project.endDate)
      : false;
  if (startDiff || endDiff) {
    flags.push({
      field: "dates",
      label: "Shoot dates differ from the originating brief",
      briefValue: `${dayStr(brief.targetStartDate)} to ${dayStr(brief.targetEndDate)}`,
      projectValue: `${dayStr(project.startDate)} to ${dayStr(project.endDate)}`,
    });
  }

  // Budget: flag when the brief's budget signal sits outside the project's
  // contracted range (or when one side is set and they clearly disagree).
  if (
    brief.budgetHint != null &&
    (project.budgetLow != null || project.budgetHigh != null)
  ) {
    const low = project.budgetLow ?? project.budgetHigh ?? 0;
    const high = project.budgetHigh ?? project.budgetLow ?? 0;
    const outside = brief.budgetHint < low || brief.budgetHint > high;
    if (outside) {
      flags.push({
        field: "budget",
        label: "Budget signal differs from the project budget",
        briefValue: `$${brief.budgetHint.toLocaleString()} (brief)`,
        projectValue: `$${low.toLocaleString()} to $${high.toLocaleString()} (project)`,
      });
    }
  }

  return flags;
}

/**
 * Whether the originating brief has meaningfully changed since promotion.
 * Promotion writes the brief (sets projectId + status, bumping Brief.updatedAt)
 * a moment AFTER it creates the project, so a naive `briefUpdatedAt > createdAt`
 * is true on every fresh promotion. A margin ignores that self-write; a real
 * later edit or a scope correction is always well past it.
 */
export function briefChangedSincePromotion(
  briefUpdatedAt: Date | null,
  scopeCorrectionAt: Date | null,
  promotedAt: Date | null,
  marginMs = 60_000,
): boolean {
  if (!promotedAt) return false;
  const threshold = promotedAt.getTime() + marginMs;
  const edited = briefUpdatedAt ? briefUpdatedAt.getTime() > threshold : false;
  const corrected = scopeCorrectionAt
    ? scopeCorrectionAt.getTime() > threshold
    : false;
  return edited || corrected;
}

// ── Deliverable versioning + legal copy carry (DoD 2) ──────────────────
//
// The brief's deliverable matrix carries real `versions`, `aspect`, `runtime`,
// `language`, and `legalCopy`. Promotion materializes those into structured
// VersionVariant + LegalCopyVariant rows so the traffic/versions view shows
// them instead of "none". The matrix has NO usage-rights window data
// (territory / dates / media scope), so RightsWindow is intentionally left
// unset, that field was never captured on the brief.

export type DeliveryLane =
  | "broadcast"
  | "ctv"
  | "paid_social"
  | "organic_social"
  | "web"
  | "ecommerce"
  | "in_store"
  | "internal"
  | "creator_handoff"
  | "other";

/** Parse a free-text runtime ("0:30", ":30", "30s", "30") into whole seconds. */
export function parseRuntimeSeconds(runtime: string | null | undefined): number {
  if (!runtime) return 0;
  const mmss = runtime.match(/(\d+)\s*:\s*(\d+)/);
  if (mmss) return parseInt(mmss[1], 10) * 60 + parseInt(mmss[2], 10);
  const n = runtime.match(/\d+/);
  return n ? parseInt(n[0], 10) : 0;
}

/**
 * Map a deliverable platform to a delivery lane. The matrix `platform` is the
 * closed DELIVERABLE_PLATFORMS enum (snake_case tokens), so this is an exhaustive
 * record over those tokens, not a free-text guess. Social platforms default to
 * organic_social (the brief does not say whether the buy is paid); anything
 * unexpected falls to "other". The producer refines the lane in the versions
 * view. Keep this in sync with DELIVERABLE_PLATFORMS in lib/scope-engine-types.
 */
const PLATFORM_TO_LANE: Record<string, DeliveryLane> = {
  broadcast: "broadcast",
  ctv: "ctv",
  youtube: "organic_social",
  meta: "organic_social",
  tiktok: "organic_social",
  paid_social: "paid_social",
  owned_social: "organic_social",
  paid_display: "web",
  paid_search: "web",
  out_of_home: "other",
  in_store: "in_store",
  internal: "internal",
  other: "other",
};

export function deriveDeliveryLane(platform: string | null | undefined): DeliveryLane {
  return PLATFORM_TO_LANE[(platform ?? "").toLowerCase().trim()] ?? "other";
}

export interface MatrixRowLike {
  platform: string;
  aspect: string;
  runtime: string;
  language: string;
  versions: number;
  legalCopy: string | null;
}

export interface VersionVariantSeed {
  label: string;
  runtimeSeconds: number;
  aspectRatio: string;
  language: string;
  legalState: string;
  deliveryLane: DeliveryLane;
  versionTag: string;
}

/** Cap on versions materialized per deliverable, so a bad matrix value cannot
 *  spray thousands of rows. Real deliverables carry a handful of versions. */
export const MAX_VERSIONS_PER_DELIVERABLE = 50;

/** One VersionVariant per declared version on the matrix row (at least one,
 *  capped at MAX_VERSIONS_PER_DELIVERABLE). */
export function buildVersionVariantSeeds(row: MatrixRowLike): VersionVariantSeed[] {
  const count = Math.min(
    MAX_VERSIONS_PER_DELIVERABLE,
    Math.max(1, Math.floor(row.versions) || 1),
  );
  const lane = deriveDeliveryLane(row.platform);
  const runtimeSeconds = parseRuntimeSeconds(row.runtime);
  const aspectRatio = row.aspect?.trim() || "TBD";
  const language = row.language?.trim() || "EN";
  return Array.from({ length: count }, (_unused, i) => {
    const tag = `v${String(i + 1).padStart(2, "0")}`;
    return {
      label: count > 1 ? `${row.platform} ${tag}` : row.platform,
      runtimeSeconds,
      aspectRatio,
      language,
      legalState: row.legalCopy ? "pending" : "none",
      deliveryLane: lane,
      versionTag: tag,
    };
  });
}

import type { Prisma, ProjectStatus, ProjectPhase } from "@prisma/client";

/**
 * Projects that are open, or were finished through Wrap's Close project.
 * Closing stamps `deletedAt` along with `closedAt` so a finished job leaves
 * every active list, but what it left behind keeps running: usage rights
 * still expire and need renewing. A read about that uses this instead of
 * `deletedAt: null`, which would also drop the closed job. A project moved to
 * Deleted from the Projects list stays out.
 */
export const OPEN_OR_CLOSED_PROJECT_WHERE = {
  OR: [{ deletedAt: null }, { phase: "closed" }],
} satisfies Prisma.ProjectWhereInput;

/**
 * The row-side form of the same line: closed through Wrap, not moved to
 * Deleted. Both stamp `deletedAt`; only Close sets the phase. The difference
 * matters where a record outlives its job. A brief whose job was closed is that
 * job's record and reads only, but a brief whose job was deleted goes back to
 * being a live bid that promote re-links.
 */
export function isClosedProject(project: {
  deletedAt: Date | string | null;
  phase: string | null;
}): boolean {
  return Boolean(project.deletedAt) && project.phase === "closed";
}

const STATUS_TO_PHASE: Record<ProjectStatus, ProjectPhase> = {
  pre_production: "pre_pro",
  production: "shoot",
  post_production: "post",
  wrap: "wrap",
  closed: "closed",
  // Deprecated lifecycle value: kept for one migration cycle because
  // Postgres cannot DROP VALUE on an enum without rebuilding the type.
  // No live rows still carry this status (backfilled to "closed" in the
  // soft-delete convergence migration). Maps to the same target phase
  // so anything that still receives an "archived" row from a stale cache
  // continues to render correctly.
  archived: "closed",
  // PE seam: the twin's pre-clone ProjectStatus values (module 2 era) are
  // unioned with the donor lifecycle vocabulary; map them onto the nearest
  // donor phase so Record<ProjectStatus, ProjectPhase> stays exhaustive.
  ACTIVE: "pre_pro",
  COMPLETE: "closed",
  ARCHIVED: "closed",
};

export function statusToPhase(status: ProjectStatus): ProjectPhase {
  return STATUS_TO_PHASE[status];
}

const PHASE_LABELS: Record<ProjectPhase, string> = {
  brief: "Brief",
  scope_bid: "Scope & Bid",
  awarded: "Awarded",
  pre_pro: "Pre-Production",
  shoot: "Shoot",
  post: "Post",
  wrap: "Wrap",
  closed: "Closed",
};

export function phaseLabel(phase: ProjectPhase): string {
  return PHASE_LABELS[phase];
}

const PHASE_ORDER: ProjectPhase[] = [
  "brief",
  "scope_bid",
  "awarded",
  "pre_pro",
  "shoot",
  "post",
  "wrap",
  "closed",
];

export function phaseOrder(phase: ProjectPhase): number {
  return PHASE_ORDER.indexOf(phase);
}

export const ALL_PHASES = PHASE_ORDER;

/**
 * Phases where the system can surface phase-aware guidance before or after
 * movement. This is informational only: phase navigation stays freely
 * available unless a separate destructive, external, financial, or legal /
 * safety certification action is being performed.
 *
 * Currently evaluates advances into every production phase as guidance.
 *
 * Implementation lives in `lib/project-phase-gate.ts` (server-only) so
 * client components can import the pure phase utilities above without
 * dragging Prisma into the client bundle.
 */
export const GATED_PHASE_TARGETS = new Set<ProjectPhase>([
  "scope_bid",
  "awarded",
  "pre_pro",
  "shoot",
  "post",
  "wrap",
  "closed",
]);

export interface PhaseBlocker {
  kind: "hold" | "approval" | "command_blocker" | "phase_requirement";
  id: string;
  reason: string;
  severity?: string;
}

export interface PhaseAdvanceCheck {
  /** Compatibility flag for older phase-gate payloads; always false for normal movement. */
  gated: boolean;
  /** Phase movement remains allowed for non-destructive project work. */
  allowed: boolean;
  /** Advisory items surfaced alongside the move. */
  blockers: PhaseBlocker[];
  /** Full deterministic guidance result when evaluated. */
  phaseGate?: unknown;
}

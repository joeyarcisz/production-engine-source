/**
 * Server-only phase guidance logic.
 *
 * Phase navigation is advisory. The command-center can still evaluate
 * structured project state and target-phase suggestions, but those findings
 * must not prevent a producer from moving work forward.
 */
import type { ProjectPhase } from "@prisma/client";
import {
  GATED_PHASE_TARGETS,
  type PhaseAdvanceCheck,
  type PhaseBlocker,
} from "./project-phase";
import { evaluateProjectBlockers } from "./production-intelligence/blockers/evaluate-project-blockers";
import { evaluatePhaseGate } from "./production-intelligence/phase-gates/evaluate-phase-gate";
import { loadProjectCommandState } from "./production-intelligence/load-project-command-state";

export async function canAdvancePhase(
  projectId: string,
  target: ProjectPhase,
): Promise<PhaseAdvanceCheck> {
  if (!GATED_PHASE_TARGETS.has(target)) {
    return { gated: false, allowed: true, blockers: [] };
  }

  const state = await loadProjectCommandState(projectId);
  const commandBlockers = evaluateProjectBlockers(state);
  const phaseGate = evaluatePhaseGate(state, target, commandBlockers);

  const blockers: PhaseBlocker[] = [
    ...phaseGate.criticalBlockers.map((blocker) => ({
      kind: "command_blocker" as const,
      id: blocker.id,
      reason: blocker.title,
      severity: blocker.severity,
    })),
    ...phaseGate.requirements
      .filter(
        (requirement) =>
          requirement.status === "blocked" || requirement.status === "missing",
      )
      .map((requirement) => ({
        kind: "phase_requirement" as const,
        id: requirement.key,
        reason: requirement.reason ?? requirement.label,
        severity: requirement.severity,
      })),
  ];

  return {
    gated: false,
    allowed: true,
    blockers,
    phaseGate: {
      ...phaseGate,
      allowed: true,
      requiresOverride: false,
      advisoryOnly: true,
    },
  };
}

import type { ScopePacketRisk } from "../scope-engine-types";

/** Surface only the fixed advisory review messages from saved estimate notes. */
export function estimateReviewRisks(scenarios: readonly {
  label: string;
  estimate: { notes: string | null } | null;
}[]): ScopePacketRisk[] {
  return scenarios.flatMap(scenario => {
    if (!scenario.estimate?.notes) return [];
    try {
      const notes = JSON.parse(scenario.estimate.notes) as { warnings?: unknown } | null;
      if (!Array.isArray(notes?.warnings)) return [];
      return notes.warnings
        .filter((warning): warning is string => typeof warning === "string" &&
          (warning.startsWith("Scope review:") || warning.startsWith("Automated scope review was unavailable.")))
        .map(text => ({ text: `Scenario ${scenario.label}: ${text}`, severity: "medium" as const }));
    } catch {
      return [];
    }
  });
}

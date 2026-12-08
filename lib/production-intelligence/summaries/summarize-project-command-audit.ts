import type { ProjectCommandAudit } from "../types";

export function summarizeProjectCommandAudit(audit: ProjectCommandAudit): string {
  const criticalBlockers = audit.blockers.filter((blocker) => blocker.severity === "critical").length;
  const topWeakCategory = [...audit.readiness.categories].sort((a, b) => a.score - b.score)[0];
  const topRisk = audit.risks[0];
  const decision = audit.decisions[0];

  if (criticalBlockers > 0) {
    return `This project can keep moving, with ${criticalBlockers} high-consequence warning${criticalBlockers === 1 ? "" : "s"} worth reviewing soon. ${topWeakCategory?.label ?? "Readiness"} is currently the weakest area.`;
  }

  if (audit.readiness.overallScore < 65) {
    return `Readiness is ${audit.readiness.overallScore}%, with suggested items remaining in ${topWeakCategory?.label ?? "the project"}. ${topRisk ? `Worth reviewing: ${topRisk.title.toLowerCase()}.` : "The next useful move should stay phase-aware."}`;
  }

  if (audit.risks.length > 0 || audit.decisions.length > 0) {
    return `This project can keep moving, but the system sees ${audit.risks.length} risk${audit.risks.length === 1 ? "" : "s"} and ${audit.decisions.length} decision${audit.decisions.length === 1 ? "" : "s"} needing attention${decision ? `, starting with: ${decision.title}` : ""}.`;
  }

  return `This project is in a relatively clean state at ${audit.readiness.overallScore}% readiness. Continue monitoring budget accuracy, source-record freshness, and the next phase-aware move.`;
}

export function momentumText(value: string | null | undefined): string {
  if (!value) return "";

  return value
    .replace(/\bGate:\s*Blocked\b/gi, "Readiness: suggested items remain")
    .replace(/\bgate\s*blocked\b/gi, "suggested items remain")
    .replace(/\breadiness\s*lock\b/gi, "readiness guidance")
    .replace(/\bphase\s*gate\b/gi, "phase guidance")
    .replace(/\bcompletion\s*gate\b/gi, "completion guidance")
    .replace(/\bapproval\s*hold\b/gi, "approval item")
    .replace(/\bworkflow\s*hold\b/gi, "workflow note")
    .replace(/\bcritical\s+blockers\b/gi, "high-consequence warnings")
    .replace(/\bcritical\s+blocker\b/gi, "high-consequence warning")
    .replace(/\bblockers\b/gi, "guidance items")
    .replace(/\bblocker\b/gi, "guidance item")
    .replace(/\bBlocked\b/g, "Needs attention")
    .replace(/\bblocked\b/g, "needs attention")
    .replace(/\bUnauthorized\b/g, "Needs approval")
    .replace(/\bunauthorized\b/g, "needs approval")
    .replace(/\bAt risk\b/gi, "Worth reviewing")
    .replace(/\bRequired\s+before\s+continuing\b/gi, "Recommended before the next step")
    .replace(/\bCannot\s+proceed\b/gi, "Worth confirming before this action")
    .replace(/\bMust\s+complete\s+before\b/gi, "Recommended before")
    .replace(/\bPrevent transition\b/gi, "Can improve phase confidence")
    .replace(/\bHard dependency\b/gi, "Useful dependency")
    .replace(/\bIncomplete\b/g, "Still open")
    .replace(/\bincomplete\b/g, "still open");
}

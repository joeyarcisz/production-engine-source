import type { AccuracyIssue, ProjectBlocker, ProjectCommandState, ProjectDecision, ProjectRisk } from "../types";
import {
  approvedClientPriceCents,
  detectProductionSignals,
  isProductionGuidanceActive,
  isoDate,
  projectedBudgetCents,
  slugId,
  sourceRecord,
} from "../utils";

function decision(params: Omit<ProjectDecision, "id" | "projectId" | "auditTrail" | "status"> & {
  state: ProjectCommandState;
  id: string;
}): ProjectDecision {
  return {
    id: slugId("decision", params.id),
    projectId: params.state.project.projectId,
    title: params.title,
    reason: params.reason,
    options: params.options,
    recommendedOption: params.recommendedOption,
    financialImpact: params.financialImpact,
    scheduleImpact: params.scheduleImpact,
    safetyImpact: params.safetyImpact,
    requiredByDate: params.requiredByDate,
    ownerId: params.ownerId,
    ownerLabel: params.ownerLabel ?? params.state.project.producer ?? "Producer",
    status: "open",
    sourceRecords: params.sourceRecords,
    auditTrail: [
      {
        at: new Date().toISOString(),
        actor: "system",
        action: "generated",
        note: "Deterministic command audit created this decision item.",
      },
    ],
  };
}

export function evaluateRequiredDecisions(
  state: ProjectCommandState,
  blockers: ProjectBlocker[] = [],
  risks: ProjectRisk[] = [],
  accuracyIssues: AccuracyIssue[] = [],
): ProjectDecision[] {
  const { projectId } = state.project;
  const signals = detectProductionSignals(state);
  const decisions: ProjectDecision[] = [];
  const firstShootDate = state.scheduleDays[0]?.date ?? state.callSheets[0]?.shootDate;
  const requiredByDate = isoDate(firstShootDate);
  const criticalBlockers = blockers.filter((blocker) => blocker.severity === "critical");
  const productionGuidanceActive = isProductionGuidanceActive(state);

  if (productionGuidanceActive && (signals.hasPyro || signals.hasFirearms || signals.hasDrone || signals.hasStunts)) {
    decisions.push(
      decision({
        state,
        id: "safety_authority",
        title: "Name who can stop the shoot for safety",
        reason: "Specialty-risk production benefits from a named person with authority to stop work and coordinate mitigation.",
        options: [
          "Assign safety coordinator with stop-work authority",
          "Use specialty vendor as safety authority and document escalation",
          "Remove specialty-risk work from scope",
        ],
        recommendedOption: "Assign safety coordinator with stop-work authority",
        financialImpact: "May add safety/vendor cost, but avoids uncontrolled exposure.",
        scheduleImpact: "Useful before final call sheets and shoot-day clearance.",
        safetyImpact: "High. This controls pyro/firearms/drone/stunt risk.",
        requiredByDate,
        sourceRecords: [
          sourceRecord(projectId, "safety_plan", "Safety plan", state.safetyPlan?.id, "safety"),
          sourceRecord(projectId, "project_crew", "Crew", undefined, "crew"),
        ],
      }),
    );
  }

  if (criticalBlockers.length > 0 && ["pre_pro", "shoot"].includes(state.project.phase)) {
    decisions.push(
      decision({
        state,
        id: "shoot_high_consequence_review",
        title: "Decide how to handle the serious shoot risks",
        reason: `${criticalBlockers.length} high-consequence warning${criticalBlockers.length === 1 ? "" : "s"} exist.`,
        options: [
          "Handle the warnings before shoot work",
          "Proceed while assigning owners and documenting the plan",
          "Change scope/date to reduce exposure",
        ],
        recommendedOption: "Handle the warnings before shoot work",
        financialImpact: "May prevent rework, claims, overtime, or uninsured loss.",
        scheduleImpact: "May affect shoot timing.",
        safetyImpact: "High where warnings involve safety, legal, insurance, permits, or call sheets.",
        requiredByDate,
        sourceRecords: criticalBlockers.slice(0, 5).flatMap((blocker) =>
          blocker.sourceRecord ? [blocker.sourceRecord] : [],
        ),
      }),
    );
  }

  const budgetProjected = projectedBudgetCents(state);
  const clientPrice = approvedClientPriceCents(state);
  const headerHigh = state.project.budgetHigh ? state.project.budgetHigh * 100 : null;
  if (
    (budgetProjected && clientPrice && budgetProjected > clientPrice) ||
    (budgetProjected && headerHigh && Math.abs(budgetProjected - headerHigh) > headerHigh * 0.15)
  ) {
    decisions.push(
      decision({
        state,
        id: "budget_authority",
        title: "Settle the budget before you start spending",
        reason: "Budget math is conflicting or projected spend exceeds approved price.",
        options: [
          "Use project budget panel as source of truth and update header",
          "Use signed estimate/client price as source of truth and cut projected costs",
          "Submit change order / variance for approval",
        ],
        recommendedOption: "Submit change order / variance for approval",
        financialImpact: "High. Determines margin, client billing, and spend authority.",
        scheduleImpact: "May affect vendor commitments and crew confirmations.",
        safetyImpact: "Low unless cuts affect safety/vendor coverage.",
        requiredByDate,
        sourceRecords: [
          sourceRecord(projectId, "project", "Project header", projectId, "overview"),
          ...(state.projectBudget ? [sourceRecord(projectId, "budget", "Project budget", state.projectBudget.id, "budget")] : []),
        ],
      }),
    );
  }

  const postExcludedInNotes = /\bpost\s+(excluded|not included|out of scope)\b/i.test(
    [state.project.description, state.project.notes, state.project.deliverableNotes].filter(Boolean).join(" "),
  );
  if (postExcludedInNotes && state.deliverables.length > 0) {
    decisions.push(
      decision({
        state,
        id: "post_scope_conflict",
        title: "Confirm whether post is part of the job",
        reason: "Project text appears to exclude post, but deliverables exist.",
        options: [
          "Keep post excluded and mark deliverables as reference/client-supplied",
          "Add post scope and budget",
          "Split post into a separate project/change order",
        ],
        recommendedOption: "Confirm scope in writing before post work starts",
        financialImpact: "Potential unbilled post labor or change-order revenue.",
        scheduleImpact: "Affects handoff, edit timeline, and client expectations.",
        safetyImpact: "Low.",
        sourceRecords: [
          sourceRecord(projectId, "project", "Project scope text", projectId, "overview"),
          sourceRecord(projectId, "deliverable", "Deliverables", undefined, "portal"),
        ],
      }),
    );
  }

  if (productionGuidanceActive && signals.hasDrone) {
    decisions.push(
      decision({
        state,
        id: "drone_operator_model",
        title: "Decide who flies the drone and who insures it",
        reason: "Drone signals are present and the project needs clarity on pilot, gear, permit, and insurance ownership.",
        options: [
          "Book certified drone vendor with COI",
          "Use internal operator only after pilot/insurance review",
          "Remove drone from shoot plan",
        ],
        recommendedOption: "Book certified drone vendor with COI",
        financialImpact: "Adds vendor cost but reduces liability ambiguity.",
        scheduleImpact: "Useful before airspace/location review.",
        safetyImpact: "High.",
        requiredByDate,
        sourceRecords: [
          sourceRecord(projectId, "project_equipment", "Drone / aerial requirement", undefined, "equipment"),
          sourceRecord(projectId, "insurance_request", "Drone insurance", undefined, "safety"),
        ],
      }),
    );
  }

  if (accuracyIssues.some((issue) => issue.severity === "critical")) {
    decisions.push(
      decision({
        state,
        id: "accuracy_authority",
        title: "Decide which numbers are right",
        reason: "High-consequence data conflicts exist and downstream guidance should not trust stale fields.",
        options: [
          "Correct stale header fields from detailed modules",
          "Correct detailed modules from signed source documents",
          "Keep moving while source-of-truth review is assigned",
        ],
        recommendedOption: "Assign source-of-truth review and update stale fields",
        financialImpact: "Prevents budget and billing mistakes.",
        scheduleImpact: "May slow current transition but avoids wrong-call execution.",
        safetyImpact: "Potentially high when conflicts affect shoot dates, safety, or insurance.",
        sourceRecords: accuracyIssues.slice(0, 5).flatMap((issue) => issue.evidence),
      }),
    );
  }

  if (risks.some((item) => item.category === "Vendor dependency" && item.severity !== "low")) {
    decisions.push(
      decision({
        state,
        id: "vendor_commitment_strategy",
        title: "Decide which vendors to book",
        reason: "Vendor dependencies are not yet converted into committed support.",
        options: [
          "Convert priority quotes into commitments now",
          "Keep alternates as backup options until budget is confirmed",
          "Reduce vendor-dependent scope",
        ],
        recommendedOption: "Convert priority quotes into commitments now",
        financialImpact: "May increase committed spend.",
        scheduleImpact: "Reduces late vendor availability risk.",
        safetyImpact: "Medium where vendor owns safety-critical service.",
        requiredByDate,
        sourceRecords: state.vendorQuotes.slice(0, 5).map((quote) =>
          sourceRecord(projectId, "vendor_quote", quote.description, quote.id, "budget"),
        ),
      }),
    );
  }

  const unique = new Map<string, ProjectDecision>();
  for (const item of decisions) unique.set(item.id, item);
  return [...unique.values()];
}

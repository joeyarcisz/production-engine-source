import type { ProjectBlocker, ProjectCommandState, ProjectRisk, Severity } from "../types";
import {
  approvedClientPriceCents,
  detectProductionSignals,
  isProductionGuidanceActive,
  isoDate,
  projectedBudgetCents,
  slugId,
  sortRisks,
  sourceRecord,
  statusOpen,
} from "../utils";

function risk(params: Omit<ProjectRisk, "id" | "projectId"> & { state: ProjectCommandState; id: string }): ProjectRisk {
  return {
    id: slugId("risk", params.id),
    projectId: params.state.project.projectId,
    title: params.title,
    category: params.category,
    severity: params.severity,
    probability: params.probability,
    impact: params.impact,
    reason: params.reason,
    evidence: params.evidence,
    recommendedAction: params.recommendedAction,
    ownerId: params.ownerId,
    ownerLabel: params.ownerLabel,
    dueDate: params.dueDate,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
  };
}

function blockerRiskSeverity(blocker: ProjectBlocker): Severity {
  return blocker.severity === "critical" ? "critical" : blocker.severity === "high" ? "high" : "medium";
}

export function evaluateProjectRisks(
  state: ProjectCommandState,
  blockers: ProjectBlocker[] = [],
): ProjectRisk[] {
  const { projectId } = state.project;
  const signals = detectProductionSignals(state);
  const risks: ProjectRisk[] = [];
  const firstShootDate = state.scheduleDays[0]?.date ?? state.callSheets[0]?.shootDate;
  const dueDate = isoDate(firstShootDate);
  const productionGuidanceActive = isProductionGuidanceActive(state);

  for (const blocker of blockers.slice(0, 8)) {
    risks.push(
      risk({
        state,
        id: `blocker_${blocker.id}`,
        title: `${blocker.title} may affect ${blocker.requiredBefore}`,
        category:
          blocker.title.toLowerCase().includes("coi") || blocker.title.toLowerCase().includes("insurance")
            ? "Legal / Insurance"
            : blocker.title.toLowerCase().includes("permit") || blocker.title.toLowerCase().includes("marshal")
              ? "Safety"
              : blocker.title.toLowerCase().includes("call sheet")
                ? "Schedule"
                : "Data accuracy",
        severity: blockerRiskSeverity(blocker),
        probability: "high",
        impact: blocker.severity === "critical" ? "high" : "medium",
        reason: blocker.reason,
        evidence: blocker.sourceRecord ? [{ ...blocker.sourceRecord, detail: blocker.reason }] : [],
        recommendedAction: `Address this guidance item: ${blocker.title}.`,
        ownerId: blocker.ownerId,
        ownerLabel: blocker.ownerLabel,
        dueDate: blocker.dueDate,
        sourceType: blocker.sourceRecord?.type,
        sourceId: blocker.sourceRecord?.id,
      }),
    );
  }

  const overdueTasks = state.tasks.filter((task) => {
    if (!task.dueDate || !statusOpen(task.status)) return false;
    return task.dueDate.getTime() < Date.now();
  });
  if (overdueTasks.length > 0) {
    risks.push(
      risk({
        state,
        id: "overdue_tasks",
        title: "Overdue tasks may create phase pressure",
        category: "Schedule",
        severity: overdueTasks.some((task) => task.isCritical) ? "high" : "medium",
        probability: "high",
        impact: overdueTasks.some((task) => task.isCritical) ? "high" : "medium",
        reason: `${overdueTasks.length} open task${overdueTasks.length === 1 ? "" : "s"} are past due.`,
        evidence: overdueTasks.slice(0, 5).map((task) => ({
          ...sourceRecord(projectId, "task", task.title, task.id, "tasks"),
          detail: task.dueDate ? `Due ${isoDate(task.dueDate)}` : undefined,
        })),
        recommendedAction: "Reassign overdue items or adjust the timing after the owner confirms the recovery path.",
      }),
    );
  }

  const scheduleDayCount = state.scheduleDays.length;
  const callSheetCount = state.callSheets.length;
  if (productionGuidanceActive && scheduleDayCount > 0 && callSheetCount !== scheduleDayCount) {
    risks.push(
      risk({
        state,
        id: "schedule_call_sheet_mismatch",
        title: "Schedule day count does not match call sheet count",
        category: "Data accuracy",
        severity: "high",
        probability: "high",
        impact: "high",
        reason: `Project has ${scheduleDayCount} schedule day${scheduleDayCount === 1 ? "" : "s"} and ${callSheetCount} call sheet${callSheetCount === 1 ? "" : "s"}.`,
        evidence: [
          sourceRecord(projectId, "schedule", "Schedule", undefined, "schedule"),
          sourceRecord(projectId, "call_sheet", "Call sheets", undefined, "callsheets"),
        ],
        recommendedAction: "Create missing call sheets or reconcile orphan call sheets before distribution if shoot work is still ahead.",
      }),
    );
  }

  if (state.project.startDate && state.project.endDate && state.project.endDate < state.project.startDate) {
    risks.push(
      risk({
        state,
        id: "project_date_order",
        title: "Project date order needs review",
        category: "Data accuracy",
        severity: "critical",
        probability: "high",
        impact: "high",
        reason: "The project header shows an end date earlier than the start date.",
        evidence: [
          {
            ...sourceRecord(projectId, "project", "Project header", projectId, "overview"),
            detail: `Start ${isoDate(state.project.startDate)}, end ${isoDate(state.project.endDate)}`,
          },
        ],
        recommendedAction: "Correct project start/end dates before relying on phase forecasts.",
      }),
    );
  }

  const latestShootDate =
    state.callSheets[state.callSheets.length - 1]?.shootDate ??
    state.scheduleDays[state.scheduleDays.length - 1]?.date;
  if (productionGuidanceActive && state.project.endDate && latestShootDate && state.project.endDate < latestShootDate) {
    risks.push(
      risk({
        state,
        id: "project_end_before_shoot",
        title: "Project end date appears earlier than shoot date",
        category: "Data accuracy",
        severity: "critical",
        probability: "high",
        impact: "high",
        reason: "The header end date is earlier than the production schedule.",
        evidence: [
          {
            ...sourceRecord(projectId, "project", "Project header", projectId, "overview"),
            detail: `End ${isoDate(state.project.endDate)}, latest shoot ${isoDate(latestShootDate)}`,
          },
        ],
        recommendedAction: "Update the project end date or reconcile the schedule source.",
      }),
    );
  }

  const budgetProjected = projectedBudgetCents(state);
  const clientPrice = approvedClientPriceCents(state);
  const headerBudgetHigh = state.project.budgetHigh ? state.project.budgetHigh * 100 : null;
  if (budgetProjected && headerBudgetHigh && Math.abs(budgetProjected - headerBudgetHigh) > headerBudgetHigh * 0.15) {
    risks.push(
      risk({
        state,
        id: "header_budget_conflict",
        title: "Header budget and budget panel appear to disagree",
        category: "Budget",
        severity: "high",
        probability: "high",
        impact: "high",
        reason: `Budget panel projects $${Math.round(budgetProjected / 100).toLocaleString()}, while header high budget is $${Math.round(headerBudgetHigh / 100).toLocaleString()}.`,
        evidence: [
          sourceRecord(projectId, "project", "Project header", projectId, "overview"),
          ...(state.projectBudget ? [sourceRecord(projectId, "budget", "Project budget", state.projectBudget.id, "budget")] : []),
        ],
        recommendedAction: "Reconcile which budget is authoritative and update the stale field.",
      }),
    );
  }

  if (budgetProjected && clientPrice && budgetProjected > clientPrice) {
    risks.push(
      risk({
        state,
        id: "projected_overrun",
        title: "Projected spend exceeds approved client price",
        category: "Budget",
        severity: "high",
        probability: "medium",
        impact: "high",
        reason: `Projected cost is $${Math.round(budgetProjected / 100).toLocaleString()} against approved client price $${Math.round(clientPrice / 100).toLocaleString()}.`,
        evidence: [
          ...(state.projectBudget ? [sourceRecord(projectId, "budget", "Project budget", state.projectBudget.id, "budget")] : []),
        ],
        recommendedAction: "Prepare a budget discrepancy report and decide whether to cut scope or request a change order.",
      }),
    );
  }

  const openChangeOrders = state.changeOrders.filter((order) => ["draft", "submitted"].includes(order.status));
  if (openChangeOrders.length > 0) {
    risks.push(
      risk({
        state,
        id: "open_change_orders",
        title: "Open change orders can change budget authority",
        category: "Budget",
        severity: "medium",
        probability: "medium",
        impact: "medium",
        reason: `${openChangeOrders.length} change order${openChangeOrders.length === 1 ? "" : "s"} are not final.`,
        evidence: openChangeOrders.map((order) => ({
          ...sourceRecord(projectId, "change_order", order.title, order.id, "budget"),
          detail: order.status,
        })),
        recommendedAction: "Get client approval or explicitly exclude the change from the live production budget.",
      }),
    );
  }

  if (productionGuidanceActive && (signals.hasPyro || signals.hasFirearms)) {
    const hasFireOfficer = state.projectCrew.some((crew) =>
      /fire safety|safety officer|safety coordinator|armorer|pyro/i.test(`${crew.role} ${crew.name}`),
    );
    if (!hasFireOfficer) {
      risks.push(
        risk({
          state,
          id: "missing_specialty_safety_owner",
          title: "Specialty safety authority is not visible",
          category: "Safety",
          severity: "critical",
          probability: "high",
          impact: "high",
          reason: "Pyro/firearms work carries high consequence and benefits from a named safety coordinator, fire safety officer, armorer, or specialty vendor authority.",
          evidence: [sourceRecord(projectId, "project_crew", "Crew", undefined, "crew")],
          recommendedAction: "Assign safety authority and document who can stop work.",
          dueDate,
        }),
      );
    }
  }

  if (productionGuidanceActive && signals.hasMinors) {
    risks.push(
      risk({
        state,
        id: "minor_compliance_review",
        title: "Minor/youth talent rules are worth reviewing",
        category: "Legal / Insurance",
        severity: "high",
        probability: "medium",
        impact: "high",
        reason: "The project contains youth/minor signals. State-specific work-hour, guardian, release, and set-safety details should be confirmed before active shoot work.",
        evidence: [sourceRecord(projectId, "project_cast", "Cast / Talent", undefined, "cast")],
        recommendedAction: "Run a minor-work compliance checklist and collect guardian/release records.",
      }),
    );
  }

  const unconfirmedCrew = state.projectCrew.filter(
    (crew) => !["booked", "paid"].includes((crew.bookingStatus ?? "").toLowerCase()),
  );
  if (unconfirmedCrew.length > 0 && productionGuidanceActive) {
    risks.push(
      risk({
        state,
        id: "crew_holds_not_booked",
        title: "Crew confirmations may fail late",
        category: "Crew",
        severity: unconfirmedCrew.length > 3 ? "high" : "medium",
        probability: "medium",
        impact: "high",
        reason: `${unconfirmedCrew.length} crew assignment${unconfirmedCrew.length === 1 ? "" : "s"} are not booked/paid.`,
        evidence: unconfirmedCrew.slice(0, 6).map((crew) =>
          sourceRecord(projectId, "project_crew", `${crew.role}: ${crew.name}`, crew.id, "crew"),
        ),
        recommendedAction: "Convert holds to bookings or replace unconfirmed roles.",
      }),
    );
  }

  const unconfirmedVendors = state.vendorQuotes.filter((quote) => ["draft", "open"].includes(quote.status));
  if (unconfirmedVendors.length > 0) {
    risks.push(
      risk({
        state,
        id: "vendor_quotes_not_committed",
        title: "Vendor quotes are not commitments",
        category: "Vendor dependency",
        severity: "medium",
        probability: "medium",
        impact: "medium",
        reason: `${unconfirmedVendors.length} vendor quote${unconfirmedVendors.length === 1 ? "" : "s"} remain open.`,
        evidence: unconfirmedVendors.slice(0, 5).map((quote) =>
          sourceRecord(projectId, "vendor_quote", quote.description, quote.id, "budget"),
        ),
        recommendedAction: "Convert accepted vendor quotes into commitments or mark them out of scope.",
      }),
    );
  }

  return sortRisks(risks);
}

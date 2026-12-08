import type { AutomationDraftOpportunity, ProjectBlocker, ProjectCommandState, ProjectRisk } from "../types";
import { detectProductionSignals, isProductionGuidanceActive, slugId, sourceRecord } from "../utils";
import { locationAgreementOnFile } from "../location-agreement";

function draft(
  state: ProjectCommandState,
  id: string,
  title: AutomationDraftOpportunity["title"],
  draftType: AutomationDraftOpportunity["draftType"],
  reason: string,
  sourceRecords: AutomationDraftOpportunity["sourceRecords"],
): AutomationDraftOpportunity {
  return {
    id: slugId("automation", id),
    projectId: state.project.projectId,
    title,
    draftType,
    reason,
    authorityLevel: 3,
    sourceRecords,
  };
}

export function evaluateAutomationDrafts(
  state: ProjectCommandState,
  blockers: ProjectBlocker[] = [],
  risks: ProjectRisk[] = [],
): AutomationDraftOpportunity[] {
  const { projectId } = state.project;
  const signals = detectProductionSignals(state);
  const drafts: AutomationDraftOpportunity[] = [];
  const blockerText = blockers.map((blocker) => blocker.title).join(" ").toLowerCase();
  const riskText = risks.map((risk) => risk.title).join(" ").toLowerCase();
  const productionGuidanceActive = isProductionGuidanceActive(state);

  if (productionGuidanceActive && (signals.hasPyro || blockerText.includes("fire marshal"))) {
    drafts.push(
      draft(
        state,
        "fire_marshal_notification",
        "Draft Fire Marshal Notice",
        "fire_marshal_notification",
        "Pyro/fire/fire-marshal exposure is present and worth confirming before shoot work.",
        [sourceRecord(projectId, "permit", "Fire marshal permit", undefined, "safety")],
      ),
    );
  }

  if (productionGuidanceActive && (blockerText.includes("coi") || riskText.includes("insurance") || state.insuranceRequests.length > 0)) {
    drafts.push(
      draft(
        state,
        "coi_request",
        "Generate COI Request",
        "coi_request",
        "Insurance/COI status is incomplete or needs confirmation.",
        [sourceRecord(projectId, "insurance_request", "Insurance requests", undefined, "safety")],
      ),
    );
  }

  if (productionGuidanceActive && signals.safetyCritical && !state.projectCrew.some((crew) => /medic|emt/i.test(`${crew.role} ${crew.name}`))) {
    drafts.push(
      draft(
        state,
        "emt_medic_booking_request",
        "Draft EMT / Medic Booking Request",
        "emt_medic_booking_request",
        "Specialty-risk project lacks a visible medic/EMT booking.",
        [sourceRecord(projectId, "project_crew", "Crew", undefined, "crew")],
      ),
    );
  }

  if (productionGuidanceActive && (signals.hasPyro || signals.hasFirearms) && !state.projectCrew.some((crew) => /fire safety|safety officer|armorer/i.test(`${crew.role} ${crew.name}`))) {
    drafts.push(
      draft(
        state,
        "fire_safety_officer_booking_request",
        "Draft Fire Safety Officer Booking Request",
        "fire_safety_officer_booking_request",
        "Pyro/firearms work lacks a named specialty safety authority.",
        [sourceRecord(projectId, "project_crew", "Crew", undefined, "crew")],
      ),
    );
  }

  if (productionGuidanceActive && (signals.safetyCritical || blockers.some((blocker) => blocker.title.toLowerCase().includes("safety")))) {
    drafts.push(
      draft(
        state,
        "safety_meeting_agenda",
        "Generate Safety Meeting Agenda",
        "safety_meeting_agenda",
        "Safety readiness needs a producer-facing meeting/checklist artifact.",
        [sourceRecord(projectId, "safety_plan", "Safety plan", state.safetyPlan?.id, "safety")],
      ),
    );
  }

  if (productionGuidanceActive && state.callSheets.length > 0 && state.callSheets.some((sheet) => sheet.status !== "confirmed")) {
    drafts.push(
      draft(
        state,
        "call_sheet_readiness_checklist",
        "Build Call Sheet Readiness Checklist",
        "call_sheet_readiness_checklist",
        "One or more call sheets are not confirmed.",
        [sourceRecord(projectId, "call_sheet", "Call sheets", undefined, "callsheets")],
      ),
    );
  }

  if (productionGuidanceActive && (state.permits.length === 0 || state.permits.some((permit) => !permit.approvedAt))) {
    drafts.push(
      draft(
        state,
        "permit_checklist",
        "Generate Permit Checklist",
        "permit_checklist",
        "Permit path is not fully documented yet.",
        [sourceRecord(projectId, "permit", "Permits", undefined, "safety")],
      ),
    );
  }

  if (productionGuidanceActive && state.projectLocations.length > 0 && !locationAgreementOnFile(state)) {
    drafts.push(
      draft(
        state,
        "location_agreement_checklist",
        "Generate Location Agreement Checklist",
        "location_agreement_checklist",
        "Location records exist but no location agreement/release is visible.",
        [sourceRecord(projectId, "location", "Locations", undefined, "locations")],
      ),
    );
  }

  if (risks.some((risk) => risk.category === "Budget" && ["high", "critical"].includes(risk.severity))) {
    drafts.push(
      draft(
        state,
        "budget_discrepancy_report",
        "Build Budget Discrepancy Report",
        "budget_discrepancy_report",
        "Budget risks need a structured reconciliation artifact before approval.",
        [sourceRecord(projectId, "budget", "Budget", state.projectBudget?.id, "budget")],
      ),
    );
  }

  drafts.push(
    draft(
      state,
      "client_status_update",
      "Draft Client Production Status Update",
      "client_status_update",
      "A concise client update can be drafted from current readiness, guidance items, and decisions.",
      [sourceRecord(projectId, "project", "Project command audit", projectId)],
    ),
  );

  return drafts;
}

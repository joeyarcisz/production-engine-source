import type { DependencyItem, ProjectCommandState, ProjectDependencyChain } from "../types";
import { detectProductionSignals, slugId, sourceRecord, statusOpen } from "../utils";
import { locationAgreementOnFile } from "../location-agreement";

function chainStatus(items: DependencyItem[]): ProjectDependencyChain["status"] {
  if (items.some((item) => item.status === "blocked" || item.status === "missing")) return "blocked";
  if (items.some((item) => item.status === "pending" || item.status === "unknown")) return "at_risk";
  return "clear";
}

function item(id: string, title: string, status: DependencyItem["status"], sourceRecord?: DependencyItem["sourceRecord"]): DependencyItem {
  return { id: slugId("dependency_item", id), title, status, sourceRecord };
}

function buildChain(
  state: ProjectCommandState,
  name: string,
  scenario: string,
  items: DependencyItem[],
): ProjectDependencyChain {
  return {
    id: slugId("dependency_chain", `${scenario}_${name}`),
    projectId: state.project.projectId,
    name,
    scenario,
    status: chainStatus(items),
    items,
    sourceRecords: items.flatMap((dependency) => dependency.sourceRecord ? [dependency.sourceRecord] : []),
  };
}

export function evaluateDependencyChains(state: ProjectCommandState): ProjectDependencyChain[] {
  const { projectId } = state.project;
  const signals = detectProductionSignals(state);
  const chains: ProjectDependencyChain[] = [];
  const hasScope = Boolean(state.project.description || state.project.deliverableNotes);
  const hasSchedule = state.scheduleDays.length > 0;
  const hasCallSheets = state.callSheets.length > 0;
  const allCallSheetsConfirmed = hasCallSheets && state.callSheets.every((sheet) => sheet.status === "confirmed");
  const hasCrew = state.projectCrew.length > 0;
  const crewBooked = hasCrew && state.projectCrew.every((crew) => ["booked", "paid"].includes((crew.bookingStatus ?? "").toLowerCase()));
  const hasEquipment = state.projectEquipment.length > 0;
  const hasLocation = state.projectLocations.length > 0 || Boolean(state.project.shootLocation);
  const hasLocationAgreement = locationAgreementOnFile(state);
  const hasBudget = Boolean(state.projectBudget);
  const openCriticalTasks = state.tasks.filter((task) => task.isCritical && statusOpen(task.status));
  const hasInsurance = state.insuranceRequests.some((request) =>
    request.records.some((record) => ["certificate_received", "endorsement_issued"].includes(record.status)),
  );
  const hasSafetyPlan = Boolean(state.safetyPlan);
  const hasDeliverables = state.deliverables.length > 0 || Boolean(state.project.deliverableNotes);

  chains.push(
    buildChain(state, "Standard Commercial Shoot", "standard_commercial_shoot", [
      item("scope", "Scope / deliverables defined", hasScope ? "complete" : "missing", sourceRecord(projectId, "project", "Project scope", projectId, "overview")),
      item("budget", "Budget basis locked", hasBudget ? "complete" : "missing", sourceRecord(projectId, "budget", "Budget", state.projectBudget?.id, "budget")),
      item("schedule", "Schedule days created", hasSchedule ? "complete" : "missing", sourceRecord(projectId, "schedule", "Schedule", undefined, "schedule")),
      item("crew", "Crew confirmed", crewBooked ? "complete" : hasCrew ? "pending" : "missing", sourceRecord(projectId, "project_crew", "Crew", undefined, "crew")),
      item("gear", "Equipment assigned", hasEquipment ? "complete" : "pending", sourceRecord(projectId, "project_equipment", "Equipment", undefined, "equipment")),
      item("location", "Location path confirmed", hasLocation ? "complete" : "missing", sourceRecord(projectId, "location", "Locations", undefined, "locations")),
      item("call_sheets", "Final call sheets approved", allCallSheetsConfirmed ? "complete" : hasCallSheets ? "pending" : "missing", sourceRecord(projectId, "call_sheet", "Call sheets", undefined, "callsheets")),
    ]),
  );

  if (signals.hasDrone) {
    chains.push(
      buildChain(state, "Drone Approval Chain", "drone_shoot", [
        item("drone_scope", "Drone concept / shot need declared", "complete", sourceRecord(projectId, "project", "Project risk signals", projectId, "overview")),
        item("pilot", "Pilot/operator model approved", state.projectCrew.some((crew) => /drone|pilot|aerial/i.test(`${crew.role} ${crew.name}`)) ? "complete" : "missing", sourceRecord(projectId, "project_crew", "Crew", undefined, "crew")),
        item("airspace", "Airspace / location clearance", state.permits.some((permit) => permit.kind === "airspace" && permit.approvedAt) ? "complete" : "blocked", sourceRecord(projectId, "permit", "Airspace permit", undefined, "safety")),
        item("drone_coi", "Drone COI / vendor insurance", state.insuranceRequests.some((request) => request.triggerKind === "drone" && request.records.length > 0) ? "pending" : "missing", sourceRecord(projectId, "insurance_request", "Drone COI", undefined, "safety")),
        item("call_sheet_safety", "Drone safety note on call sheet", state.callSheets.some((sheet) => /drone|aerial/i.test(sheet.locationName ?? "")) ? "pending" : "unknown", sourceRecord(projectId, "call_sheet", "Call sheets", undefined, "callsheets")),
      ]),
    );
  }

  if (signals.hasPyro || signals.hasFirearms) {
    chains.push(
      buildChain(state, signals.hasPyro ? "Pyro Approval Chain" : "Firearms Approval Chain", signals.hasPyro ? "pyro_firearms_shoot" : "firearms_shoot", [
        item("concept", "Specialty concept approved", "complete", sourceRecord(projectId, "project", "Project risk signals", projectId, "overview")),
        item("safety_review", "Safety coordinator review", hasSafetyPlan ? "complete" : "missing", sourceRecord(projectId, "safety_plan", "Safety plan", state.safetyPlan?.id, "safety")),
        item("atf_docs", "ATF / armorer / pyro documentation", state.files.some((file) => /atf|armorer|pyro|firearm/i.test(file.fileName)) ? "complete" : "missing", sourceRecord(projectId, "project_file", "Specialty safety documents", undefined, "files")),
        item("fire_marshal", "Fire marshal notification / permit", state.permits.some((permit) => permit.kind === "fire_marshal" && permit.approvedAt) ? "complete" : "blocked", sourceRecord(projectId, "permit", "Fire marshal permit", undefined, "safety")),
        item("insurance", "Insurance COI / endorsement", hasInsurance ? "complete" : "missing", sourceRecord(projectId, "insurance_request", "Insurance requests", undefined, "safety")),
        item("safety_officer", "Fire safety officer / armorer assigned", state.projectCrew.some((crew) => /fire safety|safety officer|armorer|pyro/i.test(`${crew.role} ${crew.name}`)) ? "complete" : "missing", sourceRecord(projectId, "project_crew", "Crew", undefined, "crew")),
        item("shoot_clearance", "Shoot-day clearance", openCriticalTasks.length === 0 ? "complete" : "blocked", sourceRecord(projectId, "task", "Critical tasks", undefined, "tasks")),
      ]),
    );
  }

  if (signals.hasMinors) {
    chains.push(
      buildChain(state, "Minors / Youth Talent Chain", "minors_youth_talent", [
        item("minor_flag", "Youth/minor signal identified", "complete", sourceRecord(projectId, "project_cast", "Cast / Talent", undefined, "cast")),
        item("guardian", "Guardian / parent contact collected", state.projectCasts.some((cast) => /\bguardian|parent\b/i.test(`${cast.castMember.notes ?? ""} ${cast.castMember.tags ?? ""}`)) ? "complete" : "missing", sourceRecord(projectId, "project_cast", "Cast / Talent", undefined, "cast")),
        item("release", "Minor release paperwork", state.projectCasts.every((cast) => cast.releaseFormStatus === "SIGNED") ? "complete" : "blocked", sourceRecord(projectId, "project_cast", "Cast / Talent", undefined, "cast")),
        item("work_rules", "State-specific work-hour review", "unknown", sourceRecord(projectId, "project_cast", "Cast / Talent", undefined, "cast")),
        item("set_safety", "Set safety considerations added", hasSafetyPlan ? "pending" : "missing", sourceRecord(projectId, "safety_plan", "Safety plan", state.safetyPlan?.id, "safety")),
      ]),
    );
  }

  if (hasSchedule && state.projectLocations.length > 1) {
    chains.push(
      buildChain(state, "Multi-Location Shoot Chain", "multi_location_shoot", [
        item("location_list", "All locations listed", "complete", sourceRecord(projectId, "location", "Locations", undefined, "locations")),
        item("agreements", "Location agreements executed", hasLocationAgreement ? "complete" : "missing", sourceRecord(projectId, "project_file", "Location agreements", undefined, "files")),
        item("company_moves", "Company moves reflected in schedule", state.scheduleDays.some((day) => /move|travel/i.test(day.locationName ?? "")) ? "pending" : "unknown", sourceRecord(projectId, "schedule", "Schedule", undefined, "schedule")),
        item("parking", "Parking / logistics notes on call sheets", state.callSheets.every((sheet) => sheet.locationAddress) ? "pending" : "missing", sourceRecord(projectId, "call_sheet", "Call sheets", undefined, "callsheets")),
      ]),
    );
  }

  if (signals.hasPost || state.project.phase === "post" || state.project.phase === "wrap" || state.project.phase === "closed") {
    chains.push(
      buildChain(state, "Post / Wrap Chain", "post_wrap", [
        item("shoot_complete", "Shoot completion / DPR status", state.dprs.length > 0 ? "complete" : "missing", sourceRecord(projectId, "daily_production_report", "DPRs", undefined)),
        item("post_scope", "Post scope confirmed", hasDeliverables ? "complete" : "missing", sourceRecord(projectId, "deliverable", "Deliverables", undefined, "portal")),
        item("client_status", "Client-facing status current", state.deliverables.some((deliverable) => deliverable.status === "IN_REVIEW" || deliverable.status === "DELIVERED") ? "pending" : "unknown", sourceRecord(projectId, "deliverable", "Deliverables", undefined, "portal")),
        item("archive", "Archive path created", state.archiveRecords.length > 0 ? "complete" : state.project.phase === "wrap" || state.project.phase === "closed" ? "missing" : "pending", sourceRecord(projectId, "archive_record", "Archive", undefined)),
        item("invoice", "Final invoice / billing path", state.clientInvoices.length > 0 ? "complete" : state.project.phase === "closed" ? "missing" : "pending", sourceRecord(projectId, "client_invoice", "Client invoices", undefined, "budget")),
      ]),
    );
  }

  return chains;
}

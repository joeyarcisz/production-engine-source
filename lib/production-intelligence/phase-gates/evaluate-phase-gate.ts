import type { ProjectPhase } from "@prisma/client";
import type { PhaseGateRequirement, PhaseGateResult, ProjectBlocker, ProjectCommandState, Severity, SourceRecord } from "../types";
import { approvedClientPriceCents, detectProductionSignals, nowIso, sourceRecord } from "../utils";
import { locationAgreementOnFile } from "../location-agreement";

function requirement(params: {
  key: string;
  label: string;
  ok: boolean;
  sourceRecords: SourceRecord[];
  severity?: Severity;
  reason?: string;
  warning?: boolean;
}): PhaseGateRequirement {
  return {
    key: params.key,
    label: params.label,
    status: params.ok ? "met" : params.warning || params.severity === "critical" ? "warning" : "missing",
    severity: params.severity ?? "high",
    sourceRecords: params.sourceRecords,
    reason: params.reason,
  };
}

export function evaluatePhaseGate(
  state: ProjectCommandState,
  targetPhase: ProjectPhase,
  blockers: ProjectBlocker[] = [],
): PhaseGateResult {
  const { projectId } = state.project;
  const signals = detectProductionSignals(state);
  const reqs: PhaseGateRequirement[] = [];
  const add = (params: Parameters<typeof requirement>[0]) => reqs.push(requirement(params));
  const sourceProject = sourceRecord(projectId, "project", "Project header", projectId, "overview");
  const hasApprovedEstimateOrScope = Boolean(approvedClientPriceCents(state)) || state.approvals.pendingDecisions.length === 0 && Boolean(state.projectBudget);
  const hasBudgetBasis = Boolean(state.projectBudget || state.project.budgetLow || state.project.budgetHigh);
  const hasDeliverables = Boolean(state.project.deliverableNotes || state.deliverables.length > 0);
  const hasSchedule = state.scheduleDays.length > 0;
  const hasCallSheets = state.callSheets.length > 0;
  const allCallSheetsReady =
    hasCallSheets &&
    state.callSheets.every(
      (sheet) => sheet.status === "confirmed" && sheet.crewCallCount > 0 && sheet.hasHospital,
    );
  const crewConfirmed =
    state.projectCrew.length > 0 &&
    state.projectCrew.every((crew) => ["booked", "paid"].includes((crew.bookingStatus ?? "").toLowerCase()));
  const equipmentConfirmed =
    state.projectEquipment.length > 0 || state.scheduleDays.every((day) => day.equipmentAssigned > 0);
  const locationAgreement =
    locationAgreementOnFile(state) || state.projectLocations.length === 0;
  const safetyReviewed =
    !signals.safetyCritical ||
    Boolean(state.safetyPlan && state.safetyPlan.hospitalName && state.safetyPlan.evacuationPlan);
  const insuranceReady =
    !signals.safetyCritical ||
    state.insuranceRequests.some((request) =>
      request.records.some((record) => ["certificate_received", "endorsement_issued"].includes(record.status)),
    );
  const permitsReady =
    !signals.permitRequired ||
    state.permits.some((permit) => permit.approvedAt) ||
    state.permits.length === 0 && !signals.safetyCritical;
  const clientApprovalsReady = state.approvals.pendingDecisions.length === 0 && state.approvals.holds.length === 0;
  const budgetLocked = Boolean(state.projectBudget) && state.changeOrders.every((order) => !["draft", "submitted"].includes(order.status));
  const mediaBackedUp = state.archiveRecords.length > 0 || state.dprs.length > 0;
  const dprsComplete = state.dprs.length > 0 && state.dprs.every((dpr) => dpr.status !== "draft");
  const finalDeliverablesShipped = state.deliverables.length > 0 && state.deliverables.every((deliverable) => deliverable.status === "DELIVERED");
  const finalInvoiceSent = state.clientInvoices.some((invoice) => ["sent", "paid"].includes(invoice.status));
  const paymentsReconciled = state.clientInvoices.length > 0 && state.clientInvoices.every((invoice) => invoice.status === "paid");

  if (targetPhase === "scope_bid") {
    add({ key: "client", label: "Client", ok: Boolean(state.project.clientName), sourceRecords: [sourceProject] });
    add({ key: "project_type", label: "Project type", ok: Boolean(state.project.projectType), sourceRecords: [sourceProject] });
    add({ key: "scope", label: "Basic scope", ok: Boolean(state.project.description), sourceRecords: [sourceProject] });
    add({ key: "deliverables", label: "Deliverables", ok: hasDeliverables, sourceRecords: [sourceProject] });
    add({ key: "rough_dates", label: "Rough dates", ok: Boolean(state.project.startDate && state.project.endDate), sourceRecords: [sourceProject] });
    add({ key: "primary_contact", label: "Primary contact", ok: Boolean(state.project.clientName), sourceRecords: [sourceProject] });
    add({ key: "estimate_owner", label: "Estimate owner", ok: Boolean(state.project.producer), sourceRecords: [sourceProject] });
  } else if (targetPhase === "awarded") {
    add({ key: "approved_scope", label: "Approved estimate or signed scope", ok: hasApprovedEstimateOrScope, sourceRecords: [sourceRecord(projectId, "budget", "Budget", state.projectBudget?.id, "budget")] });
    add({ key: "client_approval", label: "Client approval", ok: clientApprovalsReady, sourceRecords: [sourceRecord(projectId, "approval", "Project decisions", undefined, "tasks")] });
    add({ key: "budget_basis", label: "Budget basis", ok: hasBudgetBasis, sourceRecords: [sourceProject] });
    add({ key: "payment_terms", label: "Payment terms", ok: Boolean(state.projectBudget?.contractedBaseCents || state.clientInvoices.length > 0), sourceRecords: [sourceRecord(projectId, "budget", "Budget", state.projectBudget?.id, "budget")] });
    add({ key: "known_exclusions", label: "Known exclusions", ok: Boolean(state.project.notes || state.project.description), sourceRecords: [sourceProject], warning: true });
    add({ key: "production_assumptions", label: "Production assumptions", ok: Boolean(state.project.description || state.project.notes), sourceRecords: [sourceProject] });
  } else if (targetPhase === "pre_pro") {
    add({ key: "producer", label: "Producer assigned", ok: Boolean(state.project.producer), sourceRecords: [sourceProject] });
    add({ key: "director_dp", label: "Director/DP assigned when applicable", ok: Boolean(state.project.director || !/director|dp|camera/i.test(state.project.description ?? "")), sourceRecords: [sourceProject], warning: true });
    add({ key: "schedule", label: "Schedule draft", ok: hasSchedule, sourceRecords: [sourceRecord(projectId, "schedule", "Schedule", undefined, "schedule")] });
    add({ key: "budget", label: "Budget draft", ok: hasBudgetBasis, sourceRecords: [sourceRecord(projectId, "budget", "Budget", state.projectBudget?.id, "budget")] });
    add({ key: "deliverables", label: "Deliverables confirmed", ok: hasDeliverables, sourceRecords: [sourceProject] });
    add({ key: "location_path", label: "Location path identified", ok: Boolean(state.project.shootLocation || state.projectLocations.length > 0), sourceRecords: [sourceProject] });
  } else if (targetPhase === "shoot") {
    add({ key: "call_sheets", label: "Call sheet(s)", ok: allCallSheetsReady, sourceRecords: [sourceRecord(projectId, "call_sheet", "Call sheets", undefined, "callsheets")], severity: "critical" });
    add({ key: "crew", label: "Crew confirmations", ok: crewConfirmed, sourceRecords: [sourceRecord(projectId, "project_crew", "Crew", undefined, "crew")], severity: "critical" });
    add({ key: "equipment", label: "Equipment confirmations", ok: equipmentConfirmed, sourceRecords: [sourceRecord(projectId, "project_equipment", "Equipment", undefined, "equipment")] });
    // Both routes are offered, because both satisfy it: record the agreement
    // on the location, or upload the signed paperwork. Sending the producer to
    // Files alone is what made the Locations tab look like it did not count.
    add({ key: "location_agreement", label: "Location agreement", ok: locationAgreement, sourceRecords: [sourceRecord(projectId, "project_location", "Location agreement", undefined, "locations"), sourceRecord(projectId, "project_file", "Location agreement", undefined, "files")], severity: "high" });
    add({ key: "safety_review", label: "Safety review", ok: safetyReviewed, sourceRecords: [sourceRecord(projectId, "safety_plan", "Safety plan", state.safetyPlan?.id, "safety")], severity: "critical" });
    add({ key: "insurance_coi", label: "Insurance/COI", ok: insuranceReady, sourceRecords: [sourceRecord(projectId, "insurance_request", "Insurance requests", undefined, "safety")], severity: "critical" });
    add({ key: "permits", label: "Permits", ok: permitsReady, sourceRecords: [sourceRecord(projectId, "permit", "Permits", undefined, "safety")], severity: signals.safetyCritical ? "critical" : "high" });
    add({ key: "emergency_info", label: "Emergency information", ok: Boolean(state.safetyPlan?.hospitalName) && state.callSheets.every((sheet) => sheet.hasHospital), sourceRecords: [sourceRecord(projectId, "safety_plan", "Safety plan", state.safetyPlan?.id, "safety")], severity: "critical" });
    add({ key: "client_approvals", label: "Client approvals", ok: clientApprovalsReady, sourceRecords: [sourceRecord(projectId, "approval", "Project decisions", undefined, "tasks")] });
    add({ key: "budget_lock", label: "Budget lock or approved variance", ok: budgetLocked, sourceRecords: [sourceRecord(projectId, "budget", "Budget", state.projectBudget?.id, "budget")] });
    add({ key: "risk_acknowledgments", label: "High-consequence warnings reviewed", ok: blockers.filter((blocker) => blocker.severity === "critical").length === 0, sourceRecords: [sourceRecord(projectId, "project", "Command guidance", projectId)], severity: "critical" });
  } else if (targetPhase === "post") {
    add({ key: "media_backup", label: "Media backed up", ok: mediaBackedUp, sourceRecords: [sourceRecord(projectId, "archive_record", "Archive / DPR", undefined)] });
    add({ key: "camera_reports", label: "Camera reports / notes", ok: state.files.some((file) => /camera|report|notes/i.test(file.fileName)) || state.dprs.length > 0, sourceRecords: [sourceRecord(projectId, "project_file", "Files", undefined, "files")], warning: true });
    add({ key: "shoot_complete", label: "Shoot completion status", ok: dprsComplete, sourceRecords: [sourceRecord(projectId, "daily_production_report", "DPRs", undefined)] });
    add({ key: "pickup_notes", label: "Pickup/overage notes", ok: true, sourceRecords: [sourceProject], warning: true });
    add({ key: "client_status", label: "Client-facing status", ok: state.deliverables.some((deliverable) => deliverable.status === "IN_REVIEW" || deliverable.status === "DELIVERED"), sourceRecords: [sourceRecord(projectId, "deliverable", "Deliverables", undefined, "portal")], warning: true });
    add({ key: "post_scope", label: "Post scope confirmation", ok: hasDeliverables, sourceRecords: [sourceProject] });
  } else if (targetPhase === "wrap") {
    add({ key: "final_deliverables", label: "Final deliverables shipped", ok: finalDeliverablesShipped, sourceRecords: [sourceRecord(projectId, "deliverable", "Deliverables", undefined, "portal")] });
    add({ key: "client_acceptance", label: "Client acceptance", ok: state.deliverables.every((deliverable) => ["APPROVED", "DELIVERED"].includes(deliverable.status)), sourceRecords: [sourceRecord(projectId, "deliverable", "Deliverables", undefined, "portal")] });
    add({ key: "usage_rights", label: "Usage rights noted", ok: state.projectCasts.length === 0 || state.projectCasts.every((cast) => Boolean(cast.releaseFormStatus)), sourceRecords: [sourceRecord(projectId, "project_cast", "Cast / Talent", undefined, "cast")] });
    add({ key: "vendor_invoices", label: "Vendor invoices collected", ok: state.vendorCommitments.every((commitment) => commitment.status === "fulfilled" || commitment.status === "cancelled"), sourceRecords: [sourceRecord(projectId, "vendor_commitment", "Vendor commitments", undefined, "budget")], warning: true });
    add({ key: "actuals", label: "Actuals started", ok: Boolean(state.projectBudget?.lineItems.some((line) => line.actual != null)), sourceRecords: [sourceRecord(projectId, "budget", "Budget", state.projectBudget?.id, "budget")] });
    add({ key: "archive_path", label: "Archival path created", ok: state.archiveRecords.length > 0, sourceRecords: [sourceRecord(projectId, "archive_record", "Archive records", undefined)] });
  } else if (targetPhase === "closed") {
    add({ key: "final_invoice", label: "Final invoice sent", ok: finalInvoiceSent, sourceRecords: [sourceRecord(projectId, "client_invoice", "Client invoices", undefined, "budget")] });
    add({ key: "payments", label: "Payments reconciled", ok: paymentsReconciled, sourceRecords: [sourceRecord(projectId, "client_invoice", "Client invoices", undefined, "budget")] });
    add({ key: "actualized", label: "Vendor costs actualized", ok: Boolean(state.projectBudget?.lineItems.every((line) => line.actual != null)), sourceRecords: [sourceRecord(projectId, "budget", "Budget", state.projectBudget?.id, "budget")] });
    add({ key: "archive", label: "Deliverables archived", ok: state.archiveRecords.length > 0, sourceRecords: [sourceRecord(projectId, "archive_record", "Archive records", undefined)] });
    add({ key: "learning", label: "Project learning captured", ok: Boolean(state.project.notes), sourceRecords: [sourceProject], warning: true });
    add({ key: "contracts", label: "Contracts/releases stored", ok: state.files.some((file) => ["CONTRACT", "RELEASE_TALENT", "RELEASE_LOCATION"].includes(file.category)), sourceRecords: [sourceRecord(projectId, "project_file", "Files", undefined, "files")] });
  }

  const criticalBlockers = blockers.filter((blocker) => blocker.severity === "critical");
  return {
    projectId,
    targetPhase,
    allowed: true,
    requiresOverride: false,
    criticalBlockers,
    requirements: reqs,
    evaluatedAt: nowIso(),
  };
}

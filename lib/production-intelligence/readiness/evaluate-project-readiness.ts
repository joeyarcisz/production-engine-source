import type {
  ProjectCommandState,
  ReadinessCategoryKey,
  ReadinessCategoryResult,
  ReadinessResult,
  RiskLevel,
  SourceRecord,
} from "../types";
import {
  approvedClientPriceCents,
  clampScore,
  detectProductionSignals,
  incompletePermitCount,
  isProductionGuidanceActive,
  nowIso,
  projectedBudgetCents,
  scoreStatus,
  sourceRecord,
  statusOpen,
} from "../utils";

const CATEGORY_LABELS: Record<ReadinessCategoryKey, string> = {
  creative: "Creative",
  schedule: "Schedule",
  crew: "Crew",
  equipment: "Equipment",
  locations: "Locations",
  safety: "Safety",
  permits: "Permits",
  insurance: "Insurance",
  budget: "Budget",
  clientApprovals: "Client Approvals",
  callSheets: "Call Sheets",
  deliverables: "Deliverables",
  postWrap: "Post / Wrap",
};

function category(params: {
  key: ReadinessCategoryKey;
  score: number;
  missing?: string[];
  blocking?: string[];
  sources?: SourceRecord[];
  evaluatedAt: string;
}): ReadinessCategoryResult {
  return {
    key: params.key,
    label: CATEGORY_LABELS[params.key],
    score: clampScore(params.score),
    status: scoreStatus(params.score),
    missingRequirements: params.missing ?? [],
    blockingItems: params.blocking ?? [],
    sourceRecords: params.sources ?? [],
    lastEvaluatedAt: params.evaluatedAt,
  };
}

function riskLevel(score: number, criticalBlockCount: number): RiskLevel {
  if (criticalBlockCount > 0 || score < 45) return "Critical";
  if (score < 65) return "High";
  if (score < 82) return "Medium";
  return "Low";
}

export function evaluateProjectReadiness(
  state: ProjectCommandState,
): ReadinessResult {
  const evaluatedAt = nowIso();
  const { projectId } = state.project;
  const signals = detectProductionSignals(state);
  const productionGuidanceActive = isProductionGuidanceActive(state);
  const postFocusedPhase = ["post", "wrap", "closed"].includes(state.project.phase) && !productionGuidanceActive;
  const openCriticalTasks = state.tasks.filter((task) => task.isCritical && statusOpen(task.status));
  const unassignedCriticalTasks = openCriticalTasks.filter((task) => !task.assigneeId);
  const missingBudgetActuals =
    state.projectBudget?.lineItems.filter((line) => line.actual == null).length ?? 0;
  const budgetProjected = projectedBudgetCents(state);
  const clientPrice = approvedClientPriceCents(state);
  const scheduleDayCount = state.scheduleDays.length;
  const confirmedCallSheets = state.callSheets.filter((sheet) => sheet.status === "confirmed").length;
  const incompleteCallSheets = state.callSheets.filter(
    (sheet) =>
      sheet.status !== "confirmed" ||
      sheet.crewCallCount === 0 ||
      !sheet.hasWeather ||
      !sheet.hasHospital,
  );
  const incompletePermits = incompletePermitCount(state);
  const pendingApprovals = state.approvals.pendingDecisions.length + state.approvals.holds.length;
  const openDeliverables = state.deliverables.filter((deliverable) =>
    statusOpen(deliverable.status),
  );
  const bookedCrew = state.projectCrew.filter((crew) =>
    ["booked", "paid"].includes((crew.bookingStatus ?? "").toLowerCase()),
  ).length;
  const safetyFiles = state.safetyPlan?.files.length ?? 0;
  const safetyRisksOpen =
    state.safetyPlan?.risks.filter((risk) => risk.status !== "MITIGATED").length ?? 0;
  const sourcedSafetyEquipment =
    state.safetyPlan?.equipment.filter((item) => item.sourced).length ?? 0;
  const unsourcedSafetyEquipment =
    state.safetyPlan?.equipment.filter((item) => !item.sourced).length ?? 0;
  const insuranceRecordCount = state.insuranceRequests.reduce(
    (sum, request) => sum + request.records.length,
    0,
  );
  const validCoiRecordCount = state.insuranceRequests.reduce(
    (sum, request) =>
      sum +
      request.records.filter((record) =>
        ["certificate_received", "endorsement_issued"].includes(record.status),
      ).length,
    0,
  );

  const creativeMissing = [
    !state.project.description ? "basic scope / brief" : null,
    !state.project.deliverableNotes ? "deliverable notes" : null,
    state.shotLists.length === 0 && state.project.phase !== "brief" ? "shot list" : null,
  ].filter(Boolean) as string[];

  const scheduleMissing = [
    scheduleDayCount === 0 ? "schedule days" : null,
    state.project.startDate == null ? "project start date" : null,
    state.project.endDate == null ? "project end date" : null,
  ].filter(Boolean) as string[];

  const safetyMissing = [
    !state.safetyPlan ? "safety plan" : null,
    state.safetyPlan && !state.safetyPlan.hospitalName ? "nearest hospital" : null,
    state.safetyPlan && !state.safetyPlan.evacuationPlan ? "evacuation plan" : null,
    signals.safetyCritical && safetyFiles === 0 ? "safety documentation" : null,
    signals.safetyCritical && sourcedSafetyEquipment === 0 ? "specialty safety equipment" : null,
  ].filter(Boolean) as string[];

  const permitMissing = [
    signals.permitRequired && state.permits.length === 0 ? "permit records" : null,
    incompletePermits > 0 ? `${incompletePermits} incomplete permit record${incompletePermits === 1 ? "" : "s"}` : null,
  ].filter(Boolean) as string[];

  const insuranceMissing = [
    state.insuranceRequests.length === 0 ? "insurance / COI request" : null,
    state.insuranceRequests.length > 0 && validCoiRecordCount === 0 ? "received COI / endorsement" : null,
    signals.hasDrone && !state.insuranceRequests.some((request) => request.triggerKind === "drone")
      ? "drone insurance trigger"
      : null,
    signals.hasPyro && !state.insuranceRequests.some((request) => request.triggerKind === "pyro")
      ? "pyro insurance trigger"
      : null,
    signals.hasFirearms && !state.insuranceRequests.some((request) => request.triggerKind === "firearms")
      ? "firearms insurance trigger"
      : null,
  ].filter(Boolean) as string[];

  const categories = [
    category({
      key: "creative",
      score: 100 - creativeMissing.length * 18,
      missing: creativeMissing,
      sources: [
        sourceRecord(projectId, "project", "Project brief", projectId, "overview"),
        ...state.shotLists.slice(0, 3).map((list) =>
          sourceRecord(projectId, "shot_list", list.title, list.id, "shotlists"),
        ),
      ],
      evaluatedAt,
    }),
    category({
      key: "schedule",
      score:
        scheduleDayCount === 0
          ? 30
          : 95 -
            scheduleMissing.length * 20 -
            state.scheduleDays.filter((day) => !day.wrapTime).length * 8,
      missing: scheduleMissing,
      blocking: state.scheduleDays
        .filter((day) => !day.wrapTime)
        .map((day) => `Schedule day ${day.date.toISOString().slice(0, 10)} has no wrap time`),
      sources: state.scheduleDays.slice(0, 5).map((day) =>
        sourceRecord(projectId, "schedule_day", day.date.toISOString().slice(0, 10), day.id, "schedule"),
      ),
      evaluatedAt,
    }),
    category({
      key: "crew",
      score:
        state.projectCrew.length === 0
          ? 25
          : 95 -
            Math.max(0, state.projectCrew.length - bookedCrew) * 8 -
            unassignedCriticalTasks.length * 7,
      missing: state.projectCrew.length === 0 ? ["project crew"] : [],
      blocking: [
        ...state.projectCrew
          .filter((crew) => !["booked", "paid"].includes((crew.bookingStatus ?? "").toLowerCase()))
          .slice(0, 6)
          .map((crew) => `${crew.role}: ${crew.name} not booked`),
        ...unassignedCriticalTasks.slice(0, 4).map((task) => `Unassigned critical task: ${task.title}`),
      ],
      sources: state.projectCrew.slice(0, 5).map((crew) =>
        sourceRecord(projectId, "project_crew", `${crew.role}: ${crew.name}`, crew.id, "crew"),
      ),
      evaluatedAt,
    }),
    category({
      key: "equipment",
      score:
        state.projectEquipment.length === 0 && scheduleDayCount > 0
          ? 50
          : 96 -
            state.scheduleDays.filter((day) => day.equipmentAssigned === 0).length * 10,
      missing: state.projectEquipment.length === 0 && scheduleDayCount > 0 ? ["equipment reservations"] : [],
      blocking: state.scheduleDays
        .filter((day) => day.equipmentAssigned === 0)
        .map((day) => `No gear assigned to ${day.date.toISOString().slice(0, 10)}`),
      sources: state.projectEquipment.slice(0, 5).map((item) =>
        sourceRecord(projectId, "project_equipment", item.itemName, item.id, "equipment"),
      ),
      evaluatedAt,
    }),
    category({
      key: "locations",
      score:
        state.projectLocations.length === 0 && !state.project.shootLocation
          ? 35
          : 92 - state.scheduleDays.filter((day) => !day.locationName && !day.locationAddress).length * 10,
      missing: state.projectLocations.length === 0 && !state.project.shootLocation ? ["location path"] : [],
      blocking: state.scheduleDays
        .filter((day) => !day.locationName && !day.locationAddress)
        .map((day) => `Schedule day ${day.date.toISOString().slice(0, 10)} has no location`),
      sources: state.projectLocations.map((pl) =>
        sourceRecord(projectId, "location", pl.location.name, pl.location.id, "locations"),
      ),
      evaluatedAt,
    }),
    category({
      key: "safety",
      score:
        !state.safetyPlan
          ? signals.safetyCritical
            ? 15
            : 60
          : 92 -
            safetyMissing.length * 18 -
            safetyRisksOpen * 9 -
            unsourcedSafetyEquipment * 8,
      missing: safetyMissing,
      blocking: [
        ...((state.safetyPlan?.risks ?? [])
          .filter((risk) => risk.status !== "MITIGATED")
          .map((risk) => `${risk.severity}: ${risk.description}`)),
        ...((state.safetyPlan?.equipment ?? [])
          .filter((item) => !item.sourced)
          .map((item) => `Safety equipment not sourced: ${item.item}`)),
      ].slice(0, 8),
      sources: state.safetyPlan
        ? [sourceRecord(projectId, "safety_plan", "Safety plan", state.safetyPlan.id, "safety")]
        : [],
      evaluatedAt,
    }),
    category({
      key: "permits",
      score: !signals.permitRequired ? 90 : state.permits.length === 0 ? 20 : 94 - incompletePermits * 25,
      missing: permitMissing,
      blocking: state.permits
        .filter((permit) => !permit.approvedAt)
        .map((permit) => `${permit.name} is not approved`),
      sources: state.permits.map((permit) =>
        sourceRecord(projectId, "permit", permit.name, permit.id, "safety"),
      ),
      evaluatedAt,
    }),
    category({
      key: "insurance",
      score:
        state.insuranceRequests.length === 0
          ? signals.safetyCritical
            ? 20
            : 60
          : 88 -
            insuranceMissing.length * 18 -
            Math.max(0, insuranceRecordCount - validCoiRecordCount) * 10,
      missing: insuranceMissing,
      blocking: state.insuranceRequests
        .filter((request) => request.records.every((record) => !["certificate_received", "endorsement_issued"].includes(record.status)))
        .map((request) => `${request.description} has no received certificate / endorsement`),
      sources: state.insuranceRequests.map((request) =>
        sourceRecord(projectId, "insurance_request", request.description, request.id, "safety"),
      ),
      evaluatedAt,
    }),
    category({
      key: "budget",
      score:
        !state.projectBudget
          ? 35
          : 90 -
            missingBudgetActuals * 3 -
            state.changeOrders.filter((order) => ["draft", "submitted"].includes(order.status)).length * 8 -
            (budgetProjected && clientPrice && budgetProjected > clientPrice ? 18 : 0),
      missing: !state.projectBudget ? ["project budget"] : [],
      blocking: [
        missingBudgetActuals > 0 ? `${missingBudgetActuals} budget line actual${missingBudgetActuals === 1 ? "" : "s"} missing` : null,
        budgetProjected && clientPrice && budgetProjected > clientPrice ? "Projected budget exceeds approved client price" : null,
        ...state.changeOrders
          .filter((order) => ["draft", "submitted"].includes(order.status))
          .map((order) => `Open change order: ${order.title}`),
      ].filter(Boolean) as string[],
      sources: state.projectBudget
        ? [sourceRecord(projectId, "budget", "Project budget", state.projectBudget.id, "budget")]
        : [],
      evaluatedAt,
    }),
    category({
      key: "clientApprovals",
      score: pendingApprovals === 0 ? 92 : 82 - pendingApprovals * 15,
      missing: [],
      blocking: [
        ...state.approvals.pendingDecisions.map((decision) => `${decision.chainName}: ${decision.stepName}`),
        ...state.approvals.holds.map((hold) => hold.reason),
      ],
      sources: [
        ...state.approvals.pendingDecisions.map((decision) =>
          sourceRecord(projectId, "approval_decision", `${decision.chainName}: ${decision.stepName}`, decision.id, "tasks"),
        ),
        ...state.approvals.holds.map((hold) =>
          sourceRecord(projectId, "approval_hold", hold.reason, hold.id, "tasks"),
        ),
      ],
      evaluatedAt,
    }),
    category({
      key: "callSheets",
      score:
        scheduleDayCount === 0
          ? 45
          : state.callSheets.length === 0
            ? 20
            : 95 -
              Math.max(0, scheduleDayCount - confirmedCallSheets) * 18 -
              incompleteCallSheets.length * 8,
      missing: scheduleDayCount > 0 && state.callSheets.length === 0 ? ["call sheets for schedule days"] : [],
      blocking: incompleteCallSheets
        .slice(0, 6)
        .map((sheet) => `Call sheet ${sheet.shootDate.toISOString().slice(0, 10)} incomplete or not confirmed`),
      sources: state.callSheets.map((sheet) =>
        sourceRecord(projectId, "call_sheet", sheet.shootDate.toISOString().slice(0, 10), sheet.id, "callsheets"),
      ),
      evaluatedAt,
    }),
    category({
      key: "deliverables",
      score:
        state.deliverables.length === 0
          ? state.project.deliverableNotes
            ? 65
            : 30
          : 92 - openDeliverables.length * 8,
      missing: !state.project.deliverableNotes && state.deliverables.length === 0 ? ["deliverable definition"] : [],
      blocking: openDeliverables.slice(0, 6).map((deliverable) => `${deliverable.title} is ${deliverable.status}`),
      sources: state.deliverables.slice(0, 6).map((deliverable) =>
        sourceRecord(projectId, "deliverable", deliverable.title, deliverable.id, "portal"),
      ),
      evaluatedAt,
    }),
    category({
      key: "postWrap",
      score:
        !signals.hasPost && state.project.phase !== "wrap" && state.project.phase !== "closed"
          ? 75
          : 90 -
            (state.dprs.length === 0 && ["post", "wrap", "closed"].includes(state.project.phase) ? 20 : 0) -
            (state.archiveRecords.length === 0 && ["wrap", "closed"].includes(state.project.phase) ? 25 : 0) -
            (state.clientInvoices.length === 0 && state.project.phase === "closed" ? 25 : 0),
      missing: [
        state.dprs.length === 0 && ["post", "wrap", "closed"].includes(state.project.phase) ? "shoot completion / DPR status" : null,
        state.archiveRecords.length === 0 && ["wrap", "closed"].includes(state.project.phase) ? "archive record" : null,
        state.clientInvoices.length === 0 && state.project.phase === "closed" ? "final invoice" : null,
      ].filter(Boolean) as string[],
      sources: [
        ...state.dprs.map((dpr) =>
          sourceRecord(projectId, "daily_production_report", dpr.shootDate.toISOString().slice(0, 10), dpr.id),
        ),
        ...state.archiveRecords.map((record) =>
          sourceRecord(projectId, "archive_record", record.storagePath ?? "Archive record", record.id),
        ),
      ],
      evaluatedAt,
    }),
  ];

  const phaseAdjustedCategories = postFocusedPhase
    ? categories.map((item) => {
        if (!["schedule", "crew", "equipment", "locations", "safety", "permits", "insurance", "callSheets"].includes(item.key)) {
          return item;
        }
        const score = Math.max(item.score, 88);
        return {
          ...item,
          score,
          status: scoreStatus(score),
          missingRequirements: [],
          blockingItems: [],
        };
      })
    : categories;

  const overallScore = clampScore(
    phaseAdjustedCategories.reduce((sum, item) => sum + item.score, 0) / phaseAdjustedCategories.length,
  );
  const criticalBlockCount = phaseAdjustedCategories.filter((item) => item.status === "blocked").length;

  return {
    projectId,
    overallScore,
    riskLevel: riskLevel(overallScore, criticalBlockCount),
    categories: phaseAdjustedCategories,
    lastEvaluatedAt: evaluatedAt,
  };
}

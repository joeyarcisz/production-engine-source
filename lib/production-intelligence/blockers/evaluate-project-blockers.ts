import type { ProjectPhase } from "@prisma/client";
import type { ProjectBlocker, ProjectCommandState, Severity, SourceRecord } from "../types";
import {
  detectProductionSignals,
  hasValidCoiForTrigger,
  isProductionGuidanceActive,
  isoDate,
  slugId,
  sourceRecord,
  statusOpen,
} from "../utils";
import { locationAgreementOnFile } from "../location-agreement";

const POST_TASK_PATTERN =
  /\b(post|edit|editor|cut|version|revision|review|feedback|approval|approve|approved|deliverable|delivery|export|final|finish|finishing|color|mix|audio|sound|graphics|caption|subtitles|client review|portal|media|file|drive|upload|wrap|billing|invoice|actual|archive)\b/i;
const WRAP_TASK_PATTERN =
  /\b(wrap|billing|invoice|actual|actuals|closeout|close out|vendor|payroll|archive|deliverable|delivery|approval|client acceptance|learning|collection)\b/i;
const EARLY_TASK_PATTERN =
  /\b(brief|scope|bid|estimate|budget|creative|treatment|script|deliverable|client|proposal|award|kickoff)\b/i;
const PRODUCTION_PRESSURE_TASK_PATTERN =
  /\b(call\s*sheet|crew call|hospital|safety plan|permit|fire marshal|pyro|firearm|drone|airspace|coi|insurance|location agreement|location agreements|talent release|minor|guardian|schedule day|shoot day|before shoot|shoot work)\b/i;

function blocker(params: {
  state: ProjectCommandState;
  id: string;
  title: string;
  severity: Severity;
  reason: string;
  affectedPhase?: ProjectPhase;
  requiredBefore?: ProjectPhase;
  ownerId?: string | null;
  ownerLabel?: string;
  dueDate?: string;
  sourceRecord?: SourceRecord;
}): ProjectBlocker {
  return {
    id: params.id,
    projectId: params.state.project.projectId,
    title: params.title,
    severity: params.severity,
    reason: params.reason,
    affectedPhase: params.affectedPhase ?? "pre_pro",
    requiredBefore: params.requiredBefore ?? "shoot",
    ownerId: params.ownerId ?? undefined,
    ownerLabel: params.ownerLabel,
    dueDate: params.dueDate,
    sourceRecord: params.sourceRecord,
    status: "open",
  };
}

function taskText(task: ProjectCommandState["tasks"][number]) {
  return [task.title, task.description, task.category, task.department]
    .filter(Boolean)
    .join(" ");
}

function taskRelevantToCurrentPhase(
  phase: ProjectPhase,
  task: ProjectCommandState["tasks"][number],
) {
  const text = taskText(task);
  if (phase === "post") {
    return POST_TASK_PATTERN.test(text) && !PRODUCTION_PRESSURE_TASK_PATTERN.test(text);
  }
  if (phase === "wrap" || phase === "closed") {
    return WRAP_TASK_PATTERN.test(text) && !PRODUCTION_PRESSURE_TASK_PATTERN.test(text);
  }
  if (phase === "brief" || phase === "scope_bid" || phase === "awarded") {
    return EARLY_TASK_PATTERN.test(text);
  }
  return true;
}

export function evaluateProjectBlockers(
  state: ProjectCommandState,
): ProjectBlocker[] {
  const { projectId } = state.project;
  const signals = detectProductionSignals(state);
  const blockers: ProjectBlocker[] = [];
  const firstShootDate = state.scheduleDays[0]?.date ?? state.callSheets[0]?.shootDate;
  const dueDate = isoDate(firstShootDate);
  const productionGuidanceActive = isProductionGuidanceActive(state);

  if (!state.project.clientName) {
    blockers.push(
      blocker({
        state,
        id: "blocker_missing_client",
        title: "Client is not set yet",
        severity: "medium",
        reason: "Adding the client helps status updates, approvals, and billing context stay organized.",
        affectedPhase: "brief",
        requiredBefore: "scope_bid",
        sourceRecord: sourceRecord(projectId, "project", "Project header", projectId, "overview"),
      }),
    );
  }

  if (!state.project.projectType) {
    blockers.push(
      blocker({
        state,
        id: "blocker_missing_project_type",
        title: "Project type is not set yet",
        severity: "low",
        reason: "Project type improves recommendations and helps the assistant choose better production context.",
        affectedPhase: "brief",
        requiredBefore: "scope_bid",
        sourceRecord: sourceRecord(projectId, "project", "Project header", projectId, "overview"),
      }),
    );
  }

  const needsCreativePlanning = ["awarded", "pre_pro", "shoot"].includes(state.project.phase);
  if (needsCreativePlanning && !state.project.description) {
    blockers.push(
      blocker({
        state,
        id: "blocker_missing_creative_north_star",
        title: "Creative north star is not set yet",
        severity: "medium",
        reason: "A one-sentence creative anchor can improve schedule, locations, crew, equipment, and approval decisions.",
        affectedPhase: "awarded",
        requiredBefore: "pre_pro",
        sourceRecord: sourceRecord(projectId, "creative_workspace", "Creative north star", projectId, "creative"),
      }),
    );
  }

  if (needsCreativePlanning && !state.project.deliverableNotes) {
    blockers.push(
      blocker({
        state,
        id: "blocker_missing_creative_deliverable_context",
        title: "Creative deliverable context is not set yet",
        severity: "medium",
        reason: "Deliverables are easier to schedule, budget, and review when creative intent is visible.",
        affectedPhase: "awarded",
        requiredBefore: "pre_pro",
        sourceRecord: sourceRecord(projectId, "creative_workspace", "Creative deliverable context", projectId, "creative"),
      }),
    );
  }

  if (needsCreativePlanning && state.shotLists.length === 0) {
    blockers.push(
      blocker({
        state,
        id: "blocker_missing_creative_shot_list",
        title: "Shot list is not started yet",
        severity: state.scheduleDays.length > 0 ? "high" : "medium",
        reason: "A shot list tied to creative intent can improve crew, schedule, location, equipment, safety, and VFX decisions.",
        affectedPhase: "pre_pro",
        requiredBefore: "shoot",
        sourceRecord: sourceRecord(projectId, "creative_workspace", "Shot list", undefined, "creative"),
      }),
    );
  }

  const phaseRelevantOpenCriticalTasks = state.tasks.filter(
    (item) =>
      item.isCritical &&
      statusOpen(item.status) &&
      taskRelevantToCurrentPhase(state.project.phase, item),
  );

  for (const task of phaseRelevantOpenCriticalTasks) {
    blockers.push(
      blocker({
        state,
        id: `blocker_task_${task.id}`,
        title: task.title,
        severity: task.priority === "high" ? "high" : "medium",
        reason: task.description ?? "This important task is still open.",
        ownerId: task.assigneeId,
        ownerLabel: task.assigneeName ?? "Unassigned",
        dueDate: isoDate(task.dueDate),
        sourceRecord: sourceRecord(projectId, "task", task.title, task.id, "tasks"),
      }),
    );
  }

  if (phaseRelevantOpenCriticalTasks.some((task) => !task.assigneeId)) {
    blockers.push(
      blocker({
        state,
        id: "blocker_unassigned_critical_tasks",
        title: "Important work has no owner",
        severity: "high",
        reason: "Assigning an owner will make the next move easier to execute.",
        ownerLabel: "Producer",
        sourceRecord: sourceRecord(projectId, "task_board", "Task board", undefined, "tasks"),
      }),
    );
  }

  if (productionGuidanceActive && signals.safetyCritical && !state.safetyPlan) {
    blockers.push(
      blocker({
        state,
        id: "blocker_missing_safety_plan",
        title: "Safety plan is not set for specialty-risk work",
        severity: "critical",
        reason: "Drone, pyro, firearms, stunts, minors, vehicles, or water signals carry high consequence and are worth confirming before shoot work.",
        dueDate,
        sourceRecord: sourceRecord(projectId, "project", "Project risk signals", projectId, "overview"),
      }),
    );
  }

  if (
    productionGuidanceActive &&
    state.safetyPlan &&
    (!state.safetyPlan.hospitalName ||
      !state.safetyPlan.hospitalAddress ||
      !state.safetyPlan.hospitalPhone ||
      !state.safetyPlan.hospitalDistance)
  ) {
    blockers.push(
      blocker({
        state,
        id: "blocker_missing_hospital",
        title: "Emergency hospital information is not set yet",
        severity: signals.safetyCritical ? "high" : "medium",
        reason: "Hospital name, address, phone, and distance are useful before active shoot work.",
        dueDate,
        sourceRecord: sourceRecord(projectId, "safety_plan", "Safety plan", state.safetyPlan.id, "safety"),
      }),
    );
  }

  if (productionGuidanceActive && signals.hasPyro) {
    const hasFireMarshalPermit = state.permits.some(
      (permit) => permit.kind === "fire_marshal" && Boolean(permit.approvedAt),
    );
    if (!hasFireMarshalPermit) {
      blockers.push(
        blocker({
          state,
          id: "blocker_pyro_fire_marshal",
          title: "Fire marshal / pyro clearance is not confirmed yet",
          severity: "critical",
          reason: "Pyro work has high operational consequence; confirm fire marshal clearance and related documentation before shoot work.",
          dueDate,
          sourceRecord: sourceRecord(projectId, "permit", "Fire marshal permit", undefined, "safety"),
        }),
      );
    }
    if (!hasValidCoiForTrigger(state, "pyro")) {
      blockers.push(
        blocker({
          state,
          id: "blocker_pyro_coi",
          title: "COI with pyro exposure is not confirmed yet",
          severity: "critical",
          reason: "Insurance coverage for pyro exposure is worth confirming before shoot-day execution.",
          dueDate,
          sourceRecord: sourceRecord(projectId, "insurance_request", "Pyro COI", undefined, "safety"),
        }),
      );
    }
  }

  if (productionGuidanceActive && signals.hasFirearms && !hasValidCoiForTrigger(state, "firearms")) {
    blockers.push(
      blocker({
        state,
        id: "blocker_firearms_coi",
        title: "COI with firearms exposure is not confirmed yet",
        severity: "critical",
        reason: "Firearms exposure has high operational consequence; confirm insurance coverage before shoot work.",
        dueDate,
        sourceRecord: sourceRecord(projectId, "insurance_request", "Firearms COI", undefined, "safety"),
      }),
    );
  }

  if (productionGuidanceActive && signals.hasDrone) {
    const hasAirspacePermit = state.permits.some(
      (permit) => ["airspace", "other"].includes(permit.kind) && Boolean(permit.approvedAt),
    );
    if (!hasAirspacePermit) {
      blockers.push(
        blocker({
          state,
          id: "blocker_drone_airspace",
          title: "Drone / airspace clearance is not confirmed yet",
          severity: "high",
          reason: "Drone work benefits from pilot, location, and airspace clearance review before shoot.",
          dueDate,
          sourceRecord: sourceRecord(projectId, "permit", "Drone permit / airspace review", undefined, "safety"),
        }),
      );
    }
    if (!hasValidCoiForTrigger(state, "drone")) {
      blockers.push(
        blocker({
          state,
          id: "blocker_drone_coi",
          title: "Drone COI is not confirmed yet",
          severity: "medium",
          reason: "Drone exposure should be covered by a COI or vendor insurance record.",
          dueDate,
          sourceRecord: sourceRecord(projectId, "insurance_request", "Drone COI", undefined, "safety"),
        }),
      );
    }
  }

  if (productionGuidanceActive && signals.permitRequired && state.permits.length === 0) {
    blockers.push(
      blocker({
        state,
        id: "blocker_missing_permit_path",
        title: "Permit path is not documented yet",
        severity: "medium",
        reason: "Location and specialty activity signals are easier to manage with a permit decision or no-permit rationale.",
        dueDate,
        sourceRecord: sourceRecord(projectId, "permit", "Permit records", undefined, "safety"),
      }),
    );
  }

  if (productionGuidanceActive) for (const permit of state.permits) {
    if (!permit.approvedAt || permit.requirements.some((requirement) => !requirement.completed)) {
      blockers.push(
        blocker({
          state,
          id: `blocker_permit_${permit.id}`,
          title: `${permit.name} is not confirmed yet`,
          severity: permit.kind === "fire_marshal" || permit.kind === "airspace" ? "high" : "medium",
          reason: "Permit record is not approved yet or still has open requirements.",
          dueDate,
          sourceRecord: sourceRecord(projectId, "permit", permit.name, permit.id, "safety"),
        }),
      );
    }
  }

  if (productionGuidanceActive && state.scheduleDays.length > 0) {
    const missingCallSheetDays = state.scheduleDays.filter((day) => !day.callSheetId);
    if (missingCallSheetDays.length > 0) {
      blockers.push(
        blocker({
          state,
          id: "blocker_missing_call_sheets",
          title: "Schedule days do not have call sheets yet",
          severity: "high",
          reason: `${missingCallSheetDays.length} schedule day${missingCallSheetDays.length === 1 ? "" : "s"} would benefit from a call sheet before shoot work.`,
          dueDate,
          sourceRecord: sourceRecord(projectId, "schedule", "Schedule days", undefined, "schedule"),
        }),
      );
    }
  }

  if (productionGuidanceActive) for (const sheet of state.callSheets) {
    if (sheet.status !== "confirmed" || sheet.crewCallCount === 0 || !sheet.hasHospital) {
      blockers.push(
        blocker({
          state,
          id: `blocker_call_sheet_${sheet.id}`,
          title: `Call sheet ${isoDate(sheet.shootDate)} is not finalized yet`,
          severity: "medium",
          reason: "Final call sheets are more useful when confirmed, populated with crew calls, and paired with emergency information.",
          dueDate: isoDate(sheet.shootDate),
          sourceRecord: sourceRecord(projectId, "call_sheet", `Call sheet ${isoDate(sheet.shootDate)}`, sheet.id, "callsheets"),
        }),
      );
    }
  }

  const missingLocationAgreement = productionGuidanceActive && state.projectLocations.length > 0 &&
    !locationAgreementOnFile(state);
  if (missingLocationAgreement) {
    blockers.push(
      blocker({
        state,
        id: "blocker_location_agreement",
        title: "Location agreement is not on file yet",
        severity: "medium",
        reason: "A booked or scheduled location is easier to manage with an agreement or release on file. Mark one Signed on the location, or upload the paperwork to Files.",
        dueDate,
        sourceRecord: sourceRecord(projectId, "project_location", "Location agreement", undefined, "locations"),
      }),
    );
  }

  const missingTalentReleases = productionGuidanceActive ? state.projectCasts.filter(
    (cast) => cast.releaseFormStatus !== "SIGNED",
  ) : [];
  if (missingTalentReleases.length > 0) {
    blockers.push(
      blocker({
        state,
        id: "blocker_talent_releases",
        title: "Talent releases are still open",
        severity: "medium",
        reason: `${missingTalentReleases.length} cast/talent assignment${missingTalentReleases.length === 1 ? "" : "s"} does not have a signed release yet.`,
        dueDate,
        sourceRecord: sourceRecord(projectId, "project_cast", "Cast / Talent", undefined, "cast"),
      }),
    );
  }

  if (productionGuidanceActive && signals.hasMinors) {
    const hasGuardian = state.projectCasts.some((cast) =>
      /\bguardian|parent|minor\b/i.test(
        [cast.castMember.notes, cast.castMember.tags, cast.characterName].filter(Boolean).join(" "),
      ),
    );
    if (!hasGuardian) {
      blockers.push(
        blocker({
          state,
          id: "blocker_minor_guardian_review",
          title: "Youth talent guardian/minor review is worth confirming",
          severity: "critical",
          reason: "Minor work rules are state-specific and carry high consequence, so producer/legal review is useful before shoot.",
          dueDate,
          sourceRecord: sourceRecord(projectId, "project_cast", "Cast / Talent", undefined, "cast"),
        }),
      );
    }
  }

  const unique = new Map<string, ProjectBlocker>();
  for (const item of blockers) {
    unique.set(slugId("blocker", item.id), { ...item, id: slugId("blocker", item.id) });
  }
  return [...unique.values()].sort((a, b) => {
    const rank = { critical: 4, high: 3, medium: 2, low: 1 };
    return rank[b.severity] - rank[a.severity] || a.title.localeCompare(b.title);
  });
}

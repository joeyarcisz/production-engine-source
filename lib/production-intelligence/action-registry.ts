import type {
  AccuracyIssue,
  AuthorityLevel,
  ProjectBlocker,
  ProjectCommandState,
  ProjectDecision,
  ProjectRisk,
  RecommendedAction,
  SupportedCommandAction,
} from "./types";
import { sourceRecord } from "./utils";

export interface ProjectIntelligenceActionDefinition {
  name: SupportedCommandAction;
  label: string;
  description: string;
  inputSchema: string;
  outputSchema: string;
  authorityLevel: AuthorityLevel;
  allowedEntities: string[];
  validationRules: string[];
  rollbackBehavior: string;
  auditLogging: string;
}

export const PROJECT_INTELLIGENCE_ACTION_REGISTRY: Record<string, ProjectIntelligenceActionDefinition> = {
  resolve_hospital_from_location: {
    name: "resolve_hospital_from_location",
    label: "Set Hospital",
    description: "Compute and write emergency hospital fields from a confirmed project location and risk profile.",
    inputSchema: "{ projectId, confirmedRiskProfile? }",
    outputSchema: "{ status, hospital?, caveat? }",
    authorityLevel: "L3",
    allowedEntities: ["Project", "ProjectLocation", "Location", "SafetyPlan", "ProjectBlocker"],
    validationRules: ["Needs a confirmed project location", "Needs known or explicitly confirmed risk profile", "Writes all hospital fields together"],
    rollbackBehavior: "Overwrite hospital fields from Safety tab or rerun with a manually chosen facility.",
    auditLogging: "Logs old and new safetyPlan hospital fields to project activity.",
  },
  sync_intelligence: {
    name: "sync_intelligence",
    label: "Sync Intelligence",
    description: "Recompute project intelligence from current source records.",
    inputSchema: "{ projectId }",
    outputSchema: "{ audit, generatedAt }",
    authorityLevel: "L1",
    allowedEntities: ["ProjectAuditRun", "ProjectReadinessSnapshot", "ProjectBlocker", "ProjectRisk", "ProjectAccuracyIssue"],
    validationRules: ["Reads current project state before generating a new audit run"],
    rollbackBehavior: "No source mutation; previous audit runs remain stored.",
    auditLogging: "Existing command audit logging records score, guidance items, risks, and issue counts.",
  },
  generate_discrepancy_report: {
    name: "generate_discrepancy_report",
    label: "Budget Report",
    description: "Stage an internal budget discrepancy report without changing budget or estimate values.",
    inputSchema: "{ actionId, title, reason, sourceRecords }",
    outputSchema: "{ draft }",
    authorityLevel: "L2",
    allowedEntities: ["ProjectAutomationDraft", "Project", "ProjectBudget", "Estimate"],
    validationRules: ["No budget mutation", "Draft only"],
    rollbackBehavior: "Delete or supersede the staged draft.",
    auditLogging: "Logs staged draft to project activity.",
  },
  create_task: {
    name: "create_task",
    label: "Create Task",
    description: "Create an internal project task from an intelligence item.",
    inputSchema: "{ title, reason, priority, sourceRecord }",
    outputSchema: "{ task }",
    authorityLevel: "L3",
    allowedEntities: ["TaskBoard", "Task"],
    validationRules: ["Project task board exists or is created", "No external communication"],
    rollbackBehavior: "Complete, edit, or delete the created task through the task board.",
    auditLogging: "Logs created task id, source action, and authority level.",
  },
  assign_owner: {
    name: "assign_owner",
    label: "Assign Owner",
    description: "Assign an internal owner by creating or updating a structured project task assignment.",
    inputSchema: "{ ownerLabel, ownerId?, title, reason }",
    outputSchema: "{ task, ownerReference }",
    authorityLevel: "L3",
    allowedEntities: ["AdminUser", "Contact", "CrewMember", "Task"],
    validationRules: ["Searches internal users, contacts, and crew directory", "Persists a structured owner reference in the task/activity metadata"],
    rollbackBehavior: "Edit the task assignee or create a replacement owner assignment.",
    auditLogging: "Logs old/new owner reference to project activity.",
  },
  assign_crew: {
    name: "assign_crew",
    label: "Assign Crew",
    description: "Create a suggested, held, or booked crew assignment from the crew directory.",
    inputSchema: "{ crewMemberId?, name, role, bookingStatus }",
    outputSchema: "{ projectCrew }",
    authorityLevel: "L3",
    allowedEntities: ["CrewMember", "ProjectCrew"],
    validationRules: ["Uses crew roster for people, not budget actions", "Defaults to suggested unless explicitly held/booked"],
    rollbackBehavior: "Change booking status or remove the project crew row with confirmation.",
    auditLogging: "Logs project crew row and booking status to project activity.",
  },
  draft_email: {
    name: "draft_email",
    label: "Draft Message",
    description: "Stage an editable external communication draft. Nothing is sent.",
    inputSchema: "{ subject?, body?, sourceRecords }",
    outputSchema: "{ draft }",
    authorityLevel: "L2",
    allowedEntities: ["ProjectAutomationDraft"],
    validationRules: ["Draft only", "External send requires existing approval/send workflow"],
    rollbackBehavior: "Edit or discard the draft.",
    auditLogging: "Logs staged draft id and source records.",
  },
  generate_document: {
    name: "generate_document",
    label: "Stage Artifact",
    description: "Stage an internal artifact such as a checklist, agenda, or discrepancy report.",
    inputSchema: "{ title, reason, draftType }",
    outputSchema: "{ draft }",
    authorityLevel: "L2",
    allowedEntities: ["ProjectAutomationDraft"],
    validationRules: ["Artifact is internal unless exported by a human"],
    rollbackBehavior: "Edit or discard the staged artifact.",
    auditLogging: "Logs staged artifact id and source records.",
  },
  mark_resolved: {
    name: "mark_resolved",
    label: "Handle",
    description: "Handle a non-sensitive source-backed task or command item.",
    inputSchema: "{ resolutionNote, sourceRecord }",
    outputSchema: "{ status, source? }",
    authorityLevel: "L3",
    allowedEntities: ["Task", "ProjectBlocker", "ProjectRisk", "ProjectAccuracyIssue"],
    validationRules: ["Protected safety/legal/insurance/permit items should mutate source records instead of audit rows"],
    rollbackBehavior: "Reopen the source task or rerun the audit if the source state regresses.",
    auditLogging: "Logs resolution note and source task id.",
  },
  dismiss_with_reason: {
    name: "dismiss_with_reason",
    label: "Dismiss",
    description: "Dismiss a stale or non-applicable intelligence item with a short reason.",
    inputSchema: "{ dismissalReason }",
    outputSchema: "{ status }",
    authorityLevel: "L3",
    allowedEntities: ["ProjectBlocker", "ProjectRisk", "ProjectAccuracyIssue", "ProjectDecision"],
    validationRules: ["Reason improves future suggestions", "High-consequence protected source items need explicit confirmation elsewhere"],
    rollbackBehavior: "Rerun intelligence from source records; the item can reappear if still true.",
    auditLogging: "Logs dismissal reason.",
  },
};

function hasConfirmedLocation(state: ProjectCommandState) {
  return state.projectLocations.some((projectLocation) =>
    ["CONFIRMED", "HOLD"].includes((projectLocation as { status?: string }).status ?? "") ||
    ["CONFIRMED", "CONTRACTED"].includes((projectLocation.location as { status?: string }).status ?? ""),
  );
}

function missingHospitalAction(state: ProjectCommandState, blocker: ProjectBlocker): RecommendedAction {
  const locationConfirmed = hasConfirmedLocation(state);
  const source = locationConfirmed
    ? blocker.sourceRecord
    : sourceRecord(state.project.projectId, "location", "Project locations", undefined, "locations");

  return {
    id: `action_${blocker.id}`,
    projectId: blocker.projectId,
    title: locationConfirmed ? "Set emergency hospital from confirmed location" : "Set confirmed location for emergency hospital",
    reason: locationConfirmed
      ? `${blocker.reason} The Copilot can compute a facility from the confirmed project location.`
      : "A confirmed project location helps compute emergency hospital information accurately.",
    priority: blocker.severity,
    ownerLabel: blocker.ownerLabel,
    sourceRecord: source,
    actionKey: "emergency_hospital_missing",
    authorityLevel: locationConfirmed ? "L3" : "L2",
    primaryActionLabel: locationConfirmed ? "Set Hospital" : "Set Location",
    primaryOperation: locationConfirmed ? "resolve_hospital_from_location" : "open_source_record",
    supportedActions: locationConfirmed
      ? ["resolve_hospital_from_location", "open_source_record", "create_task", "draft_email"]
      : ["open_source_record", "draft_email", "create_task"],
  };
}

export function actionFromBlocker(state: ProjectCommandState, blocker: ProjectBlocker): RecommendedAction {
  if (blocker.id.includes("missing_hospital")) {
    return missingHospitalAction(state, blocker);
  }

  const canResolveFromCommand = blocker.sourceRecord?.type === "task" && Boolean(blocker.sourceRecord.id);
  const supportedActions: SupportedCommandAction[] = [
    "open_source_record",
    "create_task",
    ...(blocker.title.toLowerCase().includes("crew") ? (["assign_crew"] as const) : []),
    "assign_owner",
    "draft_email",
    "generate_document",
    ...(canResolveFromCommand ? (["mark_resolved"] as const) : []),
    "dismiss_with_reason",
  ];

  return {
    id: `action_${blocker.id}`,
    projectId: blocker.projectId,
    title: blocker.title.startsWith("Resolve") ? blocker.title : `Handle ${blocker.title}`,
    reason: blocker.reason,
    priority: blocker.severity,
    ownerLabel: blocker.ownerLabel,
    sourceRecord: blocker.sourceRecord,
    actionKey: blocker.id,
    authorityLevel: canResolveFromCommand ? "L3" : "L2",
    primaryOperation: canResolveFromCommand ? "mark_resolved" : undefined,
    supportedActions,
  };
}

export function actionFromRisk(risk: ProjectRisk): RecommendedAction {
  return {
    id: `action_${risk.id}`,
    projectId: risk.projectId,
    title: risk.recommendedAction,
    reason: risk.reason,
    priority: risk.severity,
    ownerLabel: risk.ownerLabel,
    sourceRecord: risk.evidence[0],
    actionKey: risk.id,
    authorityLevel: risk.category === "Budget" ? "L4" : "L3",
    supportedActions: risk.category === "Budget"
      ? ["open_source_record", "generate_discrepancy_report", "create_task", "sync_intelligence"]
      : ["open_source_record", "create_task", "assign_owner", "draft_email", "generate_document", "dismiss_with_reason"],
  };
}

export function actionFromDecision(decision: ProjectDecision): RecommendedAction {
  return {
    id: `action_${decision.id}`,
    projectId: decision.projectId,
    title: `Decide: ${decision.title}`,
    reason: decision.reason,
    priority: "high",
    ownerLabel: decision.ownerLabel,
    sourceRecord: decision.sourceRecords[0],
    actionKey: decision.id,
    authorityLevel: "L4",
    supportedActions: ["open_source_record", "create_task", "assign_owner", "draft_email", "dismiss_with_reason"],
  };
}

export function actionFromAccuracyIssue(issue: AccuracyIssue): RecommendedAction {
  const isBudget = issue.category === "budget_conflict";
  return {
    id: `action_${issue.id}`,
    projectId: issue.projectId,
    title: isBudget ? "Sync or report budget conflict" : issue.recommendedFix,
    reason: issue.description,
    priority: issue.severity,
    sourceRecord: issue.evidence[0],
    actionKey: issue.id,
    authorityLevel: isBudget ? "L4" : issue.severity === "critical" ? "L4" : "L3",
    primaryActionLabel: isBudget ? "Sync Intelligence" : undefined,
    primaryOperation: isBudget ? "sync_intelligence" : undefined,
    supportedActions: isBudget
      ? ["sync_intelligence", "open_source_record", "generate_discrepancy_report", "create_task"]
      : ["open_source_record", "create_task", "assign_owner", "generate_document", "dismiss_with_reason"],
  };
}

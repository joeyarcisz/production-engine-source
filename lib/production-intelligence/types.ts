import type { ProjectPhase } from "@prisma/client";

export type GeneratedBy = "system" | "user" | "assistant";
export type FindingStatus = "open" | "resolved" | "dismissed";
export type Severity = "critical" | "high" | "medium" | "low";
export type Probability = "high" | "medium" | "low" | "unknown";
export type Impact = "high" | "medium" | "low" | "unknown";
export type ReadinessStatus = "ready" | "caution" | "blocked" | "unknown";
export type RiskLevel = "Low" | "Medium" | "High" | "Critical" | "Unknown";
export type AuthorityLevel = "L1" | "L2" | "L3" | "L4" | "L5";

export type ReadinessCategoryKey =
  | "creative"
  | "schedule"
  | "crew"
  | "equipment"
  | "locations"
  | "safety"
  | "permits"
  | "insurance"
  | "budget"
  | "clientApprovals"
  | "callSheets"
  | "deliverables"
  | "postWrap";

export interface SourceRecord {
  type: string;
  id?: string;
  label: string;
  href?: string;
}

export interface RiskEvidence extends SourceRecord {
  detail?: string;
}

export interface AccuracyEvidence extends SourceRecord {
  observedValue?: string | number | null;
  expectedValue?: string | number | null;
  detail?: string;
}

export interface ReadinessCategoryResult {
  key: ReadinessCategoryKey;
  label: string;
  score: number;
  status: ReadinessStatus;
  missingRequirements: string[];
  blockingItems: string[];
  sourceRecords: SourceRecord[];
  lastEvaluatedAt: string;
}

export interface ReadinessResult {
  projectId: string;
  overallScore: number;
  riskLevel: RiskLevel;
  categories: ReadinessCategoryResult[];
  lastEvaluatedAt: string;
}

export interface ProjectRisk {
  id: string;
  projectId: string;
  title: string;
  category:
    | "Safety"
    | "Schedule"
    | "Budget"
    | "Crew"
    | "Equipment"
    | "Location"
    | "Legal / Insurance"
    | "Client approval"
    | "Data accuracy"
    | "Deliverables"
    | "Vendor dependency";
  severity: Severity;
  probability: Probability;
  impact: Impact;
  reason: string;
  evidence: RiskEvidence[];
  recommendedAction: string;
  ownerId?: string;
  ownerLabel?: string;
  dueDate?: string;
  sourceType?: string;
  sourceId?: string;
}

export interface ProjectBlocker {
  id: string;
  projectId: string;
  title: string;
  severity: Severity;
  reason: string;
  ownerId?: string;
  ownerLabel?: string;
  dueDate?: string;
  sourceRecord?: SourceRecord;
  affectedPhase: ProjectPhase;
  requiredBefore: ProjectPhase;
  status: FindingStatus;
}

export interface ProjectDecision {
  id: string;
  projectId: string;
  title: string;
  reason: string;
  options: string[];
  recommendedOption: string;
  financialImpact: string;
  scheduleImpact: string;
  safetyImpact: string;
  requiredByDate?: string;
  ownerId?: string;
  ownerLabel?: string;
  status: "open" | "approved" | "rejected" | "deferred";
  sourceRecords: SourceRecord[];
  auditTrail: Array<{ at: string; actor: string; action: string; note?: string }>;
}

export interface DependencyItem {
  id: string;
  title: string;
  status: "complete" | "blocked" | "missing" | "pending" | "unknown";
  ownerLabel?: string;
  sourceRecord?: SourceRecord;
  blocks?: string[];
}

export interface ProjectDependencyChain {
  id: string;
  projectId: string;
  name: string;
  scenario: string;
  status: "clear" | "at_risk" | "blocked";
  items: DependencyItem[];
  sourceRecords: SourceRecord[];
}

export interface AccuracyIssue {
  id: string;
  projectId: string;
  title: string;
  severity: Severity;
  category:
    | "date_conflict"
    | "budget_conflict"
    | "scope_conflict"
    | "schedule_conflict"
    | "assignment_conflict"
    | "missing_required_field"
    | "stale_data"
    | "duplicate_data"
    | "unsafe_state"
    | "approval_conflict";
  description: string;
  evidence: AccuracyEvidence[];
  recommendedFix: string;
  canAutoFix: boolean;
  status: FindingStatus;
}

export interface RecommendedAction {
  id: string;
  projectId: string;
  title: string;
  reason: string;
  priority: Severity;
  ownerLabel?: string;
  sourceRecord?: SourceRecord;
  authorityLevel?: AuthorityLevel;
  primaryActionLabel?: string;
  primaryOperation?: SupportedCommandAction;
  actionKey?: string;
  supportedActions: Array<
    SupportedCommandAction
  >;
}

export type SupportedCommandAction =
  | "open_source_record"
  | "create_task"
  | "draft_email"
  | "generate_document"
  | "assign_owner"
  | "assign_crew"
  | "assign_producer"
  | "assign_reviewer"
  | "mark_resolved"
  | "dismiss_with_reason"
  | "resolve_hospital_from_location"
  | "sync_intelligence"
  | "generate_discrepancy_report";

export interface AutomationDraftOpportunity {
  id: string;
  projectId: string;
  title: string;
  draftType:
    | "fire_marshal_notification"
    | "coi_request"
    | "emt_medic_booking_request"
    | "fire_safety_officer_booking_request"
    | "safety_meeting_agenda"
    | "client_status_update"
    | "vendor_confirmation_email"
    | "call_sheet_readiness_checklist"
    | "permit_checklist"
    | "location_agreement_checklist"
    | "budget_discrepancy_report";
  reason: string;
  authorityLevel: 3;
  sourceRecords: SourceRecord[];
}

export interface PhaseGateRequirement {
  key: string;
  label: string;
  status: "met" | "missing" | "blocked" | "warning";
  severity: Severity;
  sourceRecords: SourceRecord[];
  reason?: string;
}

export interface PhaseGateResult {
  projectId: string;
  targetPhase: ProjectPhase;
  allowed: boolean;
  requiresOverride: boolean;
  criticalBlockers: ProjectBlocker[];
  requirements: PhaseGateRequirement[];
  evaluatedAt: string;
}

export interface ProjectCommandAudit {
  projectId: string;
  generatedAt: string;
  readiness: ReadinessResult;
  blockers: ProjectBlocker[];
  risks: ProjectRisk[];
  decisions: ProjectDecision[];
  dependencyChains: ProjectDependencyChain[];
  accuracyIssues: AccuracyIssue[];
  recommendedActions: RecommendedAction[];
  automationDrafts: AutomationDraftOpportunity[];
  summary: string;
  lastAuditId?: string;
}

export interface ProjectCommandSnapshot {
  projectId: string;
  title: string;
  clientName: string | null;
  projectType: string | null;
  phase: ProjectPhase;
  startDate: Date | null;
  endDate: Date | null;
  budgetLow: number | null;
  budgetHigh: number | null;
  description: string | null;
  notes: string | null;
  director: string | null;
  producer: string | null;
  deliverableNotes: string | null;
  shootLocation: string | null;
}

export interface ProjectCommandState {
  project: ProjectCommandSnapshot;
  scheduleDays: Array<{
    id: string;
    date: Date;
    startTime: string;
    wrapTime: string | null;
    locationName: string | null;
    locationAddress: string | null;
    crewAssigned: number;
    equipmentAssigned: number;
    callSheetId: string | null;
    shotListCount: number;
  }>;
  callSheets: Array<{
    id: string;
    shootDate: Date;
    callTime: string;
    wrapTime: string | null;
    status: string;
    locationName: string | null;
    locationAddress: string | null;
    crewCallCount: number;
    hasWeather: boolean;
    hasHospital: boolean;
    linkedScheduleDayId: string | null;
  }>;
  shotLists: Array<{
    id: string;
    title: string;
    shotCount: number;
    completedShotCount: number;
    scheduleDayId: string | null;
  }>;
  projectCrew: Array<{
    id: string;
    name: string;
    role: string;
    bookingStatus: string | null;
    crewMemberId: string | null;
  }>;
  projectEquipment: Array<{
    id: string;
    itemName: string;
    category: string | null;
    quantity: number;
    dailyRate: number | null;
    notes: string | null;
  }>;
  projectLocations: Array<{
    id: string;
    role: string | null;
    status: string;
    location: {
      id: string;
      name: string;
      address: string | null;
      city: string | null;
      state: string | null;
      status: string;
      /** Uppercased: DRAFT / SENT / SIGNED, as the Locations tab writes them. */
      agreements: Array<{ id: string; fileName: string; status: string }>;
    };
  }>;
  tasks: Array<{
    id: string;
    title: string;
    description: string | null;
    status: string;
    priority: string;
    category: string | null;
    department: string | null;
    dueDate: Date | null;
    isCritical: boolean;
    assigneeId: string | null;
    assigneeName: string | null;
    updatedAt: Date;
    checklistTotal: number;
    checklistComplete: number;
  }>;
  safetyPlan: {
    id: string;
    hospitalName: string | null;
    hospitalAddress: string | null;
    hospitalPhone: string | null;
    hospitalDistance: string | null;
    evacuationPlan: string | null;
    insuranceNotes: string | null;
    briefingDocument: string | null;
    notes: string | null;
    risks: Array<{
      id: string;
      sequence: string;
      description: string;
      severity: string;
      mitigation: string;
      status: string;
    }>;
    equipment: Array<{
      id: string;
      item: string;
      sourced: boolean;
      assignedTo: string | null;
    }>;
    certifications: Array<{
      id: string;
      personName: string;
      certType: string;
      expirationDate: Date | null;
      fileUrl: string | null;
    }>;
    files: Array<{
      id: string;
      category: string;
      fileName: string;
      fileUrl: string;
    }>;
  } | null;
  permits: Array<{
    id: string;
    kind: string;
    jurisdiction: string;
    name: string;
    submittedAt: Date | null;
    approvedAt: Date | null;
    expiresAt: Date | null;
    requirements: Array<{ id: string; label: string; completed: boolean }>;
  }>;
  insuranceRequests: Array<{
    id: string;
    triggerKind: string;
    description: string;
    records: Array<{
      id: string;
      status: string;
      certificateReceivedAt: Date | null;
      endorsementReceivedAt: Date | null;
      expiresAt: Date | null;
    }>;
  }>;
  projectBudget: {
    id: string;
    contractedBaseCents: number | null;
    internalBudgetCents: number | null;
    lineItems: Array<{
      id: string;
      category: string;
      description: string;
      rate: number;
      quantity: number;
      days: number;
      otRate: number;
      otHours: number;
      markupPercent: number;
      actual: number | null;
    }>;
  } | null;
  changeOrders: Array<{
    id: string;
    title: string;
    status: string;
    clientPriceDeltaCents: number | null;
  }>;
  approvals: {
    pendingDecisions: Array<{
      id: string;
      stepName: string;
      chainName: string;
    }>;
    holds: Array<{ id: string; reason: string }>;
  };
  deliverables: Array<{
    id: string;
    title: string;
    status: string;
    format: string | null;
    dueDate: Date | null;
    deliveredAt: Date | null;
  }>;
  projectCasts: Array<{
    id: string;
    bookingStatus: string;
    releaseFormStatus: string;
    w9Status: string;
    characterName: string | null;
    travelRequired: boolean;
    castMember: {
      id: string;
      name: string;
      agentName: string | null;
      agentEmail: string | null;
      unionStatus: string;
      website: string | null;
      imdbUrl: string | null;
      mediaKitUrl: string | null;
      notes: string | null;
      tags: string | null;
    };
  }>;
  files: Array<{
    id: string;
    category: string;
    fileName: string;
    blobUrl: string;
    castMemberId: string | null;
  }>;
  vendorQuotes: Array<{
    id: string;
    vendorName: string;
    status: string;
    description: string;
    subtotal: number;
    validUntil: Date | null;
  }>;
  vendorCommitments: Array<{
    id: string;
    vendorName: string;
    status: string;
    description: string;
    startDate: Date | null;
    endDate: Date | null;
  }>;
  holds: Array<{
    id: string;
    resourceType: string;
    status: string;
    startDate: Date | null;
    endDate: Date | null;
    reason: string | null;
    ownerUserId: string | null;
  }>;
  bookings: Array<{
    id: string;
    resourceType: string;
    startDate: Date | null;
    endDate: Date | null;
    cancelledAt: Date | null;
  }>;
  dprs: Array<{
    id: string;
    status: string;
    shootDate: Date;
  }>;
  archiveRecords: Array<{ id: string; storagePath: string | null }>;
  clientInvoices: Array<{ id: string; status: string; total: number }>;
}

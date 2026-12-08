import type { CallSheetCrewRow } from "./call-sheet-key-contacts";

// ═══════════════════════════════════════════════════════
// PRODUCTION MANAGEMENT TYPE DEFINITIONS
// ═══════════════════════════════════════════════════════

import type { ProjectPhase } from "@prisma/client";

// ── Project ──

export type ProjectStatus = "pre_production" | "production" | "post_production" | "wrap" | "closed" | "archived";

export const PROJECT_STATUSES: { value: ProjectStatus; label: string; color: string }[] = [
  { value: "pre_production", label: "Pre-Production", color: "#4488ff" },
  { value: "production", label: "Production", color: "#44cc88" },
  { value: "post_production", label: "Post-Production", color: "#d4a054" },
  { value: "wrap", label: "Wrap", color: "#999999" },
  { value: "closed", label: "Closed", color: "#555555" },
  // Deprecated lifecycle value: backfilled to "closed" + deletedAt in the
  // soft-delete convergence migration. Kept in the type union for one
  // migration cycle because Postgres cannot DROP VALUE on the underlying
  // enum without rebuilding the type.
  { value: "archived", label: "Archived", color: "#555555" },
];

/**
 * The list offers only the lifecycle statuses. A spine value still on a row
 * (ACTIVE was the column default and what accepting an estimate wrote) had no
 * option, so the status menu fell back to its first entry, showed
 * "Pre-Production" for a status it was not, and could not set it. A leftover
 * ACTIVE reads as the pre-production it meant, COMPLETE as closed and
 * ARCHIVED as archived.
 */
export function projectListStatus(status: string): ProjectStatus {
  if (status === "ACTIVE") return "pre_production";
  if (status === "COMPLETE") return "closed";
  if (status === "ARCHIVED") return "archived";
  return status as ProjectStatus;
}

export const PROJECT_TYPES = [
  "commercial",
  "brand-film",
  "social-media",
  "corporate",
  "documentary",
  "event",
  "product-demo",
  "music-video",
  "testimonial",
  "training",
  "narrative",
  "other",
] as const;

export type ProjectType = (typeof PROJECT_TYPES)[number];

export const PROJECT_TYPE_LABELS: Record<string, string> = {
  commercial: "Commercial",
  "brand-film": "Brand Film",
  "social-media": "Social Media",
  corporate: "Corporate",
  documentary: "Documentary",
  event: "Event",
  "product-demo": "Product Demo",
  "music-video": "Music Video",
  testimonial: "Testimonial",
  training: "Training",
  narrative: "Narrative",
  other: "Other",
};

/**
 * Help for the project-header money fields, which look like they set a budget
 * and do not.
 *
 * `budgetLow` and `budgetHigh` land on Project.budgetLowCents and
 * budgetHighCents. Nothing in lib/budget-utils reads them: the Budget tab's
 * margin math runs off ProjectBudget.contractedBaseCents, a different column
 * on a different record. The one place the range does bite is
 * lib/production-intelligence/accuracy/evaluate-accuracy-issues.ts, which
 * raises a budget_conflict when the projected budget falls outside it.
 */
export const PROJECT_FIELD_KEYS = ["budgetLow", "budgetHigh"] as const;

export type ProjectFieldKey = (typeof PROJECT_FIELD_KEYS)[number];

export const PROJECT_FIELD_HELP: Record<ProjectFieldKey, string> = {
  budgetLow:
    "The bottom of the range the client has talked about. It is a reference figure on the project header, not a budget: it does not create line items and it does not set Contracted Base on the Budget tab, which is the number margin is computed from.",
  budgetHigh:
    "The top of the same range. The project audit flags a conflict when the Budget tab's projected total lands more than 15 percent above this figure, so keep it honest or expect to be told about it.",
};

export interface ProjectSummary {
  id: string;
  title: string;
  color: string | null;
  clientName: string | null;
  clientLogoUrl: string | null;
  status: ProjectStatus;
  phase: ProjectPhase;
  projectType: string | null;
  startDate: string | null;
  endDate: string | null;
  budgetLow: number | null;
  budgetHigh: number | null;
  director: string | null;
  directorPersonId: string | null;
  producer: string | null;
  poNumber: string | null;
  deliverableNotes: string | null;
  shootLocation: string | null;
  agency: string | null;
  createdAt: string;
  deletedAt: string | null;
  _count?: {
    callSheets: number;
    shotLists: number;
    scheduleDays: number;
    projectCrew: number;
  };
  /**
   * Client requests on this project still waiting on the producer: the rows
   * the Client Requests tab lists. Absent when the viewer cannot open that
   * tab, so a count is never shown for rows the viewer could not read.
   */
  openClientRequests?: number;
}

export interface ProjectDetail extends ProjectSummary {
  contactId: string | null;
  contact: { id: string; name: string; company: string | null; personId?: string | null } | null;
  directorPerson: ProjectLinkedPerson | null;
  description: string | null;
  notes: string | null;
  updatedAt: string;
  callSheets: CallSheetSummary[];
  shotLists: ShotListSummary[];
  scheduleDays: ScheduleDaySummary[];
  projectCrew: ProjectCrewMember[];
  projectEquipment: ProjectEquipmentItem[];
  referenceItems?: ProjectReferenceItem[];
  briefs?: ProjectBriefItem[];
  activities?: ProjectActivityItem[];
  taskBoard?: {
    id: string;
    tasks: TaskItem[];
  } | null;
}

export interface PersonProjectionCounts {
  contacts: number;
  crewMembers: number;
  castMembers: number;
  talent: number;
  vendorContacts: number;
}

export interface ProjectLinkedPerson {
  id: string;
  displayName: string;
  primaryEmail: string | null;
  phoneMobile: string | null;
  projectionCounts?: PersonProjectionCounts;
  _count?: PersonProjectionCounts;
}

export const REFERENCE_CATEGORIES = [
  "REFERENCE",
  "MOOD",
  "SCRIPT",
  "BRIEF",
  "STORYBOARD",
  "OTHER",
] as const;

export type ReferenceCategory = (typeof REFERENCE_CATEGORIES)[number];

/**
 * Display names for ReferenceCategory. Two members need a name rather than a
 * re-casing of the stored value: MOOD reads "Moodboard" and OTHER reads
 * "Creative note". Every surface that shows a category to a producer reads it
 * from here, so the add form and the list that form writes into agree.
 *
 * Not for the category badge in ReferenceWorkspace, which prints the stored
 * value in a CSS-uppercased chip on purpose.
 */
export const REFERENCE_CATEGORY_LABELS: Record<ReferenceCategory, string> = {
  REFERENCE: "Reference",
  MOOD: "Moodboard",
  SCRIPT: "Script",
  BRIEF: "Brief",
  STORYBOARD: "Storyboard",
  OTHER: "Creative note",
};

/** Label for a category that reached the client typed as a bare string. */
export function referenceCategoryLabel(category: string): string {
  return REFERENCE_CATEGORY_LABELS[category as ReferenceCategory] ?? category;
}

export interface ProjectReferenceItem {
  id: string;
  title: string;
  category: string;
  description: string | null;
  externalUrl: string | null;
  fileUrl: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectBriefItem {
  id: string;
}

export interface ProjectActivityItem {
  id: string;
  type: string;
  description: string;
  createdAt: string;
}

// ── Call Sheets ──

export type CallSheetStatus = "draft" | "sent" | "confirmed";

export const CALL_SHEET_STATUSES: { value: CallSheetStatus; label: string; color: string }[] = [
  { value: "draft", label: "Draft", color: "#707070" },
  { value: "sent", label: "Sent", color: "#4488ff" },
  { value: "confirmed", label: "Confirmed", color: "#44cc88" },
];

export interface CallSheetSummary {
  id: string;
  projectId: string;
  shootDate: string;
  callTime: string;
  wrapTime: string | null;
  locationId: string | null;
  locationName: string | null;
  status: CallSheetStatus;
  _count?: { crewCalls: number };
}

/**
 * One shoot day of a project, serialized for the client editor. A day exists
 * whether or not its call sheet has been built, which is what lets the editor
 * say "Day 1 of 3" and offer to build day 2. See lib/call-sheet-days.ts.
 */
export interface ShootDaySummary {
  key: string;
  dayNumber: number;
  /** ISO instant; render in the workspace timezone. */
  shootDate: string;
  scheduleDayId: string | null;
  callSheetId: string | null;
  callTime: string | null;
  wrapTime: string | null;
  locationName: string | null;
  callSheetStatus: string | null;
}

export interface CallSheetDetail extends CallSheetSummary {
  project: {
    id: string;
    title: string;
    clientName?: string | null;
    clientLogoUrl?: string | null;
    producer?: string | null;
    director?: string | null;
    agency?: string | null;
    poNumber?: string | null;
  };
  locationAddress: string | null;
  parkingNotes: string | null;
  scheduleDayId: string | null;
  hospitalName: string | null;
  hospitalAddress: string | null;
  hospitalPhone: string | null;
  hospitalDistance: string | null;
  weatherSummary: string | null;
  weatherTemp: string | null;
  sunrise: string | null;
  sunset: string | null;
  generalNotes: string | null;
  specialInstructions: string | null;
  // Phase 2 Call Sheet Editor PR E: categorized equipment notes per shoot day.
  equipmentCamera: string | null;
  equipmentLighting: string | null;
  equipmentGrip: string | null;
  equipmentSpecialty: string | null;
  equipmentArriving: string | null;
  equipmentReturning: string | null;
  equipmentNotes: string | null;
  // Phase 2 Call Sheet Editor PR F: 3-period weather (morning + evening; midday rides on weatherSummary/weatherTemp).
  weatherMorningSummary: string | null;
  weatherMorningTemp: string | null;
  weatherEveningSummary: string | null;
  weatherEveningTemp: string | null;
  weatherFetchedAt: string | null;
  // Phase 2 Call Sheet Editor PR I: "Send to Crew" distribution tracking.
  lastSentAt: string | null;
  sentCount: number;
  crewCalls: CrewCallEntry[];
  /** Sanitized day/project rows already included in printed output. Never send recipients. */
  inheritedCrew?: CallSheetCrewRow[];
  /** Optional shoot-day-of indicator, e.g. { day: 2, total: 5 } */
  dayIndicator?: { day: number; total: number } | null;
  /** Production schedule blocks for the day, if a ShootDaySchedule is linked */
  scheduleBlocks?: PrintableScheduleBlock[] | null;
  createdAt: string;
  updatedAt: string;
}

export interface PrintableScheduleBlock {
  id: string;
  blockType: ScheduleBlockType;
  startTime: string;
  endTime: string;
  title: string;
  description: string | null;
  locationName: string | null;
}

export interface CrewCallEntry {
  id: string;
  crewMemberId: string | null;
  name: string;
  role: string;
  callTime: string;
  notes: string | null;
  phone?: string | null;
  email?: string | null;
}

// ── Shot Lists ──

export const SHOT_LIST_WORKFLOW_STATUSES = [
  "PLANNING",
  "FIELD_ACTIVE",
  "WRAPPED",
  "INGESTED",
  "IN_POST",
  "DELIVERED",
] as const;

export type ShotListWorkflowStatus = (typeof SHOT_LIST_WORKFLOW_STATUSES)[number];

export const SHOT_LIST_WORKFLOW_STATUS_LABELS: Record<ShotListWorkflowStatus, string> = {
  PLANNING: "Planning",
  FIELD_ACTIVE: "Shooting",
  WRAPPED: "Wrapped",
  INGESTED: "Ingested",
  IN_POST: "In Post",
  DELIVERED: "Delivered",
};

export const SHOT_INGEST_STATUSES = [
  "NOT_RECEIVED",
  "RECEIVED",
  "INGESTED",
  "TAGGED",
  "IN_POST",
  "DELIVERED",
  "MISSING_MEDIA",
] as const;

export type ShotIngestStatus = (typeof SHOT_INGEST_STATUSES)[number];

export const SHOT_INGEST_STATUS_LABELS: Record<ShotIngestStatus, string> = {
  NOT_RECEIVED: "Not Received",
  RECEIVED: "Received",
  INGESTED: "Ingested",
  TAGGED: "Logged",
  IN_POST: "In Post",
  DELIVERED: "Delivered",
  MISSING_MEDIA: "Missing Media",
};

export interface ShotListSummary {
  id: string;
  projectId: string;
  scheduleDayId: string | null;
  title: string;
  sceneNumber: string | null;
  workflowStatus: ShotListWorkflowStatus;
  workflowUpdatedAt: string | null;
  _count?: { shots: number };
  createdAt: string;
}

export interface ShotListDetail extends ShotListSummary {
  project: { id: string; title: string };
  description: string | null;
  shots: ShotEntry[];
  updatedAt: string;
}

export interface ShotEntry {
  id: string;
  shotNumber: string;
  size: string | null;
  movement: string | null;
  angle: string | null;
  lens: string | null;
  frameRate: string | null;
  equipment: string | null;
  lighting: string | null;
  description: string;
  imageUrl: string | null;
  notes: string | null;
  completed: boolean;
  ingestStatus: ShotIngestStatus;
  sourceLabel: string | null;
  fileCount: number | null;
  missingMedia: boolean;
  ingestNotes: string | null;
  ingestedAt: string | null;
  taggedAt: string | null;
  deliveredAt: string | null;
  sortOrder: number;
  estimatedDuration: number | null;
  locationId: string | null;
  blockingNotes: string | null;
  cameraPlacement: string | null;
  lightingPlotNotes: string | null;
  location?: LocationOption | null;
  castAssignments?: ShotCastAssignmentEntry[];
  equipmentRefs?: ShotEquipmentRefEntry[];
  creativeRefs?: ShotCreativeRefEntry[];
  _count?: {
    castAssignments: number;
    equipmentRefs: number;
    creativeRefs: number;
  };
}

export const SHOT_SIZES = ["ES", "WS", "FS", "MFS", "MS", "MCU", "CU", "ECU"] as const;
export const SHOT_MOVEMENTS = ["Static", "Pan", "Tilt", "Push In", "Pull Out", "Zoom", "Dolly Zoom", "Roll", "Tracking", "Trucking", "Handheld", "Crane", "Drone"] as const;
export const SHOT_ANGLES = ["Eye Level", "Low Angle", "High Angle", "Dutch", "Overhead", "POV", "Worms Eye"] as const;
export const SHOT_FRAME_RATES = ["23.976fps", "24fps", "25fps", "29.97fps", "30fps", "48fps", "60fps", "120fps", "240fps"] as const;

// ── Schedule ──

export interface ScheduleDaySummary {
  id: string;
  projectId: string;
  date: string;
  startTime: string;
  wrapTime: string | null;
  locationName: string | null;
  sortOrder: number;
  locationId: string | null;
  label: string | null;
  shootDaySchedule?: ShootDayScheduleSummary | null;
  _count?: {
    crewAssignments: number;
    equipmentAssignments: number;
  };
  /**
   * Planning cost for this shoot day computed server-side via
   * lib/schedule-day-cost.ts: sum(ScheduleCrewAssignment.rate) +
   * sum(ScheduleEquipmentAssignment.dailyRate * quantity). PLANNING ONLY,
   * not actual: excludes OT, fringe, meal penalties, kit fees, and payroll.
   * Optional because some loaders (eg legacy fetches) may not include it yet.
   */
  plannedDayCost?: number;
}

// ── Shoot Day Schedule ──

export type ScheduleBlockType =
  | "CREW_CALL" | "LOAD_IN" | "SAFETY_MEETING" | "TALENT_ARRIVAL"
  | "HMU" | "WARDROBE" | "BLOCKING_REHEARSAL" | "SHOT"
  | "SETUP_RESET" | "MEAL_BREAK" | "COMPANY_MOVE" | "CLIENT_REVIEW"
  | "WRAP_LOAD_OUT" | "CUSTOM";

export type ScheduleBlockTrack = "PRODUCTION" | "TALENT";

export type ShootDayScheduleStatus = "DRAFT" | "PUBLISHED" | "LIVE";

export const SCHEDULE_BLOCK_TYPES: {
  value: ScheduleBlockType;
  label: string;
  color: string;
  icon: string;
}[] = [
  { value: "CREW_CALL", label: "Crew Call", color: "#4488ff", icon: "clock" },
  { value: "LOAD_IN", label: "Load-In", color: "#64748b", icon: "truck" },
  { value: "SAFETY_MEETING", label: "Safety Meeting", color: "#eab308", icon: "shield" },
  { value: "TALENT_ARRIVAL", label: "Talent Arrival", color: "#a855f7", icon: "user" },
  { value: "HMU", label: "Hair & Makeup", color: "#ec4899", icon: "sparkles" },
  { value: "WARDROBE", label: "Wardrobe", color: "#8b5cf6", icon: "shirt" },
  { value: "BLOCKING_REHEARSAL", label: "Blocking / Rehearsal", color: "#f59e0b", icon: "target" },
  { value: "SHOT", label: "Shot", color: "#22c55e", icon: "camera" },
  { value: "SETUP_RESET", label: "Setup / Reset", color: "#6b7280", icon: "refresh" },
  { value: "MEAL_BREAK", label: "Meal Break", color: "#f97316", icon: "utensils" },
  { value: "COMPANY_MOVE", label: "Company Move", color: "#ef4444", icon: "map-pin" },
  { value: "CLIENT_REVIEW", label: "Client Review", color: "#06b6d4", icon: "eye" },
  { value: "WRAP_LOAD_OUT", label: "Wrap / Load-Out", color: "#64748b", icon: "flag" },
  { value: "CUSTOM", label: "Custom", color: "#e5e7eb", icon: "pencil" },
];

export interface ScheduleBlockEntry {
  id: string;
  blockType: ScheduleBlockType;
  track: ScheduleBlockTrack;
  startTime: string;
  endTime: string;
  title: string;
  description: string | null;
  sortOrder: number;
  shotId: string | null;
  locationId: string | null;
  shot?: {
    id: string;
    shotNumber: string;
    size: string | null;
    movement: string | null;
    lens: string | null;
    description: string;
  } | null;
  location?: {
    id: string;
    name: string;
    address: string | null;
  } | null;
}

export interface ShootDayScheduleDetail {
  id: string;
  projectId: string;
  scheduleDayId: string;
  title: string;
  status: ShootDayScheduleStatus;
  notes: string | null;
  callSheetId: string | null;
  talentCallSheetId: string | null;
  blocks: ScheduleBlockEntry[];
  scheduleDay: {
    id: string;
    date: string;
    startTime: string;
    wrapTime: string | null;
    locationName: string | null;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ShootDayScheduleSummary {
  id: string;
  scheduleDayId: string;
  title: string;
  status: ShootDayScheduleStatus;
  _count?: { blocks: number };
}

export interface LocationOption {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
}

export interface ShotCastAssignmentEntry {
  id: string;
  projectCastId: string;
  notes: string | null;
  projectCast: {
    id: string;
    castMember: { id: string; name: string; photoUrl: string | null };
    characterName: string | null;
  };
}

export interface ShotEquipmentRefEntry {
  id: string;
  projectEquipmentId: string;
  notes: string | null;
  projectEquipment: {
    id: string;
    itemName: string;
    category: string | null;
  };
}

export interface ShotCreativeRefEntry {
  id: string;
  referenceItemId: string | null;
  treatmentFileId: string | null;
  notes: string | null;
  referenceItem?: {
    id: string;
    title: string;
    fileUrl: string | null;
    category: string;
  } | null;
  treatmentFile?: {
    id: string;
    fileName: string;
    fileUrl: string;
  } | null;
}

export interface ScheduleDayDetail extends ScheduleDaySummary {
  project: { id: string; title: string };
  locationAddress: string | null;
  notes: string | null;
  callSheet: { id: string; status: string } | null;
  shotLists: { id: string; title: string }[];
  crewAssignments: ScheduleCrewEntry[];
  equipmentAssignments: ScheduleEquipmentEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleCrewEntry {
  id: string;
  crewMemberId: string | null;
  name: string;
  role: string;
  callTime: string | null;
  rate: number | null;
  notes: string | null;
}

export interface ScheduleEquipmentEntry {
  id: string;
  itemName: string;
  category: string | null;
  quantity: number;
  dailyRate: number | null;
  notes: string | null;
}

// ── Project Crew & Equipment ──

export type CrewBookingStatus =
  | "suggested"
  | "held"
  | "booked"
  | "cancelled"
  | "paid";

export const CREW_BOOKING_STATUSES: CrewBookingStatus[] = [
  "suggested",
  "held",
  "booked",
  "cancelled",
  "paid",
];

export interface ProjectCrewMember {
  id: string;
  crewMemberId: string | null;
  crewMember?: { id: string; name: string; email: string | null; phone: string | null } | null;
  name: string;
  role: string;
  dayRate: number | null;
  kitFee: number | null;
  notes: string | null;
  bookingStatus: CrewBookingStatus | null;
  /** Working terms in column units; null means the default rule (lib/crew-deal-terms). */
  guaranteedHours?: number | null;
  overtimeAfterHours?: number | null;
  overtimeRatePercent?: number | null;
  doubleTimeAfterHours?: number | null;
  doubleTimeRatePercent?: number | null;
  perDiemCents?: number | null;
  mileageRateCents?: number | null;
  mealPenaltyCents?: number | null;
  mealPenaltyAfterHours?: number | null;
  /** Active bookings for this crew member on this project (cancelled ones are left out). */
  bookings?: ProjectCrewBooking[];
}

export interface ProjectCrewBooking {
  id: string;
  startDate: string | null;
  endDate: string | null;
}

export interface ProjectEquipmentItem {
  id: string;
  name: string;
  itemName: string;
  category: string | null;
  dailyRateCents: number | null;
  dailyRate: number | null;
  quantity: number;
  notes: string | null;
}

// ── Task Management ──────────────────────────────────────────────

export const TASK_CATEGORIES = [
  "Pre-Production",
  "Equipment",
  "Location",
  "Legal",
  "Travel",
  "Client",
  "Post-Production",
  "Delivery",
  "Admin",
] as const;
export type TaskCategory = (typeof TASK_CATEGORIES)[number];

export const INTERNAL_TASK_CATEGORIES = [
  "Admin",
  "Finance",
  "Legal",
  "Marketing",
  "Operations",
  "Website",
  "HR",
  "Equipment",
  "Vendor",
] as const;
export type InternalTaskCategory = (typeof INTERNAL_TASK_CATEGORIES)[number];

export const TASK_PRIORITIES = ["low", "medium", "high"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_DEPARTMENTS = [
  "Production",
  "Camera",
  "Grip & Electric",
  "Sound",
  "Art",
  "Wardrobe",
  "Hair & Makeup",
  "Transport",
] as const;
export type TaskDepartment = (typeof TASK_DEPARTMENTS)[number];


export const DEFAULT_COLUMNS = ["To Do", "In Progress", "Review", "Done"];

export interface TaskBoardSummary {
  id: string;
  projectId: string | null;
  columns: string[];
  createdAt: string;
}

export interface TaskBoardDetail extends TaskBoardSummary {
  project: { id: string; title: string } | null;
  tasks: TaskItem[];
}

export interface TaskItem {
  id: string;
  boardId: string;
  title: string;
  description: string | null;
  status: string;
  position: number;
  priority: string;
  department: string | null;
  category: string | null;
  assigneeId: string | null;
  assignee: { id: string; name: string } | null;
  dueDate: string | null;
  notes: string | null;
  isCritical: boolean;
  createdAt: string;
  updatedAt: string;
  checklist: TaskChecklistEntry[];
  _count?: { checklist: number };
}

export interface TaskChecklistEntry {
  id: string;
  text: string;
  completed: boolean;
  position: number;
}

export interface TaskTemplateSummary {
  id: string;
  name: string;
  items: TaskTemplateItemEntry[];
}

export interface TaskTemplateItemEntry {
  id: string;
  title: string;
  department: string | null;
  category: string | null;
  priority: string;
  position: number;
  checklistItems: string[];
}

export interface CrossProjectTask extends TaskItem {
  board: {
    id: string;
    projectId: string | null;
    project: { id: string; title: string } | null;
  };
}

// ── Budget (AICP Format) ────────────────────────────────────

export const AICP_CATEGORIES = [
  { code: "A", name: "Pre-Production & Wrap", lineType: "BTL" },
  { code: "B", name: "Shooting Crew", lineType: "BTL" },
  { code: "C", name: "Cast / Talent", lineType: "ATL" },
  { code: "D", name: "Travel & Living", lineType: "BTL" },
  { code: "E", name: "Props / Wardrobe / Animals", lineType: "BTL" },
  { code: "F", name: "Studio & Location", lineType: "BTL" },
  { code: "G", name: "Equipment", lineType: "BTL" },
  { code: "H", name: "Post-Production", lineType: "BTL" },
  { code: "I", name: "Insurance / Fees / Other", lineType: "BTL" },
] as const;

export type AICPCategoryCode = (typeof AICP_CATEGORIES)[number]["code"];

/** The burn report's catch-all row for spend with no budget category. */
export const UNCATEGORIZED_DEPARTMENT_CODE = "other";

/**
 * Category codes a BudgetLineItem write may carry: the nine AICP codes plus
 * "P". budgetSummary rolls up ONLY the AICP codes (A-I); a line stored under
 * any other category is silently excluded from the budget total, so writes
 * must reject anything outside this set. "P" is the UI's $0 planning-stub
 * pseudo-category (BudgetTab.handleAddSuggestedComponent) and is intentionally
 * outside the AICP rollup; it is allowed here only because those stubs are
 * always $0. If a "P" line ever needs to carry money, convert it to an AICP
 * code first. Kept in sync with AICP_CATEGORIES by a guard test.
 */
export const BUDGET_LINE_CATEGORY_CODES = [
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "I",
  "P",
] as const;

export type BudgetLineCategoryCode = (typeof BUDGET_LINE_CATEGORY_CODES)[number];

export interface BillingTerms {
  schedule?: { label: string; percent: number; dueOffsetDays?: number }[];
  retentionPercent?: number;
  netDays?: number;
  notes?: string;
}

export interface ProjectBudgetSummary {
  id: string;
  projectId: string;
  notes: string | null;
  contingencyPercent: number;
  insurancePercent: number;
  productionFeePercent: number;
  /** Original signed contract amount in cents. Approved change orders are added on top via ChangeOrder.clientPriceDeltaCents. */
  contractedBaseCents: number | null;
  agencyFeePercent: number | null;
  agencyFeeCents: number | null;
  /** Optional explicit override of the EP working number; otherwise derived as (current client price − agency fee). */
  internalBudgetCents: number | null;
  billingTermsJson: BillingTerms | null;
  marginTargetPercent: number | null;
  createdAt: string;
}

/** Subset of ChangeOrder needed for client-price math. */
export interface ChangeOrderClientPriceImpact {
  id: string;
  status: "draft" | "submitted" | "approved" | "rejected" | "cancelled";
  clientPriceDeltaCents: number | null;
}

/** Phase 7: tenant burden profile shipped alongside budget so the UI can compute loaded margin without a second fetch. */
export interface BurdenProfilePayload {
  enabled: boolean;
  payrollFringePercent: number;
  workersCompPercent: number;
  healthWelfarePercent: number;
}

export interface ProjectBudgetDetail extends ProjectBudgetSummary {
  lineItems: BudgetLineItemEntry[];
  /** Change orders affecting client price. Approved deltas roll into current price; submitted ones surface as pending impact. */
  changeOrders?: ChangeOrderClientPriceImpact[];
  /** Phase 7: tenant burden profile (null when not configured). */
  burdenProfile?: BurdenProfilePayload | null;
}

export interface BudgetLineItemEntry {
  id: string;
  budgetId: string;
  category: string;
  description: string;
  rate: number;
  rateType: string;
  quantity: number;
  days: number;
  otRate: number;
  otHours: number;
  markupPercent: number;
  actual: number | null;
  notes: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  sourceProjectCrewId: string | null;
}

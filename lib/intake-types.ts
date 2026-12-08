/**
 * Intake constants: option lists, labels, and field helper text used
 * by the Brief intake form, the API validators, and (later phases) the
 * completeness scoring + review screen.
 *
 * Single source of truth so the form, the parser, and the scoring
 * engine all agree on what "Project Type" means.
 */
import type {
  BriefProjectType,
  IntakeStage,
  ScheduleFlexibility,
} from "@prisma/client";

export const PROJECT_TYPE_OPTIONS: Array<{
  value: BriefProjectType;
  label: string;
}> = [
  { value: "commercial", label: "Commercial" },
  { value: "brand_film", label: "Brand Film" },
  { value: "social_campaign", label: "Social Campaign" },
  { value: "event", label: "Event" },
  { value: "interview_doc", label: "Interview / Doc" },
  { value: "product_launch", label: "Product Launch" },
  { value: "corporate_internal", label: "Corporate Internal" },
  { value: "spec", label: "Spec" },
  { value: "other", label: "Other" },
];

export const INTAKE_STAGE_OPTIONS: Array<{
  value: IntakeStage;
  label: string;
  description: string;
}> = [
  {
    value: "lead",
    label: "Lead",
    description: "Inbound interest, no formal request yet.",
  },
  {
    value: "bid_request",
    label: "Bid Request",
    description: "Client has formally asked for a quote.",
  },
  {
    value: "hold",
    label: "Hold",
    description: "Tentative slot, dates protected, awaiting confirmation.",
  },
  {
    value: "internal",
    label: "Internal",
    description: "Workspace-led project (R&D, brand, spec).",
  },
  {
    value: "awarded",
    label: "Awarded",
    description: "Confirmed booking, ready for turning it into a project.",
  },
];

export const SCHEDULE_FLEXIBILITY_OPTIONS: Array<{
  value: ScheduleFlexibility;
  label: string;
  description: string;
}> = [
  {
    value: "fixed",
    label: "Fixed",
    description: "Dates locked. Cannot move.",
  },
  {
    value: "semi_flexible",
    label: "Semi-Flexible",
    description: "Some give in either direction, but window is tight.",
  },
  {
    value: "flexible",
    label: "Flexible",
    description: "Open dates. Pick what works for crew + locations.",
  },
];

/**
 * Field-by-field helper copy. Surfaces in the intake form and the
 * review screen so producers learn WHY each field matters.
 */
export const INTAKE_FIELD_HELP: Record<string, string> = {
  projectType:
    "Drives crew structure, gear package, and pricing assumptions. Pick the closest match.",
  title: "Internal working title. Will become the Project name on promotion.",
  clientName:
    "Brand or company on the bill. Shows up on invoices, call sheets, and the portal.",
  agency:
    "Agency of record when the job is agency-led. Leave blank for direct-to-brand.",
  market:
    "City or region where the production happens. Used for local crew, travel, and rate assumptions.",
  primaryContactName: "Who you'll be talking to most through this engagement.",
  primaryContactEmail: "Used for status updates, deliverable links, and signoffs.",
  primaryContactPhone:
    "Mobile preferred. Used for shoot-day escalations and last-minute calls.",
  intakeStage:
    "Where this sits in the sales pipeline. Drives which lists it appears on.",
  proposalDueDate:
    "When the client expects your proposal back. Used by admin views to flag overdue bids.",
  targetStartDate:
    "Used for crew holds, gear availability, and schedule risk planning.",
  targetEndDate:
    "Used for crew holds, gear availability, and schedule risk planning.",
  deliveryDeadline:
    "Hard delivery date for the final cut. Drives post pipeline planning.",
  scheduleFlexibility:
    "How much give there is in the dates. Drives vendor + crew booking strategy.",
  budgetRange:
    "Helps determine crew size, gear package, and production approach. Even a wide range is useful: leave blank if the client hasn't shared a number yet.",
  rawText:
    "Paste the client email, notes, deck text, script, or any rough project details. The Assistant Producer can extract structure from messy input.",
};

/**
 * Action buttons on the intake form. Each one creates the brief; the
 * difference is what happens immediately after creation.
 */
export type IntakeAction =
  | "create_only"
  | "create_and_parse"
  | "create_and_estimate"
  | "create_and_checklist";

export type IntakeSubmitMode = "create" | "parse" | "estimate" | "review";

export type IntakeActionId =
  | "quick_save"
  | "extract_project_details"
  | "build_estimate_draft"
  | "find_missing_info";

export interface IntakeActionConfig {
  id: IntakeActionId;
  eyebrow: string;
  title: string;
  description: string;
  outcome: string;
  buttonLabel: string;
  submitMode: IntakeSubmitMode;
  actionType: IntakeAction;
  isPrimary?: boolean;
  enabled: boolean;
  disabledReason?: string;
  icon?: string;
}

export const INTAKE_ACTIONS: IntakeActionConfig[] = [
  {
    id: "quick_save",
    eyebrow: "01 / Save",
    title: "Quick Save",
    description: "Save the intake only. No AI processing.",
    outcome: "No assistant run",
    buttonLabel: "Save intake",
    submitMode: "create",
    actionType: "create_only",
    enabled: true,
  },
  {
    id: "extract_project_details",
    eyebrow: "02 / Structure",
    title: "Extract Project Details",
    description: "Use the Assistant Producer to pull structured details from the raw brief.",
    outcome: "Creates parsed project fields",
    buttonLabel: "Extract details",
    submitMode: "parse",
    actionType: "create_and_parse",
    isPrimary: true,
    enabled: true,
  },
  {
    id: "build_estimate_draft",
    eyebrow: "03 / Estimate",
    title: "Build Estimate Draft",
    description:
      "Build a brief breakdown, choose a bid scenario, and generate a first estimate.",
    outcome: "Creates a draft estimate in the workspace",
    buttonLabel: "Build draft",
    submitMode: "estimate",
    actionType: "create_and_estimate",
    enabled: true,
  },
  {
    id: "find_missing_info",
    eyebrow: "04 / Review",
    title: "Find Missing Info",
    description: "Review gaps, production risks, and next steps before quoting.",
    outcome: "Produces gap and risk read",
    buttonLabel: "Review gaps",
    submitMode: "review",
    actionType: "create_and_checklist",
    enabled: true,
  },
];

export const FUTURE_INTAKE_ACTIONS: Array<{
  id: string;
  title: string;
  description: string;
  icon?: string;
}> = [
  {
    id: "compare_similar_projects",
    title: "Compare to Similar Projects",
    description: "Use prior work to benchmark scope, risks, and budget posture.",
  },
  {
    id: "generate_client_questions",
    title: "Generate Client Questions",
    description: "Turn missing brief details into a clean follow-up list.",
  },
  {
    id: "run_risk_scan",
    title: "Run Risk Scan",
    description: "Check permits, rights, insurance, travel, crew, and schedule exposure.",
  },
  {
    id: "build_production_plan",
    title: "Build Production Plan",
    description: "Convert the brief into a first-pass production plan.",
  },
  {
    id: "promote_to_active_project",
    title: "Create Project",
    description: "Move an awarded brief into the project command center.",
  },
  {
    id: "assign_producer",
    title: "Assign Producer",
    description: "Set the responsible producer before work moves forward.",
  },
  {
    id: "generate_production_timeline",
    title: "Generate Production Timeline",
    description: "Draft major milestones from bid through wrap.",
  },
];

export type MissingInfoCategoryId =
  | "client_brand"
  | "agency"
  | "primary_contact"
  | "shoot_date"
  | "timeline_deadline"
  | "budget"
  | "deliverables"
  | "aspect_ratios_versions"
  | "usage_rights"
  | "locations"
  | "travel"
  | "crew_needs"
  | "gear_needs"
  | "talent"
  | "permits"
  | "insurance_coi"
  | "drone_faa"
  | "music_licensing"
  | "post_scope"
  | "approval_contact"
  | "risk_flags";

export const MISSING_INFO_REVIEW_CATEGORIES: Array<{
  id: MissingInfoCategoryId;
  label: string;
  description: string;
}> = [
  { id: "client_brand", label: "Client / brand", description: "Who is the work for?" },
  { id: "agency", label: "Agency", description: "Agency of record or direct-to-brand." },
  { id: "primary_contact", label: "Primary contact", description: "The day-to-day decision maker." },
  { id: "shoot_date", label: "Shoot date", description: "Locked or target production dates." },
  { id: "timeline_deadline", label: "Timeline / deadline", description: "Proposal, shoot, and delivery pressure." },
  { id: "budget", label: "Budget", description: "Budget range, ceiling, or phrasing." },
  { id: "deliverables", label: "Deliverables", description: "Outputs, runtimes, and counts." },
  { id: "aspect_ratios_versions", label: "Aspect ratios / versions", description: "Platform cuts, formats, and versions." },
  { id: "usage_rights", label: "Usage rights", description: "Media, term, territory, exclusivity, and releases." },
  { id: "locations", label: "Locations", description: "Shoot locations, permits, and access." },
  { id: "travel", label: "Travel", description: "Company moves, lodging, flights, and mileage." },
  { id: "crew_needs", label: "Crew needs", description: "Required departments or named crew." },
  { id: "gear_needs", label: "Gear needs", description: "Camera, lighting, grip, audio, and specialty gear." },
  { id: "talent", label: "Talent", description: "Cast, creators, VO, extras, or union status." },
  { id: "permits", label: "Permits", description: "City, location, street, fire, or special-use permits." },
  { id: "insurance_coi", label: "Insurance / COI", description: "COI, endorsements, risk triggers, and coverage." },
  { id: "drone_faa", label: "Drone / FAA", description: "Drone use, airspace, and flight permissions." },
  { id: "music_licensing", label: "Music / licensing", description: "Music, stock, stills, and licensed material." },
  { id: "post_scope", label: "Post-production scope", description: "Edit, color, audio, graphics, review rounds, and delivery." },
  { id: "approval_contact", label: "Approval contact", description: "Who signs off on scope, creative, budget, and delivery." },
  { id: "risk_flags", label: "Risk flags", description: "Anything that can block quote, shoot, delivery, or payment." },
];

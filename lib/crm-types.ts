import type { ActivityType, ContactStage, TaxClassification } from "@prisma/client";

export interface CRMContact {
  id: string;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  stage: string;
  lastContact: string | null;
  nextAction: string | null;
  notes: string | null;
  sourceFiles: string | null;
  instagram: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CRMOpportunity {
  id: string;
  title: string;
  company: string | null;
  stage: string;
  estimatedValueLow: number | null;
  estimatedValueHigh: number | null;
  lastTouch: string | null;
  nextAction: string | null;
  owner: string | null;
  priority: string | null;
  notes: string | null;
  contactId: string | null;
  contact?: CRMContact | null;
  activities?: CRMActivity[];
  estimates?: CRMOpportunityEstimate[];
  briefs?: CRMOpportunityBrief[];
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CRMOpportunityEstimate {
  id: string;
  title: string;
  status: string;
  total: number | null;
  clientRespondedAt: string | null;
  responseAcknowledged: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CRMOpportunityBrief {
  id: string;
  title: string;
  status: string;
  intakeStage: string | null;
  projectType: string | null;
  projectTypeHint: string | null;
  summary: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CRMActivity {
  id: string;
  type: string;
  action?: string | null;
  description: string;
  metadata: Record<string, unknown> | null;
  contactId: string | null;
  opportunityId: string | null;
  crewMemberId: string | null;
  createdAt: string;
}

export const ACTIVITY_TYPES = [
  "note",
  "email_sent",
  "email_received",
  "call",
  "meeting",
  "stage_change",
  "created",
  "updated",
] as const;

export const ACTIVITY_TYPE_LABELS: Record<ActivityType, string> = {
  note: "Note",
  email_sent: "Email Sent",
  email_received: "Email Received",
  call: "Call",
  meeting: "Meeting",
  stage_change: "Stage Change",
  created: "Created",
  updated: "Updated",
};

export interface CRMCrewMember {
  id: string;
  personId?: string | null;
  isShared?: boolean;
  name: string;
  email: string | null;
  phone: string | null;
  role: string;
  dayRate: number | null;
  kitFee: number | null;
  notes: string | null;
  city: string | null;
  state: string | null;
  website: string | null;
  instagram: string | null;
  imdb: string | null;
  w9OnFile: boolean;
  taxClassification?: TaxClassification | null;
  ndaOnFile: boolean;
  rating: number | null;
  lastBooked: string | null;
  deletedAt: string | null;
  tags: string | null;
  createdAt: string;
  updatedAt: string;
  // Public crew database fields (nullable: populated by prisma/import-texas-crew-database.ts)
  metroArea: string | null;
  canonicalDepartment: string | null;
  headlinePosition: string | null;
  priorityTier: string | null;
  validationTier: string | null;
  dayRateLow: number | null;
  dayRateHigh: number | null;
  sourceLayers: string | null;
  lastVerifiedAt: string | null;
}

// Canonical crew-database filter values: used by /admin/crew filters and
// any scope-wizard suggestion UI. Kept in sync with the canonical bucket set
// in build_texas_master_2026-04-19.py.
export const CREW_METROS = [
  "DFW",
  "Austin",
  "Houston",
  "San Antonio",
  "El Paso",
  "Rio Grande Valley",
  "Corpus Christi",
  "Laredo",
  "Central Texas",
  "East Texas",
  "Lubbock / Amarillo",
  "Midland-Odessa",
  "Waco",
  "Texas-Other",
] as const;

export const CREW_CANONICAL_DEPARTMENTS = [
  "Directing",
  "Camera",
  "Grip & Electric",
  "Art Department",
  "Wardrobe / HMU",
  "Sound",
  "Production Office",
  "Writing / Creative",
  "Post / VFX",
  "Locations / Casting",
  "Executive / Development",
  "Corporate / Live / Event",
  "Stunts",
  "Transport",
  "Craft Services / Catering",
  "Photography",
  "Vendor / Support",
] as const;

export const CREW_PRIORITY_TIERS = ["A", "B", "C", "D"] as const;

export const CREW_ROLES = [
  // Production / Pre-Production
  "Executive Producer",
  "Line Producer",
  "Producer",
  "Production Manager",
  "Production Coordinator",
  "Production Supervisor",
  "Creative Director",
  // Directors / ADs
  "Director",
  "Second Unit Director",
  "1st AD",
  "2nd AD",
  // Camera
  "Director of Photography",
  "Camera Operator",
  "AC / 1st AC",
  "AC / 2nd AC",
  "DIT",
  "Steadicam Op",
  "Drone Operator",
  "Camera PA",
  // Electric / Lighting
  "Gaffer",
  "Best Boy Electric",
  "Electrician",
  "LED Technician",
  "Generator Operator",
  // Grip
  "Key Grip",
  "Best Boy Grip",
  "Dolly Grip",
  "Grip",
  "Rigging Grip",
  // Sound
  "Production Sound Mixer",
  "Sound Mixer",
  "Boom Operator",
  "Sound Utility",
  "Playback Operator",
  // Art Department
  "Production Designer",
  "Art Director",
  "Set Decorator",
  "Set Dresser",
  "Props Master",
  "Scenic Artist",
  // Wardrobe
  "Costume Designer",
  "Wardrobe Stylist",
  "Wardrobe Assistant",
  // Hair & Makeup
  "Key Makeup Artist",
  "Key Hair Stylist",
  "MUA / Hair",
  "SFX Makeup Artist",
  // Set Operations
  "Script Supervisor",
  "Craft Services",
  "Set Medic",
  "Teleprompter Op",
  // Locations
  "Location Manager",
  "Location Scout",
  // Transportation
  "Transportation Coordinator",
  "Driver",
  // Production Assistants
  "Production Assistant",
  "Key PA",
  // Post: Editorial
  "Editor",
  "Assistant Editor",
  "Conform / Online Editor",
  // Post: Color
  "Colorist",
  // Post: Sound
  "Sound Designer",
  "Re-Recording Mixer",
  "Composer",
  "Music Supervisor",
  // Post: VFX & Motion
  "VFX Supervisor",
  "VFX Artist / Compositor",
  "Motion Graphics Designer",
  "3D / CG Artist",
  // Specialty / Technical
  "Jib / Technocrane Op",
  "Stunt Coordinator",
  "Pyrotechnician",
  "Armorer",
  "BTS Photographer",
  "BTS Videographer",
  "Unit Stills Photographer",
  // Other
  "Stylist",
  "Other",
] as const;

export const CREW_ROLE_LABELS: Record<string, string> = Object.fromEntries(
  CREW_ROLES.map((r) => [r, r])
);

export const CONTACT_STAGES = [
  "lead",
  "qualifying",
  "active_contact",
  "active_conversation",
  "client_account",
  "client_past",
  "inactive_contact",
] as const;

export const OPPORTUNITY_STAGES = [
  "lead",
  "qualification",
  "proposal",
  "negotiation",
  "waiting_client_feedback",
  "nurture_reactivation",
  "won",
  "lost",
  "deferred",
] as const;

export const CONTACT_STAGE_LABELS: Record<ContactStage, string> = {
  lead: "Lead",
  qualifying: "Checking fit",
  active_contact: "Contact",
  active_conversation: "In talks",
  client_account: "Client",
  client_past: "Past client",
  inactive_contact: "Inactive",
};

export const OPPORTUNITY_STAGE_LABELS: Record<string, string> = {
  lead: "Lead",
  qualification: "Talking",
  proposal: "Bidding",
  negotiation: "Negotiating",
  waiting_client_feedback: "Waiting on client",
  nurture_reactivation: "Keep in touch",
  won: "Awarded",
  lost: "Lost",
  deferred: "On hold",
};

/**
 * Display text for an opportunity's `priority` field. Every surface that
 * shows a priority to a producer reads it from here, so the KanbanCard pill,
 * the OpportunityQuickPanel dropdown, and the OpportunityForm select never
 * disagree on how "medium-high" reads on screen.
 */
export const OPPORTUNITY_PRIORITY_LABELS: Record<string, string> = {
  high: "High",
  "medium-high": "Medium-High",
  medium: "Medium",
  low: "Low",
};

/**
 * Label for a stage that reached a component as a bare string. Contact stages
 * are the Prisma ContactStage enum; opportunity stages are the pipeline's own
 * lowercase vocabulary, so the two maps stay separate. A caller that does not
 * know which kind it holds reads contact first, which is the precedence the
 * merged map in StageTag already had (only "lead" appears in both).
 */
export function stageLabel(
  stage: string,
  type?: "contact" | "opportunity",
): string {
  const contact = CONTACT_STAGE_LABELS[stage as ContactStage];
  if (type === "contact") return contact || stage;
  const opportunity = OPPORTUNITY_STAGE_LABELS[stage];
  if (type === "opportunity") return opportunity || stage;
  return contact || opportunity || stage;
}

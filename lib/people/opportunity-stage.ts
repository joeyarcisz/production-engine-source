/**
 * Opportunity stage seam (People clone).
 *
 * The donor pipeline models nine lowercase stages (lib/crm-types
 * OPPORTUNITY_STAGES; the admin UI's InlineStageDropdown PATCHes these
 * values). PE's Opportunity.stage column is the five-value Prisma
 * OpportunityStage enum (LEAD / QUALIFYING / PROPOSAL / WON / LOST), so the
 * opportunity write routes fold each donor stage onto the nearest PE stage
 * exactly once at the write boundary. PE enum values pass through unchanged
 * so a client that echoes back a stored stage never 400s.
 */
import type { OpportunityStage } from "@prisma/client";

/** Donor's nine pipeline stage values (kept in sync with lib/crm-types). */
export const DONOR_OPPORTUNITY_STAGE_VALUES = [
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

/** PE's Prisma OpportunityStage enum values. */
export const PE_OPPORTUNITY_STAGE_VALUES = [
  "LEAD",
  "QUALIFYING",
  "PROPOSAL",
  "NEGOTIATION",
  "WAITING_CLIENT_FEEDBACK",
  "NURTURE_REACTIVATION",
  "WON",
  "LOST",
  "DEFERRED",
] as const;

/**
 * Display names for the PE stage enum, in the same words as the donor's
 * OPPORTUNITY_STAGE_LABELS (lib/crm-types), so a stage reads the same
 * whether a component holds the donor's lowercase value or PE's enum.
 * Client-safe: this module's only Prisma import is type-only.
 */
export const STAGE_LABELS: Record<OpportunityStage, string> = {
  LEAD: "Lead",
  QUALIFYING: "Talking",
  PROPOSAL: "Bidding",
  NEGOTIATION: "Negotiating",
  WAITING_CLIENT_FEEDBACK: "Waiting on client",
  NURTURE_REACTIVATION: "Keep in touch",
  WON: "Awarded",
  LOST: "Lost",
  DEFERRED: "On hold",
};

const STAGE_MAP: Record<string, OpportunityStage> = {
  // Donor stages fold onto the nearest PE stage: early-relationship stages
  // land on LEAD, deal-shaping stages on PROPOSAL, terminal stages keep their
  // terminal meaning (deferred is treated as closed until PE grows a column).
  lead: "LEAD",
  qualification: "QUALIFYING",
  proposal: "PROPOSAL",
  negotiation: "NEGOTIATION",
  waiting_client_feedback: "WAITING_CLIENT_FEEDBACK",
  nurture_reactivation: "NURTURE_REACTIVATION",
  won: "WON",
  lost: "LOST",
  deferred: "DEFERRED",
  // PE enum values are identity-mapped.
  LEAD: "LEAD",
  QUALIFYING: "QUALIFYING",
  PROPOSAL: "PROPOSAL",
  NEGOTIATION: "NEGOTIATION",
  WAITING_CLIENT_FEEDBACK: "WAITING_CLIENT_FEEDBACK",
  NURTURE_REACTIVATION: "NURTURE_REACTIVATION",
  WON: "WON",
  LOST: "LOST",
  DEFERRED: "DEFERRED",
};

export function fromPeOpportunityStage(stage: OpportunityStage): string {
  return stage === "QUALIFYING" ? "qualification" : stage.toLowerCase();
}

/** Maps a donor or PE stage string onto the PE enum. Unknown input falls back
 * to LEAD (the write schema rejects unknown values before this runs). */
export function toPeOpportunityStage(stage: string): OpportunityStage {
  return STAGE_MAP[stage] ?? "LEAD";
}

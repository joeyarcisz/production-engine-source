import type { OpportunityStage } from "@prisma/client";

/**
 * Which side of the pipeline board each opportunity stage lives on.
 *
 * Keyed `Record<OpportunityStage, ...>` on purpose: adding a value to the
 * Prisma enum fails the typecheck here until it is placed, rather than silently
 * falling into neither group and disappearing from the pipeline.
 *
 * "active" is work a producer is moving. "closed" is history, which is the half
 * that grows without bound, so the page reads it as a bounded window with true
 * counts alongside rather than loading all of it.
 */
export const OPPORTUNITY_STAGE_GROUP: Record<
  OpportunityStage,
  "active" | "closed"
> = {
  LEAD: "active",
  QUALIFYING: "active",
  PROPOSAL: "active",
  NEGOTIATION: "active",
  WAITING_CLIENT_FEEDBACK: "active",
  NURTURE_REACTIVATION: "active",
  WON: "closed",
  LOST: "closed",
  DEFERRED: "closed",
};

const STAGES = Object.keys(OPPORTUNITY_STAGE_GROUP) as OpportunityStage[];

export const ACTIVE_OPPORTUNITY_STAGES: OpportunityStage[] = STAGES.filter(
  (stage) => OPPORTUNITY_STAGE_GROUP[stage] === "active",
);

export const CLOSED_OPPORTUNITY_STAGES: OpportunityStage[] = STAGES.filter(
  (stage) => OPPORTUNITY_STAGE_GROUP[stage] === "closed",
);

/** Per-stage truth for the closed rows, computed over the whole table. */
export interface ClosedStageTotal {
  stage: string;
  count: number;
  estimatedValueLow: number;
  estimatedValueHigh: number;
}

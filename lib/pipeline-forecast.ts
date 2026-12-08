import { prisma } from "@/lib/prisma";
import { EXAMPLE_ID_PREFIX } from "@/lib/example-project";
import type { OpportunityStage } from "@prisma/client";

const STAGE_WEIGHT: Record<OpportunityStage, number> = {
  LEAD: 0.05,
  QUALIFYING: 0.15,
  PROPOSAL: 0.35,
  NEGOTIATION: 0.6,
  WAITING_CLIENT_FEEDBACK: 0.5,
  NURTURE_REACTIVATION: 0.1,
  WON: 1,
  LOST: 0,
  DEFERRED: 0,
};
const ACTIVE_STAGES: OpportunityStage[] = [
  "LEAD",
  "QUALIFYING",
  "PROPOSAL",
  "NEGOTIATION",
  "WAITING_CLIENT_FEEDBACK",
  "NURTURE_REACTIVATION",
];
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface PipelineRow {
  id: string;
  title: string;
  company: string | null;
  stage: OpportunityStage;
  stageWeight: number;
  estimatedValueLow: number | null;
  estimatedValueHigh: number | null;
  estimatedMidpoint: number;
  weightedValue: number;
  lastTouch: string | null;
  daysSinceTouch: number | null;
  owner: string | null;
}
export interface PipelineByStage {
  stage: OpportunityStage;
  count: number;
  totalEstimated: number;
  weightedValue: number;
}
export interface PipelineReport {
  computedAt: string;
  totalOpenCount: number;
  totalEstimatedValue: number;
  totalWeightedValue: number;
  byStage: PipelineByStage[];
  rows: PipelineRow[];
  staleOpps: PipelineRow[];
}

export async function computePipelineForecast(): Promise<PipelineReport> {
  const opportunities = await prisma.opportunity.findMany({
    // Example deals are fictional; a forecast is money, so they stay out.
    where: { stage: { in: ACTIVE_STAGES }, deletedAt: null, id: { not: { startsWith: EXAMPLE_ID_PREFIX } } },
    select: {
      id: true,
      title: true,
      stage: true,
      valueLowCents: true,
      valueHighCents: true,
      lastTouch: true,
      client: { select: { name: true } },
      contact: { select: { company: true } },
    },
    orderBy: [{ stage: "asc" }, { lastTouch: "desc" }],
  });
  const now = Date.now();
  const rows: PipelineRow[] = opportunities.map((opportunity) => {
    const low = opportunity.valueLowCents;
    const high = opportunity.valueHighCents;
    const midpoint = ((low ?? 0) + (high ?? low ?? 0)) / 2;
    const stageWeight = STAGE_WEIGHT[opportunity.stage] ?? 0;
    return {
      id: opportunity.id,
      title: opportunity.title,
      company: opportunity.contact?.company ?? opportunity.client?.name ?? null,
      stage: opportunity.stage,
      stageWeight,
      estimatedValueLow: low,
      estimatedValueHigh: high,
      estimatedMidpoint: Math.round(midpoint),
      weightedValue: Math.round(midpoint * stageWeight),
      lastTouch: opportunity.lastTouch?.toISOString().slice(0, 10) ?? null,
      daysSinceTouch: opportunity.lastTouch
        ? Math.floor((now - opportunity.lastTouch.getTime()) / MS_PER_DAY)
        : null,
      owner: null,
    };
  });
  const buckets = Object.fromEntries(
    ACTIVE_STAGES.map((stage) => [
      stage,
      { stage, count: 0, totalEstimated: 0, weightedValue: 0 },
    ]),
  ) as Record<OpportunityStage, PipelineByStage>;
  for (const row of rows) {
    buckets[row.stage].count += 1;
    buckets[row.stage].totalEstimated += row.estimatedMidpoint;
    buckets[row.stage].weightedValue += row.weightedValue;
  }
  const staleOpps = rows
    .filter((row) => row.daysSinceTouch != null && row.daysSinceTouch > 30)
    .sort((a, b) => (b.daysSinceTouch ?? 0) - (a.daysSinceTouch ?? 0));
  rows.sort((a, b) => b.weightedValue - a.weightedValue);
  return {
    computedAt: new Date().toISOString(),
    totalOpenCount: rows.length,
    totalEstimatedValue: rows.reduce(
      (sum, row) => sum + row.estimatedMidpoint,
      0,
    ),
    totalWeightedValue: rows.reduce((sum, row) => sum + row.weightedValue, 0),
    byStage: ACTIVE_STAGES.map((stage) => buckets[stage]).filter(
      (bucket) => bucket.count > 0,
    ),
    rows,
    staleOpps,
  };
}

// Re-exported from the client-safe module: this file imports the Prisma
// runtime, so a "use client" component cannot read the labels through it.
export { STAGE_LABELS } from "@/lib/people/opportunity-stage";

export { STAGE_WEIGHT };

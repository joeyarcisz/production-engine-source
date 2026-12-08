import type { ScopeIntelligenceV2 } from "./scope-intelligence-v2";

export const DELIVERABLE_PLATFORMS = [
  "broadcast",
  "ctv",
  "youtube",
  "meta",
  "tiktok",
  // paid_social and owned_social are standard brand and agency vocabulary for
  // a cutdown's buy. Without them the model reached for "paid_social", Zod
  // rejected the whole scope packet, and a finished run was lost. Keep
  // PLATFORM_TO_LANE in lib/project-engine/promote-handoff.ts in sync.
  "paid_social",
  "owned_social",
  "paid_display",
  "paid_search",
  "out_of_home",
  "in_store",
  "internal",
  "other",
] as const;

export type DeliverablePlatform = (typeof DELIVERABLE_PLATFORMS)[number];

export const RISK_SEVERITIES = ["low", "medium", "high"] as const;
export type RiskSeverity = (typeof RISK_SEVERITIES)[number];

export const SCENARIO_LABELS = ["A", "B", "C"] as const;
export type ScenarioLabel = (typeof SCENARIO_LABELS)[number];

export interface DeliverableMatrixRow {
  platform: DeliverablePlatform;
  aspect: string;
  runtime: string;
  language: string;
  versions: number;
  legalCopy: string | null;
}

export interface ScopePacketAssumption {
  text: string;
}

export interface ScopePacketExclusion {
  text: string;
}

export interface ScopePacketRisk {
  text: string;
  severity: RiskSeverity;
  mitigation?: string;
}

export interface BidScenarioStub {
  label: ScenarioLabel;
  title: string;
  description?: string;
  estimateStub: {
    shootDays: number;
    projectType: string;
  };
}

export interface ScopePacketToolInput {
  title: string;
  summary: string;
  market: string;
  projectType: string;
  shootDays: number;
  confidence: "high" | "medium" | "low";
  assumptions: ScopePacketAssumption[];
  exclusions: ScopePacketExclusion[];
  risks: ScopePacketRisk[];
  deliverableMatrix: { rows: DeliverableMatrixRow[] };
  bidScenarios: BidScenarioStub[];
  /**
   * Optional generated V2 intelligence packet. It is not persisted as approved
   * truth and must be validated at route boundaries before any downstream use.
   */
  scopeIntelligence?: ScopeIntelligenceV2;
}

export function isScopePacketToolInput(v: unknown): v is ScopePacketToolInput {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  if (typeof o.title !== "string") return false;
  if (typeof o.summary !== "string") return false;
  if (typeof o.market !== "string") return false;
  if (typeof o.projectType !== "string") return false;
  if (typeof o.shootDays !== "number" || !Number.isFinite(o.shootDays))
    return false;
  if (
    o.confidence !== "high" &&
    o.confidence !== "medium" &&
    o.confidence !== "low"
  )
    return false;
  if (!Array.isArray(o.assumptions)) return false;
  if (!Array.isArray(o.exclusions)) return false;
  if (!Array.isArray(o.risks)) return false;
  if (!o.deliverableMatrix || typeof o.deliverableMatrix !== "object")
    return false;
  const dm = o.deliverableMatrix as Record<string, unknown>;
  if (!Array.isArray(dm.rows)) return false;
  if (!Array.isArray(o.bidScenarios)) return false;
  return true;
}

import { z } from "zod";
import {
  BUDGET_REALISM_LEVELS,
  BUDGET_TIERS,
  buildEstimatorScopeHandoff,
  COMPLEXITY_TIERS,
  MISSING_ASSUMPTION_CATEGORIES,
  normalizeScopeIntelligenceV2,
  PRODUCTION_APPROACHES,
  PRODUCTION_SCALES,
  RISK_TIERS,
  SHOOT_DAY_COUNT_BASIS,
  SCOPE_COMPLEXITY_LEVELS,
  SCOPE_CONFIDENCE_LEVELS,
  SCOPE_EVIDENCE_SOURCE_TYPES,
  SCOPE_LINE_ITEM_FAMILIES,
  SCOPE_PACKET_V2_VERSION,
  SCOPE_REVIEW_STATES,
  SCOPE_SCALE_BANDS,
  SCOPE_TIER_SEPARATION_VERSION,
  type BudgetTier,
  type ComplexityTier,
  type EstimatorScopeHandoff,
  type RiskTier,
  type ScopeIntelligenceV2,
  type ScopeReviewState,
} from "@/lib/scope-intelligence-v2";
import type { ScopePacketToolInput } from "@/lib/scope-engine-types";

const GENERATED_REVIEW_STATES = new Set<ScopeReviewState>([
  "generated",
  "needs_review",
]);

const moneyRangeSchema = z.object({
  min: z.number().nullable(),
  max: z.number().nullable(),
  currency: z.string().optional(),
});

const confidenceSchema = z.enum(SCOPE_CONFIDENCE_LEVELS);
const scaleBandSchema = z.enum(SCOPE_SCALE_BANDS);
const complexityLevelSchema = z.enum(SCOPE_COMPLEXITY_LEVELS);
const lineItemFamilySchema = z.enum(SCOPE_LINE_ITEM_FAMILIES);
const productionScaleSchema = z.enum(PRODUCTION_SCALES);
const budgetTierSchema = z.enum(BUDGET_TIERS);
const complexityTierSchema = z.enum(COMPLEXITY_TIERS);
const riskTierSchema = z.enum(RISK_TIERS);
const shootDayCountBasisSchema = z.enum(SHOOT_DAY_COUNT_BASIS);

function tierValueSchema<T extends z.ZodTypeAny>(valueSchema: T) {
  return z.object({
    value: valueSchema,
    reasoning: z.string(),
    confidence: confidenceSchema,
    drivers: z.array(z.string()).optional(),
  });
}

const complexityVectorSchema = z.object({
  level: complexityLevelSchema,
  reasoning: z.string(),
  confidence: confidenceSchema,
});

const complexityVectorsSchema = z.object({
  crewComplexity: complexityVectorSchema,
  equipmentComplexity: complexityVectorSchema,
  locationComplexity: complexityVectorSchema,
  talentComplexity: complexityVectorSchema,
  postComplexity: complexityVectorSchema,
  deliverableComplexity: complexityVectorSchema,
  safetyComplexity: complexityVectorSchema,
  logisticsComplexity: complexityVectorSchema,
  clientAgencyComplexity: complexityVectorSchema,
  schedulePressure: complexityVectorSchema,
  artDepartmentSetBuildComplexity: complexityVectorSchema,
  dataMediaComplexity: complexityVectorSchema,
});

const scenarioOptionSchema = z.object({
  title: z.string(),
  summary: z.string(),
  budgetRange: moneyRangeSchema.nullable().optional(),
  tradeoffs: z.array(z.string()).optional(),
  requiredLineItemFamilies: z.array(lineItemFamilySchema).optional(),
});

const scenarioScaleOptionSchema = z.object({
  label: z.string(),
  scaleBand: scaleBandSchema.optional(),
  budgetTier: budgetTierSchema,
  productionScale: productionScaleSchema,
  principalShootDays: z.number().optional(),
  budgetRange: moneyRangeSchema.nullable().optional(),
  included: z.array(z.string()).optional(),
  excluded: z.array(z.string()).optional(),
  assumptions: z.array(z.string()).optional(),
});

const tierSeparationSchema = z.object({
  version: z.literal(SCOPE_TIER_SEPARATION_VERSION),
  productionScale: tierValueSchema(productionScaleSchema),
  budgetTier: tierValueSchema(budgetTierSchema),
  complexityTier: tierValueSchema(complexityTierSchema),
  riskTier: tierValueSchema(riskTierSchema),
  shootDayStructure: z.object({
    principalShootDays: z.number(),
    prepDays: z.number().optional(),
    techScoutDays: z.number().optional(),
    buildDays: z.number().optional(),
    strikeDays: z.number().optional(),
    holdOrWeatherDays: z.number().optional(),
    postDays: z.number().optional(),
    clientRequestedShootDays: z.number().optional(),
    recommendedPrincipalShootDays: z.number().optional(),
    dayCountBasis: shootDayCountBasisSchema,
    notes: z.array(z.string()),
    compressionRisks: z.array(z.string()),
  }),
  scenarioScale: z.object({
    baseScenario: scenarioScaleOptionSchema.optional(),
    reducedScopeScenario: scenarioScaleOptionSchema.optional(),
    enhancedScenario: scenarioScaleOptionSchema.optional(),
    premiumScenario: scenarioScaleOptionSchema.optional(),
  }),
});

const evidenceReferenceSchema = z.object({
  sourceType: z.enum(SCOPE_EVIDENCE_SOURCE_TYPES),
  label: z.string(),
  sourceId: z.string().optional(),
  snippet: z.string().optional(),
  confidence: confidenceSchema.optional(),
  trust: z.string().optional(),
});

export const scopeIntelligenceV2ProductionInputSchema = z.object({
  version: z.literal(SCOPE_PACKET_V2_VERSION),
  scale: z.object({
    scaleBand: scaleBandSchema,
    alternativeBands: z.array(scaleBandSchema).optional(),
    roughBudgetRange: moneyRangeSchema.optional(),
    productionTraits: z.array(z.string()),
    crewExpectation: z.string(),
    postExpectation: z.string(),
    clientAgencyExpectation: z.string(),
    roleCompressionAppropriate: z.boolean(),
    roleCompressionGuidance: z.string(),
    roleCompressionRisk: z.string(),
    reasoning: z.string(),
    confidence: confidenceSchema,
  }),
  tierSeparation: tierSeparationSchema.optional(),
  budgetRangeRealism: z.object({
    expectedBudgetRange: moneyRangeSchema,
    clientStatedBudget: moneyRangeSchema.nullable().optional(),
    budgetMismatchFlag: z.boolean(),
    budgetRealism: z.enum(BUDGET_REALISM_LEVELS),
    reasoning: z.string(),
    budgetFloor: moneyRangeSchema.nullable().optional(),
    recommendedRange: moneyRangeSchema.nullable().optional(),
    reducedScopeRange: moneyRangeSchema.nullable().optional(),
  }),
  shootDayReasoning: z.object({
    estimatedShootDays: z.number(),
    prepDays: z.number().optional(),
    techScoutDays: z.number().optional(),
    buildDays: z.number().optional(),
    strikeDays: z.number().optional(),
    postDays: z.number().optional(),
    whyDaysAreRequired: z.array(z.string()),
    compressionRisks: z.array(z.string()),
    confidence: confidenceSchema,
  }),
  complexityVectors: complexityVectorsSchema,
  missingAssumptions: z.array(
    z.object({
      category: z.enum(MISSING_ASSUMPTION_CATEGORIES),
      text: z.string(),
      impact: z.string().optional(),
      severity: complexityLevelSchema.optional(),
      blocksEstimate: z.boolean().optional(),
      confidence: confidenceSchema.optional(),
    }),
  ),
  productionApproach: z.enum(PRODUCTION_APPROACHES),
  scenarioStrategy: z.object({
    rightWayOption: scenarioOptionSchema.optional(),
    reducedScopeOption: scenarioOptionSchema.optional(),
    premiumOption: scenarioOptionSchema.optional(),
    addOns: z.array(z.string()),
    exclusions: z.array(z.string()),
    budgetFloor: moneyRangeSchema.nullable().optional(),
    nonNegotiables: z.array(z.string()),
    optionalUpgrades: z.array(z.string()),
    requiredLineItemFamilies: z.array(lineItemFamilySchema),
    prohibitedCuts: z.array(z.string()),
    safetyNonNegotiables: z.array(z.string()),
    roleCompressionGuidance: z.array(z.string()),
    usagePaymentCaveats: z.array(z.string()),
  }),
  confidence: z.object({
    scaleConfidence: confidenceSchema,
    shootDayConfidence: confidenceSchema,
    budgetConfidence: confidenceSchema,
    deliverablesConfidence: confidenceSchema,
    safetyConfidence: confidenceSchema,
    rateConfidence: confidenceSchema,
    postConfidence: confidenceSchema,
    locationConfidence: confidenceSchema,
    talentConfidence: confidenceSchema,
    overallScopeConfidence: confidenceSchema,
  }),
  reviewState: z.enum(SCOPE_REVIEW_STATES),
  evidence: z.object({
    briefSpans: z.array(evidenceReferenceSchema),
    liveProjectRecords: z.array(evidenceReferenceSchema),
    curatedKbTraces: z.array(evidenceReferenceSchema),
    rateEvidenceRefs: z.array(evidenceReferenceSchema),
    documentFileTraces: z.array(evidenceReferenceSchema),
    fieldIntelligenceRefs: z.array(evidenceReferenceSchema),
    producerNotes: z.array(evidenceReferenceSchema),
    priorEstimatesActuals: z.array(evidenceReferenceSchema),
  }),
});

// PE seam (C8): the donor calibration names GLM as the producing company;
// multi-tenant prompts name THIS workspace (TenantConfig.companyName).
export const buildScopeIntelligenceV2ProductionCalibration = (
  tenantCompany: string,
) => `
## Scope Packet V2 intelligence layer

When calling generate_scope_packet, include optional scopeIntelligence when the brief has enough signal. Keep it compact. Do not write essays. Do not treat generated V2 as approved truth.

Truth boundary:
- scopeIntelligence.reviewState must be "generated" or "needs_review".
- Validation means structurally usable, not producer-approved.
- Keep classic scope fields complete even if V2 is present.

Tier separation:
- Use scale.scaleBand for ${tenantCompany} package/commercial posture, but separate productionScale, budgetTier, complexityTier, riskTier, principal shoot days, prep/scout/build/hold/post days, and scenarioScale inside tierSeparation.
- Do not convert every complex creative/logistics brief into a higher budget tier. Distinguish budget tier from complexity and risk.

${tenantCompany} calibration:
- Micro owner/operator work should stay restrained. Role compression can be correct when the job is tiny, safe, direct-client, low-post, and low-stakeholder.
- Lean branded work generally means one controlled day with sound, lighting, monitoring, and logistics protected; classify by the actual brief and tenant rate card rather than a hard-coded customer example.
- Standard commercial work generally means one to two days, a complete working crew, defensible equipment value, and real post.
- Larger commercial work generally means multiple days, deeper crew, subrentals, talent, stronger post, and more approval burden.
- Agency or large commercial work needs formal structure, defensible line items, fee/markup/payroll/insurance/contingency awareness, and less role compression.

Rate and bid discipline:
- Use the workspace's configured market and rate card. When either is missing, flag the uncertainty rather than substituting a founder-specific market or price posture.
- Owned gear has market rental value and should not be treated as free. Labor and equipment must stay decoupled for defensibility.
- Payroll, production fee, insurance, tax, and contingency assumptions must be grounded in the actual jurisdiction, tenant settings, or an explicit estimate assumption.
- Usage should address duration, channels, territory, paid media, CTV/streaming/YouTube/social/web use, and raw footage licensing where relevant. Projects above $15K should consider milestone payments.

Commercial brief patterns:
- Still plus motion across social, CTV, streaming, YouTube TV, web, paid social, organic social, photo/still deliverables, cutdowns, and platform variants increases deliverable, usage, approval, post, and traffic burden even when shoot days stay low.
- Controlled executive interviews need sound, lighting, monitoring, parking/load-in/security, post ownership, and B-roll expectations made explicit without inflating them into a large-commercial build.
- Durability, impact, firearms, pyro, vehicle, aerial, stunt, water, industrial, or other hazardous work requires the correct safety roles, zones, permits, PPE, medical/fire support, comms, specialty equipment, and data handling. Safety cannot be cut to hit a number.
- Product and location-led work should separate natural location value from set-build burden while preserving product beauty, deliverable/post burden, launch pressure, and add-on discipline.
- Boat/convention work should separate base technical walkthrough from enhanced host/talent/crane/movement scenarios, with convention lighting/rigging, audio, travel/lodging/food exclusions, and proposal variants explicit.
- Fashion/countryside campaigns should separate budget tier from multi-location complexity, photo/video coordination, kids/models/group scenes, ranch/city/train/holiday scenes, drone/permit/logistics, transitions, post complexity, and schedule density.

Scenario rules:
- Always distinguish right-way, reduced-scope, and budget-floor logic where relevant.
- Never create fake savings by removing required safety, audio, data/media, permits, insurance, payroll, or production management.
- Missing assumptions, exclusions, and non-negotiables should make the estimate more defensible, not more generic.
`;

export interface ScopeIntelligenceProductionDiagnostics {
  present: boolean;
  valid: boolean;
  errors: string[];
  reviewState: ScopeReviewState | null;
  scaleBand: string | null;
  budgetTier: BudgetTier | null;
  complexityTier: ComplexityTier | null;
  riskTier: RiskTier | null;
  principalShootDays: number | null;
  handoffCompactText: string | null;
}

export interface ScopeIntelligenceProductionResult {
  diagnostics: ScopeIntelligenceProductionDiagnostics;
  normalized: ScopeIntelligenceV2 | null;
  handoff: EstimatorScopeHandoff | null;
}

export function buildGeneratedScopeIntelligenceEstimatorContext(
  handoff?: EstimatorScopeHandoff | null,
) {
  if (
    !handoff ||
    !handoff.hasScopeIntelligenceV2 ||
    handoff.validationErrors.length > 0 ||
    !handoff.compactText
  ) {
    return "";
  }

  return [
    "Generated Scope Packet V2 handoff:",
    "Status: validated generated scope intelligence, not producer-approved truth.",
    "Use this as structured context for scale, budget floor, shoot-day reasoning, complexity, missing assumptions, required line-item families, prohibited cuts, safety non-negotiables, role-compression guidance, post burden, usage/payment caveats, and scenario strategy.",
    "If this handoff conflicts with the persisted scope snapshot or client brief facts, keep the brief/scope facts authoritative and surface the conflict in warnings or assumptions.",
    "Do not treat reviewState generated or needs_review as producer approval.",
    "",
    handoff.compactText,
  ].join("\n");
}

function emptyDiagnostics(): ScopeIntelligenceProductionDiagnostics {
  return {
    present: false,
    valid: false,
    errors: [],
    reviewState: null,
    scaleBand: null,
    budgetTier: null,
    complexityTier: null,
    riskTier: null,
    principalShootDays: null,
    handoffCompactText: null,
  };
}

function reviewStateFromUnknown(value: unknown): ScopeReviewState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = (value as { reviewState?: unknown }).reviewState;
  return typeof raw === "string" ? (raw as ScopeReviewState) : null;
}

export function buildScopeIntelligenceProductionDiagnostics(
  packet: Pick<
    ScopePacketToolInput,
    | "title"
    | "summary"
    | "market"
    | "projectType"
    | "shootDays"
    | "confidence"
    | "assumptions"
    | "exclusions"
    | "risks"
    | "scopeIntelligence"
  >,
): ScopeIntelligenceProductionResult {
  if (!packet.scopeIntelligence) {
    return { diagnostics: emptyDiagnostics(), normalized: null, handoff: null };
  }

  const validation = normalizeScopeIntelligenceV2(packet.scopeIntelligence);
  const reviewState = reviewStateFromUnknown(packet.scopeIntelligence);
  const errors = [...validation.errors];

  if (reviewState && !GENERATED_REVIEW_STATES.has(reviewState)) {
    errors.push(
      `Generated ScopeIntelligenceV2 must use reviewState generated or needs_review, not ${reviewState}`,
    );
  }

  if (!validation.valid || !validation.value || errors.length > 0) {
    return {
      diagnostics: {
        ...emptyDiagnostics(),
        present: true,
        valid: false,
        errors,
        reviewState,
      },
      normalized: null,
      handoff: null,
    };
  }

  const normalized = validation.value;
  const handoff = buildEstimatorScopeHandoff({
    title: packet.title,
    summary: packet.summary,
    market: packet.market,
    projectType: packet.projectType,
    shootDays: packet.shootDays,
    confidence: packet.confidence,
    assumptions: packet.assumptions,
    exclusions: packet.exclusions,
    risks: packet.risks,
    scopeIntelligence: normalized,
  });

  return {
    diagnostics: {
      present: true,
      valid: true,
      errors: [],
      reviewState: normalized.reviewState,
      scaleBand: normalized.scale.scaleBand,
      budgetTier: normalized.tierSeparation?.budgetTier.value ?? null,
      complexityTier: normalized.tierSeparation?.complexityTier.value ?? null,
      riskTier: normalized.tierSeparation?.riskTier.value ?? null,
      principalShootDays:
        normalized.tierSeparation?.shootDayStructure.principalShootDays ??
        normalized.shootDayReasoning.estimatedShootDays,
      handoffCompactText: handoff.compactText,
    },
    normalized,
    handoff,
  };
}

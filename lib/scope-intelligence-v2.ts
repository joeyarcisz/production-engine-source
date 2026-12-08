export const SCOPE_PACKET_V2_VERSION = "scope_packet_v2" as const;

export const SCOPE_SCALE_BANDS = [
  "micro_owner_operator",
  "small_local",
  "package_one_lean_branded",
  "lean_commercial",
  "package_two_standard_commercial",
  "mid_market_commercial",
  "package_three_premium_commercial",
  "agency_commercial",
  "large_commercial",
  "national_campaign",
] as const;

export type ScopeScaleBand = (typeof SCOPE_SCALE_BANDS)[number];

export const SCOPE_TIER_SEPARATION_VERSION = "scope_tier_separation_v1" as const;

export const PRODUCTION_SCALES = [
  "solo",
  "lean_team",
  "small_crew",
  "standard_commercial_crew",
  "large_commercial_crew",
  "campaign_scale",
] as const;

export type ProductionScale = (typeof PRODUCTION_SCALES)[number];

export const BUDGET_TIERS = [
  "micro",
  "small",
  "lean_branded",
  "standard_commercial",
  "mid_market",
  "premium",
  "agency",
  "large",
] as const;

export type BudgetTier = (typeof BUDGET_TIERS)[number];

export const COMPLEXITY_TIERS = [
  "simple",
  "moderate",
  "complex",
  "high_complexity",
  "critical_complexity",
] as const;

export type ComplexityTier = (typeof COMPLEXITY_TIERS)[number];

export const RISK_TIERS = ["low", "moderate", "high", "critical"] as const;

export type RiskTier = (typeof RISK_TIERS)[number];

export const SHOOT_DAY_COUNT_BASIS = [
  "client_requested",
  "right_way_recommended",
  "budget_floor",
  "scenario_dependent",
  "unknown",
] as const;

export type ShootDayCountBasis = (typeof SHOOT_DAY_COUNT_BASIS)[number];

export const SCOPE_COMPLEXITY_LEVELS = [
  "none",
  "low",
  "medium",
  "high",
  "critical",
] as const;

export type ScopeComplexityLevel = (typeof SCOPE_COMPLEXITY_LEVELS)[number];

export const SCOPE_CONFIDENCE_LEVELS = [
  "high",
  "medium",
  "low",
  "unknown",
] as const;

export type ScopeConfidenceLevel = (typeof SCOPE_CONFIDENCE_LEVELS)[number];

export const BUDGET_REALISM_LEVELS = [
  "realistic",
  "tight",
  "unrealistic",
  "unknown",
] as const;

export type BudgetRealismLevel = (typeof BUDGET_REALISM_LEVELS)[number];

export const PRODUCTION_APPROACHES = [
  "right_way",
  "reduced_scope",
  "budget_floor",
  "premium",
  "exploratory",
  "unknown",
] as const;

export type ProductionApproach = (typeof PRODUCTION_APPROACHES)[number];

export const SCOPE_REVIEW_STATES = [
  "generated",
  "needs_review",
  "producer_reviewed",
  "approved",
  "superseded",
] as const;

export type ScopeReviewState = (typeof SCOPE_REVIEW_STATES)[number];

export const MISSING_ASSUMPTION_CATEGORIES = [
  "deliverables",
  "schedule",
  "location",
  "talent",
  "usageRights",
  "post",
  "safety",
  "approvalChain",
  "budget",
  "travel",
  "permits",
  "clientProvidedResources",
  "technicalSpecs",
  "paymentTerms",
  "insurance",
  "dataMedia",
  "setBuild",
  "weather",
  "accessParkingLoadIn",
  "monitoringClientReview",
] as const;

export type MissingAssumptionCategory =
  (typeof MISSING_ASSUMPTION_CATEGORIES)[number];

export const SCOPE_COMPLEXITY_VECTOR_KEYS = [
  "crewComplexity",
  "equipmentComplexity",
  "locationComplexity",
  "talentComplexity",
  "postComplexity",
  "deliverableComplexity",
  "safetyComplexity",
  "logisticsComplexity",
  "clientAgencyComplexity",
  "schedulePressure",
  "artDepartmentSetBuildComplexity",
  "dataMediaComplexity",
] as const;

export type ScopeComplexityVectorKey =
  (typeof SCOPE_COMPLEXITY_VECTOR_KEYS)[number];

export const SCOPE_LINE_ITEM_FAMILIES = [
  "creative_direction",
  "producer_preproduction",
  "production_management",
  "director_dp",
  "camera_department",
  "grip_electric",
  "sound",
  "art_department_set_build",
  "wardrobe_hmu",
  "safety_specialty",
  "location_permits",
  "talent_casting",
  "equipment_camera",
  "equipment_lighting_grip",
  "equipment_audio_monitoring",
  "data_media",
  "transportation_travel",
  "catering_craft",
  "production_supplies",
  "post_edit",
  "post_color",
  "post_sound",
  "post_motion_graphics",
  "music_licensing",
  "deliverables_exports",
  "usage_rights",
  "insurance",
  "payroll_burden",
  "production_fee_markup",
  "contingency",
  "add_ons_exclusions",
] as const;

export type ScopeLineItemFamily = (typeof SCOPE_LINE_ITEM_FAMILIES)[number];

export const SCOPE_EVIDENCE_SOURCE_TYPES = [
  "brief_span",
  "live_project_record",
  "curated_kb_trace",
  "rate_evidence_ref",
  "document_file_trace",
  "field_intelligence_ref",
  "producer_note",
  "prior_estimate_actual",
] as const;

export type ScopeEvidenceSourceType =
  (typeof SCOPE_EVIDENCE_SOURCE_TYPES)[number];

export interface ScopeMoneyRange {
  min: number | null;
  max: number | null;
  currency?: string;
}

export interface ScopeScaleBandDefinition {
  band: ScopeScaleBand;
  roughBudgetRange: ScopeMoneyRange;
  productionTraits: readonly string[];
  crewExpectation: string;
  postExpectation: string;
  clientAgencyExpectation: string;
  roleCompressionGuidance: string;
  roleCompressionRisk: string;
}

export const SCOPE_SCALE_BAND_DEFINITIONS = {
  micro_owner_operator: {
    band: "micro_owner_operator",
    roughBudgetRange: { min: 1_000, max: 3_000, currency: "USD" },
    productionTraits: ["tiny", "solo or near-solo", "simple deliverables"],
    crewExpectation: "Owner/operator or one assistant at most.",
    postExpectation: "Light edit and basic exports.",
    clientAgencyExpectation: "Direct client with minimal review burden.",
    roleCompressionGuidance:
      "Keep Director and DP separate by default; only compress roles when the source explicitly says one person covers both.",
    roleCompressionRisk:
      "Risk rises if stakeholders add agency review, talent, safety, or heavy post.",
  },
  small_local: {
    band: "small_local",
    roughBudgetRange: { min: 5_000, max: 10_000, currency: "USD" },
    productionTraits: ["local", "controlled", "small crew"],
    crewExpectation: "Small practical crew with only justified support roles.",
    postExpectation: "Light to moderate edit with limited revisions.",
    clientAgencyExpectation: "Direct or light stakeholder review.",
    roleCompressionGuidance:
      "Role compression is acceptable only when explicit, narrow, and not hiding a normally separate Director, DP, sound, lighting, or post responsibility.",
    roleCompressionRisk:
      "Danger starts when monitoring, HMU, agency layers, or deliverable volume grows.",
  },
  package_one_lean_branded: {
    band: "package_one_lean_branded",
    roughBudgetRange: { min: 8_000, max: 15_000, currency: "USD" },
    productionTraits: ["lean branded", "one shoot day", "owned gear value"],
    crewExpectation:
      "Lean crew with sound, lighting support, and producer logic where needed.",
    postExpectation: "Basic edit or explicitly client-handled post.",
    clientAgencyExpectation: "Corporate or light agency review can be present.",
    roleCompressionGuidance:
      "Do not default to a named founder or a blended Director/DP; use separate role-based Director, DP, producer, sound, lighting, and post lines unless explicit source text selects compression.",
    roleCompressionRisk:
      "Compression becomes risky when it removes client monitoring, audio, load-in, or post clarity.",
  },
  lean_commercial: {
    band: "lean_commercial",
    roughBudgetRange: { min: 15_000, max: 30_000, currency: "USD" },
    productionTraits: ["commercial structure", "lean crew", "real pre-pro"],
    crewExpectation:
      "Crew is still lean but pre-production, sound, G&E, and post are real costs.",
    postExpectation: "Commercial edit, color, sound, and exports as needed.",
    clientAgencyExpectation: "Client-facing expectations with more approval pressure.",
    roleCompressionGuidance:
      "Compression should be explicit and limited to roles that do not create schedule or quality risk.",
    roleCompressionRisk:
      "Dangerous if it erases producer, sound, post, location, or talent management burden.",
  },
  package_two_standard_commercial: {
    band: "package_two_standard_commercial",
    roughBudgetRange: { min: 18_000, max: 50_000, currency: "USD" },
    productionTraits: [
      "standard commercial",
      "one to two shoot days",
      "full owned gear",
    ],
    crewExpectation: "Six to ten crew or comparable structured support.",
    postExpectation: "Full post path with revision and deliverable discipline.",
    clientAgencyExpectation:
      "Client-facing with meaningful approval and production management.",
    roleCompressionGuidance:
      "Compression is possible only when producer-approved and explicit; do not name a founder or blend Director/DP from scale alone.",
    roleCompressionRisk:
      "Risk rises if compression removes producer, AC, sound, HMU, or location management.",
  },
  mid_market_commercial: {
    band: "mid_market_commercial",
    roughBudgetRange: { min: 40_000, max: 80_000, currency: "USD" },
    productionTraits: ["mid-market commercial", "stronger crew", "stronger post"],
    crewExpectation:
      "Real commercial crew with production management and department support.",
    postExpectation:
      "Commercial post, versioning, color, sound, and delivery management.",
    clientAgencyExpectation: "Client-facing and often agency-aware.",
    roleCompressionGuidance:
      "Role compression should be narrow and defended by schedule, crew, and risk facts.",
    roleCompressionRisk:
      "Dangerous if it hides client, logistics, talent, or post workload.",
  },
  package_three_premium_commercial: {
    band: "package_three_premium_commercial",
    roughBudgetRange: { min: 40_000, max: 150_000, currency: "USD" },
    productionTraits: ["premium commercial", "multi-day", "larger crew"],
    crewExpectation:
      "Departmental crew with production management, subrentals, and client support.",
    postExpectation:
      "Premium edit, color, sound, motion, and delivery burden where scoped.",
    clientAgencyExpectation: "Client or agency layers should be expected.",
    roleCompressionGuidance:
      "Role compression needs producer approval and should not remove operational support.",
    roleCompressionRisk:
      "High risk when safety, talent, location, specialty equipment, or post complexity is present.",
  },
  agency_commercial: {
    band: "agency_commercial",
    roughBudgetRange: { min: 100_000, max: 250_000, currency: "USD" },
    productionTraits: [
      "agency commercial",
      "AICP-style structure",
      "formal logistics",
    ],
    crewExpectation:
      "Commercial crew with production infrastructure, safety, and department heads.",
    postExpectation:
      "Bid must clarify whether post is included, excluded, or separately scoped.",
    clientAgencyExpectation:
      "Agency/client layers, approval burden, and bid defensibility matter.",
    roleCompressionGuidance:
      "Role compression is the exception and must not replace required crew or safety.",
    roleCompressionRisk:
      "Very high when agency review, safety, specialty equipment, or set construction is involved.",
  },
  large_commercial: {
    band: "large_commercial",
    roughBudgetRange: { min: 250_000, max: null, currency: "USD" },
    productionTraits: ["large commercial", "formal production", "high review burden"],
    crewExpectation: "Formal production company structure with full operating support.",
    postExpectation:
      "Post, usage, traffic, and review burden must be explicitly scoped.",
    clientAgencyExpectation: "High client, agency, legal, and approval burden.",
    roleCompressionGuidance:
      "Role compression should be minimal and separately justified.",
    roleCompressionRisk:
      "Compression can create approval, safety, schedule, and margin failures.",
  },
  national_campaign: {
    band: "national_campaign",
    roughBudgetRange: { min: 250_000, max: null, currency: "USD" },
    productionTraits: ["national campaign", "incentive-aware", "formal approval"],
    crewExpectation:
      "Formal production team with department, payroll, insurance, and legal support.",
    postExpectation:
      "Campaign post, usage, finishing, and traffic need explicit treatment.",
    clientAgencyExpectation: "National or multi-market review and rights pressure.",
    roleCompressionGuidance:
      "Role compression generally belongs only in clearly bounded creative leadership.",
    roleCompressionRisk:
      "Compression risks become structural failures at national scale.",
  },
} satisfies Record<ScopeScaleBand, ScopeScaleBandDefinition>;

export interface ScopeScaleIntelligence {
  scaleBand: ScopeScaleBand;
  alternativeBands?: ScopeScaleBand[];
  roughBudgetRange?: ScopeMoneyRange;
  productionTraits: string[];
  crewExpectation: string;
  postExpectation: string;
  clientAgencyExpectation: string;
  roleCompressionAppropriate: boolean;
  roleCompressionGuidance: string;
  roleCompressionRisk: string;
  reasoning: string;
  confidence: ScopeConfidenceLevel;
}

export interface BudgetRangeRealism {
  expectedBudgetRange: ScopeMoneyRange;
  clientStatedBudget?: ScopeMoneyRange | null;
  budgetMismatchFlag: boolean;
  budgetRealism: BudgetRealismLevel;
  reasoning: string;
  budgetFloor?: ScopeMoneyRange | null;
  recommendedRange?: ScopeMoneyRange | null;
  reducedScopeRange?: ScopeMoneyRange | null;
}

export interface ShootDayReasoning {
  estimatedShootDays: number;
  prepDays?: number;
  techScoutDays?: number;
  buildDays?: number;
  strikeDays?: number;
  postDays?: number;
  whyDaysAreRequired: string[];
  compressionRisks: string[];
  confidence: ScopeConfidenceLevel;
}

export interface ScopeComplexityVector {
  level: ScopeComplexityLevel;
  reasoning: string;
  confidence: ScopeConfidenceLevel;
}

export type ScopeComplexityVectors = Record<
  ScopeComplexityVectorKey,
  ScopeComplexityVector
>;

export interface MissingAssumption {
  category: MissingAssumptionCategory;
  text: string;
  impact?: string;
  severity?: ScopeComplexityLevel;
  blocksEstimate?: boolean;
  confidence?: ScopeConfidenceLevel;
}

export interface ScopeScenarioOption {
  title: string;
  summary: string;
  budgetRange?: ScopeMoneyRange | null;
  tradeoffs?: string[];
  requiredLineItemFamilies?: ScopeLineItemFamily[];
}

export interface ScenarioStrategy {
  rightWayOption?: ScopeScenarioOption;
  reducedScopeOption?: ScopeScenarioOption;
  premiumOption?: ScopeScenarioOption;
  addOns: string[];
  exclusions: string[];
  budgetFloor?: ScopeMoneyRange | null;
  nonNegotiables: string[];
  optionalUpgrades: string[];
  requiredLineItemFamilies: ScopeLineItemFamily[];
  prohibitedCuts: string[];
  safetyNonNegotiables: string[];
  roleCompressionGuidance: string[];
  usagePaymentCaveats: string[];
}

export interface ScopeFieldConfidence {
  scaleConfidence: ScopeConfidenceLevel;
  shootDayConfidence: ScopeConfidenceLevel;
  budgetConfidence: ScopeConfidenceLevel;
  deliverablesConfidence: ScopeConfidenceLevel;
  safetyConfidence: ScopeConfidenceLevel;
  rateConfidence: ScopeConfidenceLevel;
  postConfidence: ScopeConfidenceLevel;
  locationConfidence: ScopeConfidenceLevel;
  talentConfidence: ScopeConfidenceLevel;
  overallScopeConfidence: ScopeConfidenceLevel;
}

export interface ScopeEvidenceReference {
  sourceType: ScopeEvidenceSourceType;
  label: string;
  sourceId?: string;
  snippet?: string;
  confidence?: ScopeConfidenceLevel;
  trust?: string;
}

export interface ScopeEvidenceLinkage {
  briefSpans: ScopeEvidenceReference[];
  liveProjectRecords: ScopeEvidenceReference[];
  curatedKbTraces: ScopeEvidenceReference[];
  rateEvidenceRefs: ScopeEvidenceReference[];
  documentFileTraces: ScopeEvidenceReference[];
  fieldIntelligenceRefs: ScopeEvidenceReference[];
  producerNotes: ScopeEvidenceReference[];
  priorEstimatesActuals: ScopeEvidenceReference[];
}

export interface TierValue<T extends string> {
  value: T;
  reasoning: string;
  confidence: ScopeConfidenceLevel;
  drivers?: string[];
}

export interface ShootDayStructure {
  principalShootDays: number;
  prepDays?: number;
  techScoutDays?: number;
  buildDays?: number;
  strikeDays?: number;
  holdOrWeatherDays?: number;
  postDays?: number;
  clientRequestedShootDays?: number;
  recommendedPrincipalShootDays?: number;
  dayCountBasis: ShootDayCountBasis;
  notes: string[];
  compressionRisks: string[];
}

export interface ScenarioScaleOption {
  label: string;
  scaleBand?: ScopeScaleBand;
  budgetTier: BudgetTier;
  productionScale: ProductionScale;
  principalShootDays?: number;
  budgetRange?: ScopeMoneyRange | null;
  included?: string[];
  excluded?: string[];
  assumptions?: string[];
}

export interface ScenarioScaleStrategy {
  baseScenario?: ScenarioScaleOption;
  reducedScopeScenario?: ScenarioScaleOption;
  enhancedScenario?: ScenarioScaleOption;
  premiumScenario?: ScenarioScaleOption;
}

export interface ScopeTierSeparation {
  version: typeof SCOPE_TIER_SEPARATION_VERSION;
  productionScale: TierValue<ProductionScale>;
  budgetTier: TierValue<BudgetTier>;
  complexityTier: TierValue<ComplexityTier>;
  riskTier: TierValue<RiskTier>;
  shootDayStructure: ShootDayStructure;
  scenarioScale: ScenarioScaleStrategy;
}

export interface ScopeIntelligenceV2 {
  version: typeof SCOPE_PACKET_V2_VERSION;
  scale: ScopeScaleIntelligence;
  tierSeparation?: ScopeTierSeparation;
  budgetRangeRealism: BudgetRangeRealism;
  shootDayReasoning: ShootDayReasoning;
  complexityVectors: ScopeComplexityVectors;
  missingAssumptions: MissingAssumption[];
  productionApproach: ProductionApproach;
  scenarioStrategy: ScenarioStrategy;
  confidence: ScopeFieldConfidence;
  reviewState: ScopeReviewState;
  evidence: ScopeEvidenceLinkage;
}

export interface ScopeIntelligenceValidationResult {
  valid: boolean;
  errors: string[];
  value?: ScopeIntelligenceV2;
}

export interface ScopePacketLikeForEstimatorHandoff {
  title?: string;
  summary?: string;
  market?: string;
  projectType?: string;
  shootDays?: number;
  confidence?: string;
  assumptions?: Array<{ text: string }>;
  exclusions?: Array<{ text: string }>;
  risks?: Array<{ text: string; severity?: string; mitigation?: string }>;
  scopeIntelligence?: unknown;
}

export interface EstimatorScopeHandoff {
  version: "estimator_scope_handoff_v1";
  hasScopeIntelligenceV2: boolean;
  validationErrors: string[];
  reviewState?: ScopeReviewState;
  scale?: {
    band: ScopeScaleBand;
    reasoning: string;
    confidence: ScopeConfidenceLevel;
    roleCompressionGuidance: string;
    roleCompressionRisk: string;
  };
  budget?: {
    expectedBudgetRange: ScopeMoneyRange;
    clientStatedBudget?: ScopeMoneyRange | null;
    budgetFloor?: ScopeMoneyRange | null;
    recommendedRange?: ScopeMoneyRange | null;
    reducedScopeRange?: ScopeMoneyRange | null;
    budgetRealism: BudgetRealismLevel;
    budgetMismatchFlag: boolean;
    reasoning: string;
  };
  shootDays?: ShootDayReasoning;
  tierSeparation?: ScopeTierSeparation;
  complexityVectors: ScopeComplexityVectors | null;
  missingAssumptions: MissingAssumption[];
  requiredLineItemFamilies: ScopeLineItemFamily[];
  prohibitedCuts: string[];
  safetyNonNegotiables: string[];
  roleCompressionGuidance: string[];
  postBurden: string[];
  usagePaymentCaveats: string[];
  scenarioStrategy?: ScenarioStrategy;
  confidence?: ScopeFieldConfidence;
  assumptions: string[];
  exclusions: string[];
  risks: string[];
  compactText: string;
}

const HIGH_STRUCTURE_SCALE_BANDS = new Set<ScopeScaleBand>([
  "package_three_premium_commercial",
  "agency_commercial",
  "large_commercial",
  "national_campaign",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isOneOf<T extends readonly string[]>(
  values: T,
  value: unknown,
): value is T[number] {
  return typeof value === "string" && values.includes(value);
}

function getRecord(
  parent: Record<string, unknown>,
  key: string,
  errors: string[],
): Record<string, unknown> | null {
  const value = parent[key];
  if (!isRecord(value)) {
    errors.push(`${key} must be an object`);
    return null;
  }
  return value;
}

function getArray(
  parent: Record<string, unknown>,
  key: string,
  errors: string[],
): unknown[] | null {
  const value = parent[key];
  if (!Array.isArray(value)) {
    errors.push(`${key} must be an array`);
    return null;
  }
  return value;
}

function validateStringField(
  parent: Record<string, unknown>,
  key: string,
  errors: string[],
) {
  if (typeof parent[key] !== "string" || !parent[key]) {
    errors.push(`${key} must be a non-empty string`);
  }
}

function validateNumberField(
  parent: Record<string, unknown>,
  key: string,
  errors: string[],
) {
  if (typeof parent[key] !== "number" || !Number.isFinite(parent[key])) {
    errors.push(`${key} must be a finite number`);
  }
}

function validateOptionalNumberField(
  parent: Record<string, unknown>,
  key: string,
  path: string,
  errors: string[],
) {
  const value = parent[key];
  if (value === undefined || value === null) return;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    errors.push(`${path}.${key} must be a finite number`);
  }
}

function validateStringArray(
  parent: Record<string, unknown>,
  key: string,
  errors: string[],
) {
  const values = getArray(parent, key, errors);
  if (!values) return;
  values.forEach((item, index) => {
    if (typeof item !== "string") {
      errors.push(`${key}[${index}] must be a string`);
    }
  });
}

function validateMoneyRange(
  value: unknown,
  path: string,
  errors: string[],
  options: { required: boolean } = { required: true },
) {
  if (value == null && !options.required) return;
  if (!isRecord(value)) {
    errors.push(`${path} must be a money range`);
    return;
  }
  const min = value.min;
  const max = value.max;
  if (min !== null && (typeof min !== "number" || !Number.isFinite(min))) {
    errors.push(`${path}.min must be a finite number or null`);
  }
  if (max !== null && (typeof max !== "number" || !Number.isFinite(max))) {
    errors.push(`${path}.max must be a finite number or null`);
  }
}

function validateScale(scale: Record<string, unknown>, errors: string[]) {
  if (!isOneOf(SCOPE_SCALE_BANDS, scale.scaleBand)) {
    errors.push("scale.scaleBand is not a valid Scope Packet V2 scale band");
  }
  validateStringField(scale, "reasoning", errors);
  validateStringField(scale, "roleCompressionGuidance", errors);
  validateStringField(scale, "roleCompressionRisk", errors);
  if (typeof scale.roleCompressionAppropriate !== "boolean") {
    errors.push("scale.roleCompressionAppropriate must be boolean");
  }
  if (!isOneOf(SCOPE_CONFIDENCE_LEVELS, scale.confidence)) {
    errors.push("scale.confidence is not valid");
  }
  if (scale.alternativeBands !== undefined) {
    const alternatives = getArray(scale, "alternativeBands", errors);
    alternatives?.forEach((band, index) => {
      if (!isOneOf(SCOPE_SCALE_BANDS, band)) {
        errors.push(`scale.alternativeBands[${index}] is not valid`);
      }
    });
  }
}

function validateBudget(
  budget: Record<string, unknown>,
  errors: string[],
) {
  validateMoneyRange(
    budget.expectedBudgetRange,
    "budgetRangeRealism.expectedBudgetRange",
    errors,
  );
  validateMoneyRange(
    budget.clientStatedBudget,
    "budgetRangeRealism.clientStatedBudget",
    errors,
    { required: false },
  );
  validateMoneyRange(
    budget.budgetFloor,
    "budgetRangeRealism.budgetFloor",
    errors,
    { required: false },
  );
  validateMoneyRange(
    budget.recommendedRange,
    "budgetRangeRealism.recommendedRange",
    errors,
    { required: false },
  );
  validateMoneyRange(
    budget.reducedScopeRange,
    "budgetRangeRealism.reducedScopeRange",
    errors,
    { required: false },
  );
  if (typeof budget.budgetMismatchFlag !== "boolean") {
    errors.push("budgetRangeRealism.budgetMismatchFlag must be boolean");
  }
  if (!isOneOf(BUDGET_REALISM_LEVELS, budget.budgetRealism)) {
    errors.push("budgetRangeRealism.budgetRealism is not valid");
  }
  validateStringField(budget, "reasoning", errors);
}

function validateShootDays(
  shootDays: Record<string, unknown>,
  errors: string[],
) {
  validateNumberField(shootDays, "estimatedShootDays", errors);
  validateStringArray(shootDays, "whyDaysAreRequired", errors);
  validateStringArray(shootDays, "compressionRisks", errors);
  if (!isOneOf(SCOPE_CONFIDENCE_LEVELS, shootDays.confidence)) {
    errors.push("shootDayReasoning.confidence is not valid");
  }
}

function validateComplexityVectors(
  vectors: Record<string, unknown>,
  errors: string[],
) {
  SCOPE_COMPLEXITY_VECTOR_KEYS.forEach((key) => {
    const vector = vectors[key];
    if (!isRecord(vector)) {
      errors.push(`complexityVectors.${key} must be an object`);
      return;
    }
    if (!isOneOf(SCOPE_COMPLEXITY_LEVELS, vector.level)) {
      errors.push(`complexityVectors.${key}.level is not valid`);
    }
    validateStringField(vector, "reasoning", errors);
    if (!isOneOf(SCOPE_CONFIDENCE_LEVELS, vector.confidence)) {
      errors.push(`complexityVectors.${key}.confidence is not valid`);
    }
  });
}

function validateMissingAssumptions(values: unknown[], errors: string[]) {
  values.forEach((item, index) => {
    if (!isRecord(item)) {
      errors.push(`missingAssumptions[${index}] must be an object`);
      return;
    }
    if (!isOneOf(MISSING_ASSUMPTION_CATEGORIES, item.category)) {
      errors.push(`missingAssumptions[${index}].category is not valid`);
    }
    validateStringField(item, "text", errors);
  });
}

function validateScenarioOption(
  option: unknown,
  path: string,
  errors: string[],
) {
  if (option === undefined || option === null) return;
  if (!isRecord(option)) {
    errors.push(`${path} must be an object`);
    return;
  }
  validateStringField(option, "title", errors);
  validateStringField(option, "summary", errors);
  validateMoneyRange(option.budgetRange, `${path}.budgetRange`, errors, {
    required: false,
  });
}

function validateLineItemFamilies(
  values: unknown[],
  path: string,
  errors: string[],
) {
  values.forEach((family, index) => {
    if (!isOneOf(SCOPE_LINE_ITEM_FAMILIES, family)) {
      errors.push(`${path}[${index}] is not a valid line-item family`);
    }
  });
}

function validateScenarioStrategy(
  strategy: Record<string, unknown>,
  errors: string[],
) {
  validateScenarioOption(
    strategy.rightWayOption,
    "scenarioStrategy.rightWayOption",
    errors,
  );
  validateScenarioOption(
    strategy.reducedScopeOption,
    "scenarioStrategy.reducedScopeOption",
    errors,
  );
  validateScenarioOption(
    strategy.premiumOption,
    "scenarioStrategy.premiumOption",
    errors,
  );
  validateStringArray(strategy, "addOns", errors);
  validateStringArray(strategy, "exclusions", errors);
  validateMoneyRange(strategy.budgetFloor, "scenarioStrategy.budgetFloor", errors, {
    required: false,
  });
  validateStringArray(strategy, "nonNegotiables", errors);
  validateStringArray(strategy, "optionalUpgrades", errors);
  validateStringArray(strategy, "prohibitedCuts", errors);
  validateStringArray(strategy, "safetyNonNegotiables", errors);
  validateStringArray(strategy, "roleCompressionGuidance", errors);
  validateStringArray(strategy, "usagePaymentCaveats", errors);
  const families = getArray(strategy, "requiredLineItemFamilies", errors);
  if (families) {
    validateLineItemFamilies(
      families,
      "scenarioStrategy.requiredLineItemFamilies",
      errors,
    );
  }
}

function validateTierValue<T extends readonly string[]>(
  value: unknown,
  path: string,
  allowedValues: T,
  errors: string[],
) {
  if (!isRecord(value)) {
    errors.push(`${path} must be an object`);
    return;
  }
  if (!isOneOf(allowedValues, value.value)) {
    errors.push(`${path}.value is not valid`);
  }
  validateStringField(value, "reasoning", errors);
  if (!isOneOf(SCOPE_CONFIDENCE_LEVELS, value.confidence)) {
    errors.push(`${path}.confidence is not valid`);
  }
  if (value.drivers !== undefined) {
    const drivers = getArray(value, "drivers", errors);
    drivers?.forEach((driver, index) => {
      if (typeof driver !== "string") {
        errors.push(`${path}.drivers[${index}] must be a string`);
      }
    });
  }
}

function validateShootDayStructure(
  structure: Record<string, unknown>,
  errors: string[],
) {
  validateNumberField(structure, "principalShootDays", errors);
  [
    "prepDays",
    "techScoutDays",
    "buildDays",
    "strikeDays",
    "holdOrWeatherDays",
    "postDays",
    "clientRequestedShootDays",
    "recommendedPrincipalShootDays",
  ].forEach((key) => {
    validateOptionalNumberField(
      structure,
      key,
      "tierSeparation.shootDayStructure",
      errors,
    );
  });
  if (!isOneOf(SHOOT_DAY_COUNT_BASIS, structure.dayCountBasis)) {
    errors.push("tierSeparation.shootDayStructure.dayCountBasis is not valid");
  }
  validateStringArray(structure, "notes", errors);
  validateStringArray(structure, "compressionRisks", errors);
}

function validateScenarioScaleOption(
  option: unknown,
  path: string,
  errors: string[],
) {
  if (option === undefined || option === null) return;
  if (!isRecord(option)) {
    errors.push(`${path} must be an object`);
    return;
  }
  validateStringField(option, "label", errors);
  if (option.scaleBand !== undefined && !isOneOf(SCOPE_SCALE_BANDS, option.scaleBand)) {
    errors.push(`${path}.scaleBand is not valid`);
  }
  if (!isOneOf(BUDGET_TIERS, option.budgetTier)) {
    errors.push(`${path}.budgetTier is not valid`);
  }
  if (!isOneOf(PRODUCTION_SCALES, option.productionScale)) {
    errors.push(`${path}.productionScale is not valid`);
  }
  validateOptionalNumberField(option, "principalShootDays", path, errors);
  validateMoneyRange(option.budgetRange, `${path}.budgetRange`, errors, {
    required: false,
  });
  if (option.included !== undefined) validateStringArray(option, "included", errors);
  if (option.excluded !== undefined) validateStringArray(option, "excluded", errors);
  if (option.assumptions !== undefined) {
    validateStringArray(option, "assumptions", errors);
  }
}

function validateScenarioScale(
  scenarioScale: Record<string, unknown>,
  errors: string[],
) {
  validateScenarioScaleOption(
    scenarioScale.baseScenario,
    "tierSeparation.scenarioScale.baseScenario",
    errors,
  );
  validateScenarioScaleOption(
    scenarioScale.reducedScopeScenario,
    "tierSeparation.scenarioScale.reducedScopeScenario",
    errors,
  );
  validateScenarioScaleOption(
    scenarioScale.enhancedScenario,
    "tierSeparation.scenarioScale.enhancedScenario",
    errors,
  );
  validateScenarioScaleOption(
    scenarioScale.premiumScenario,
    "tierSeparation.scenarioScale.premiumScenario",
    errors,
  );
}

function validateTierSeparation(
  tierSeparation: Record<string, unknown>,
  errors: string[],
) {
  if (tierSeparation.version !== SCOPE_TIER_SEPARATION_VERSION) {
    errors.push("tierSeparation.version must be scope_tier_separation_v1");
  }
  validateTierValue(
    tierSeparation.productionScale,
    "tierSeparation.productionScale",
    PRODUCTION_SCALES,
    errors,
  );
  validateTierValue(
    tierSeparation.budgetTier,
    "tierSeparation.budgetTier",
    BUDGET_TIERS,
    errors,
  );
  validateTierValue(
    tierSeparation.complexityTier,
    "tierSeparation.complexityTier",
    COMPLEXITY_TIERS,
    errors,
  );
  validateTierValue(
    tierSeparation.riskTier,
    "tierSeparation.riskTier",
    RISK_TIERS,
    errors,
  );
  const shootDayStructure = getRecord(
    tierSeparation,
    "shootDayStructure",
    errors,
  );
  const scenarioScale = getRecord(tierSeparation, "scenarioScale", errors);
  if (shootDayStructure) validateShootDayStructure(shootDayStructure, errors);
  if (scenarioScale) validateScenarioScale(scenarioScale, errors);
}

function validateConfidence(
  confidence: Record<string, unknown>,
  errors: string[],
) {
  [
    "scaleConfidence",
    "shootDayConfidence",
    "budgetConfidence",
    "deliverablesConfidence",
    "safetyConfidence",
    "rateConfidence",
    "postConfidence",
    "locationConfidence",
    "talentConfidence",
    "overallScopeConfidence",
  ].forEach((key) => {
    if (!isOneOf(SCOPE_CONFIDENCE_LEVELS, confidence[key])) {
      errors.push(`confidence.${key} is not valid`);
    }
  });
}

function validateEvidence(evidence: Record<string, unknown>, errors: string[]) {
  [
    "briefSpans",
    "liveProjectRecords",
    "curatedKbTraces",
    "rateEvidenceRefs",
    "documentFileTraces",
    "fieldIntelligenceRefs",
    "producerNotes",
    "priorEstimatesActuals",
  ].forEach((key) => {
    const refs = getArray(evidence, key, errors);
    refs?.forEach((ref, index) => {
      if (!isRecord(ref)) {
        errors.push(`evidence.${key}[${index}] must be an object`);
        return;
      }
      if (!isOneOf(SCOPE_EVIDENCE_SOURCE_TYPES, ref.sourceType)) {
        errors.push(`evidence.${key}[${index}].sourceType is not valid`);
      }
      validateStringField(ref, "label", errors);
    });
  });
}

function validateSemanticRules(packet: ScopeIntelligenceV2, errors: string[]) {
  const safetyLevel = packet.complexityVectors.safetyComplexity.level;
  if (
    (safetyLevel === "high" || safetyLevel === "critical") &&
    packet.scenarioStrategy.safetyNonNegotiables.length === 0
  ) {
    errors.push(
      "critical or high safety complexity requires scenarioStrategy.safetyNonNegotiables",
    );
  }

  if (
    HIGH_STRUCTURE_SCALE_BANDS.has(packet.scale.scaleBand) &&
    !packet.scenarioStrategy.requiredLineItemFamilies.includes(
      "production_fee_markup",
    )
  ) {
    errors.push(
      "high-structure commercial scope requires production_fee_markup as a required line-item family",
    );
  }

  if (
    HIGH_STRUCTURE_SCALE_BANDS.has(packet.scale.scaleBand) &&
    !packet.scenarioStrategy.requiredLineItemFamilies.includes("contingency")
  ) {
    errors.push(
      "high-structure commercial scope requires contingency as a required line-item family",
    );
  }

  if (
    packet.productionApproach === "budget_floor" &&
    !packet.budgetRangeRealism.budgetFloor
  ) {
    errors.push("budget_floor production approach requires a budget floor");
  }
}

function cloneScopeIntelligence(value: ScopeIntelligenceV2): ScopeIntelligenceV2 {
  return JSON.parse(JSON.stringify(value)) as ScopeIntelligenceV2;
}

export function validateScopeIntelligenceV2(
  input: unknown,
): ScopeIntelligenceValidationResult {
  const errors: string[] = [];
  if (!isRecord(input)) {
    return { valid: false, errors: ["ScopeIntelligenceV2 must be an object"] };
  }

  if (input.version !== SCOPE_PACKET_V2_VERSION) {
    errors.push("version must be scope_packet_v2");
  }

  const scale = getRecord(input, "scale", errors);
  const budget = getRecord(input, "budgetRangeRealism", errors);
  const shootDays = getRecord(input, "shootDayReasoning", errors);
  const vectors = getRecord(input, "complexityVectors", errors);
  const missingAssumptions = getArray(input, "missingAssumptions", errors);
  const strategy = getRecord(input, "scenarioStrategy", errors);
  const confidence = getRecord(input, "confidence", errors);
  const evidence = getRecord(input, "evidence", errors);

  if (scale) validateScale(scale, errors);
  if (budget) validateBudget(budget, errors);
  if (shootDays) validateShootDays(shootDays, errors);
  if (vectors) validateComplexityVectors(vectors, errors);
  if (input.tierSeparation !== undefined) {
    if (!isRecord(input.tierSeparation)) {
      errors.push("tierSeparation must be an object");
    } else {
      validateTierSeparation(input.tierSeparation, errors);
    }
  }
  if (missingAssumptions) validateMissingAssumptions(missingAssumptions, errors);
  if (!isOneOf(PRODUCTION_APPROACHES, input.productionApproach)) {
    errors.push("productionApproach is not valid");
  }
  if (strategy) validateScenarioStrategy(strategy, errors);
  if (confidence) validateConfidence(confidence, errors);
  if (!isOneOf(SCOPE_REVIEW_STATES, input.reviewState)) {
    errors.push("reviewState is not valid");
  }
  if (evidence) validateEvidence(evidence, errors);

  if (errors.length === 0) {
    validateSemanticRules(input as unknown as ScopeIntelligenceV2, errors);
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    value: cloneScopeIntelligence(input as unknown as ScopeIntelligenceV2),
  };
}

function dedupeStrings(values: readonly string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function dedupeLineFamilies(
  values: readonly ScopeLineItemFamily[],
): ScopeLineItemFamily[] {
  return Array.from(new Set(values));
}

function normalizeTierValue<T extends string>(tier: TierValue<T>) {
  if (tier.drivers) tier.drivers = dedupeStrings(tier.drivers);
}

function normalizeScenarioScaleOption(option?: ScenarioScaleOption) {
  if (!option) return;
  option.included = dedupeStrings(option.included ?? []);
  option.excluded = dedupeStrings(option.excluded ?? []);
  option.assumptions = dedupeStrings(option.assumptions ?? []);
}

export function normalizeScopeIntelligenceV2(
  input: unknown,
): ScopeIntelligenceValidationResult {
  const validation = validateScopeIntelligenceV2(input);
  if (!validation.valid || !validation.value) {
    return validation;
  }

  const value = cloneScopeIntelligence(validation.value);
  value.scenarioStrategy.addOns = dedupeStrings(value.scenarioStrategy.addOns);
  value.scenarioStrategy.exclusions = dedupeStrings(value.scenarioStrategy.exclusions);
  value.scenarioStrategy.nonNegotiables = dedupeStrings(
    value.scenarioStrategy.nonNegotiables,
  );
  value.scenarioStrategy.optionalUpgrades = dedupeStrings(
    value.scenarioStrategy.optionalUpgrades,
  );
  value.scenarioStrategy.requiredLineItemFamilies = dedupeLineFamilies(
    value.scenarioStrategy.requiredLineItemFamilies,
  );
  value.scenarioStrategy.prohibitedCuts = dedupeStrings(
    value.scenarioStrategy.prohibitedCuts,
  );
  value.scenarioStrategy.safetyNonNegotiables = dedupeStrings(
    value.scenarioStrategy.safetyNonNegotiables,
  );
  value.scenarioStrategy.roleCompressionGuidance = dedupeStrings(
    value.scenarioStrategy.roleCompressionGuidance,
  );
  value.scenarioStrategy.usagePaymentCaveats = dedupeStrings(
    value.scenarioStrategy.usagePaymentCaveats,
  );
  if (value.tierSeparation) {
    normalizeTierValue(value.tierSeparation.productionScale);
    normalizeTierValue(value.tierSeparation.budgetTier);
    normalizeTierValue(value.tierSeparation.complexityTier);
    normalizeTierValue(value.tierSeparation.riskTier);
    value.tierSeparation.shootDayStructure.notes = dedupeStrings(
      value.tierSeparation.shootDayStructure.notes,
    );
    value.tierSeparation.shootDayStructure.compressionRisks = dedupeStrings(
      value.tierSeparation.shootDayStructure.compressionRisks,
    );
    normalizeScenarioScaleOption(value.tierSeparation.scenarioScale.baseScenario);
    normalizeScenarioScaleOption(value.tierSeparation.scenarioScale.reducedScopeScenario);
    normalizeScenarioScaleOption(value.tierSeparation.scenarioScale.enhancedScenario);
    normalizeScenarioScaleOption(value.tierSeparation.scenarioScale.premiumScenario);
  }

  return { valid: true, errors: [], value };
}

function rangeLabel(range?: ScopeMoneyRange | null): string {
  if (!range) return "not specified";
  const min = range.min == null ? "open" : `$${range.min.toLocaleString()}`;
  const max = range.max == null ? "open" : `$${range.max.toLocaleString()}`;
  return `${min} to ${max}`;
}

function vectorLabel(key: ScopeComplexityVectorKey): string {
  return key.replace(/([A-Z])/g, " $1").replace(/^./, (char) => char.toUpperCase());
}

function fallbackText(packet: ScopePacketLikeForEstimatorHandoff): string {
  return [
    "Scope intelligence: V2 packet not present.",
    `Title: ${packet.title ?? "Untitled"}`,
    `Summary: ${packet.summary ?? "No summary provided"}`,
    `Shoot days: ${packet.shootDays ?? "unknown"}`,
    "Estimator should treat this as legacy scope input and avoid assuming generated scope is approved truth.",
  ].join("\n");
}

export function buildEstimatorScopeHandoff(
  packet: ScopePacketLikeForEstimatorHandoff,
): EstimatorScopeHandoff {
  const assumptions = (packet.assumptions ?? []).map((item) => item.text);
  const exclusions = (packet.exclusions ?? []).map((item) => item.text);
  const risks = (packet.risks ?? []).map((item) => item.text);

  if (!packet.scopeIntelligence) {
    return {
      version: "estimator_scope_handoff_v1",
      hasScopeIntelligenceV2: false,
      validationErrors: [],
      complexityVectors: null,
      missingAssumptions: [],
      requiredLineItemFamilies: [],
      prohibitedCuts: [],
      safetyNonNegotiables: [],
      roleCompressionGuidance: [],
      postBurden: [],
      usagePaymentCaveats: [],
      assumptions,
      exclusions,
      risks,
      compactText: fallbackText(packet),
    };
  }

  const validation = normalizeScopeIntelligenceV2(packet.scopeIntelligence);
  if (!validation.valid || !validation.value) {
    return {
      version: "estimator_scope_handoff_v1",
      hasScopeIntelligenceV2: false,
      validationErrors: validation.errors,
      complexityVectors: null,
      missingAssumptions: [],
      requiredLineItemFamilies: [],
      prohibitedCuts: [],
      safetyNonNegotiables: [],
      roleCompressionGuidance: [],
      postBurden: [],
      usagePaymentCaveats: [],
      assumptions,
      exclusions,
      risks,
      compactText: [
        "Scope intelligence: V2 packet present but invalid.",
        ...validation.errors.map((error) => `Validation error: ${error}`),
        fallbackText(packet),
      ].join("\n"),
    };
  }

  const intelligence = validation.value;
  const strategy = intelligence.scenarioStrategy;
  const roleCompressionGuidance = dedupeStrings([
    intelligence.scale.roleCompressionGuidance,
    intelligence.scale.roleCompressionRisk,
    ...strategy.roleCompressionGuidance,
  ]);
  const postBurden = [
    `Post complexity: ${intelligence.complexityVectors.postComplexity.level} - ${intelligence.complexityVectors.postComplexity.reasoning}`,
    `Deliverable complexity: ${intelligence.complexityVectors.deliverableComplexity.level} - ${intelligence.complexityVectors.deliverableComplexity.reasoning}`,
  ];
  const complexityLines = SCOPE_COMPLEXITY_VECTOR_KEYS.map((key) => {
    const vector = intelligence.complexityVectors[key];
    return `${vectorLabel(key)}: ${vector.level} - ${vector.reasoning}`;
  });
  const tier = intelligence.tierSeparation;
  const scenarioScaleLines = tier
    ? ([
        ["base", tier.scenarioScale.baseScenario],
        ["reduced", tier.scenarioScale.reducedScopeScenario],
        ["enhanced", tier.scenarioScale.enhancedScenario],
        ["premium", tier.scenarioScale.premiumScenario],
      ] as const)
        .filter(([, option]) => Boolean(option))
        .map(([label, option]) => {
          if (!option) return "";
          return `${label}=${option.label} (${option.scaleBand ?? "scale n/a"}, ${option.budgetTier}, ${option.productionScale}, principal days ${option.principalShootDays ?? "n/a"})`;
        })
    : [];
  const tierLines = tier
    ? [
        `Production scale: ${tier.productionScale.value} - ${tier.productionScale.reasoning}`,
        `Budget tier: ${tier.budgetTier.value} - ${tier.budgetTier.reasoning}`,
        `Complexity tier: ${tier.complexityTier.value} - ${tier.complexityTier.reasoning}`,
        `Risk tier: ${tier.riskTier.value} - ${tier.riskTier.reasoning}`,
        `Principal shoot days: ${tier.shootDayStructure.principalShootDays}; prep=${tier.shootDayStructure.prepDays ?? 0}; tech scout=${tier.shootDayStructure.techScoutDays ?? 0}; build=${tier.shootDayStructure.buildDays ?? 0}; hold/weather=${tier.shootDayStructure.holdOrWeatherDays ?? 0}; post=${tier.shootDayStructure.postDays ?? 0}; basis=${tier.shootDayStructure.dayCountBasis}`,
        `Tier scenario scale: ${scenarioScaleLines.join("; ") || "none listed"}`,
      ]
    : [];

  const compactText = [
    "Scope intelligence: scope_packet_v2",
    `Review state: ${intelligence.reviewState}. Generated intelligence is not approved truth until producer reviewed.`,
    `Scale band: ${intelligence.scale.scaleBand} - ${intelligence.scale.reasoning}`,
    ...tierLines,
    `Expected budget range: ${rangeLabel(intelligence.budgetRangeRealism.expectedBudgetRange)}`,
    `Budget floor: ${rangeLabel(intelligence.budgetRangeRealism.budgetFloor)}`,
    `Recommended range: ${rangeLabel(intelligence.budgetRangeRealism.recommendedRange)}`,
    `Reduced-scope range: ${rangeLabel(intelligence.budgetRangeRealism.reducedScopeRange)}`,
    `Budget realism: ${intelligence.budgetRangeRealism.budgetRealism} - ${intelligence.budgetRangeRealism.reasoning}`,
    `Shoot days: ${intelligence.shootDayReasoning.estimatedShootDays}. ${intelligence.shootDayReasoning.whyDaysAreRequired.join(" ")}`,
    `Compression risks: ${intelligence.shootDayReasoning.compressionRisks.join(" ") || "none listed"}`,
    `Role compression: ${roleCompressionGuidance.join(" ")}`,
    `Required line-item families: ${strategy.requiredLineItemFamilies.join(", ") || "none listed"}`,
    `Prohibited cuts: ${strategy.prohibitedCuts.join("; ") || "none listed"}`,
    `Safety non-negotiables: ${strategy.safetyNonNegotiables.join("; ") || "none listed"}`,
    `Usage/payment caveats: ${strategy.usagePaymentCaveats.join("; ") || "none listed"}`,
    ...postBurden,
    ...complexityLines,
  ].join("\n");

  return {
    version: "estimator_scope_handoff_v1",
    hasScopeIntelligenceV2: true,
    validationErrors: [],
    reviewState: intelligence.reviewState,
    scale: {
      band: intelligence.scale.scaleBand,
      reasoning: intelligence.scale.reasoning,
      confidence: intelligence.scale.confidence,
      roleCompressionGuidance: intelligence.scale.roleCompressionGuidance,
      roleCompressionRisk: intelligence.scale.roleCompressionRisk,
    },
    budget: {
      expectedBudgetRange: intelligence.budgetRangeRealism.expectedBudgetRange,
      clientStatedBudget: intelligence.budgetRangeRealism.clientStatedBudget,
      budgetFloor: intelligence.budgetRangeRealism.budgetFloor,
      recommendedRange: intelligence.budgetRangeRealism.recommendedRange,
      reducedScopeRange: intelligence.budgetRangeRealism.reducedScopeRange,
      budgetRealism: intelligence.budgetRangeRealism.budgetRealism,
      budgetMismatchFlag: intelligence.budgetRangeRealism.budgetMismatchFlag,
      reasoning: intelligence.budgetRangeRealism.reasoning,
    },
    shootDays: intelligence.shootDayReasoning,
    tierSeparation: tier,
    complexityVectors: intelligence.complexityVectors,
    missingAssumptions: intelligence.missingAssumptions,
    requiredLineItemFamilies: strategy.requiredLineItemFamilies,
    prohibitedCuts: strategy.prohibitedCuts,
    safetyNonNegotiables: strategy.safetyNonNegotiables,
    roleCompressionGuidance,
    postBurden,
    usagePaymentCaveats: strategy.usagePaymentCaveats,
    scenarioStrategy: strategy,
    confidence: intelligence.confidence,
    assumptions,
    exclusions,
    risks,
    compactText,
  };
}

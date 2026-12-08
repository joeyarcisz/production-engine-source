export interface EstimatorDocumentMetadata {
  documentTitle: string | null;
  documentType: string | null;
  retrievalIntent: string | null;
  sourceClass: string | null;
  trustLevel: string | null;
  documentUpdatedAt: string | null;
  verticals: string[];
  platforms: string[];
  productionTypes: string[];
  riskFlags: string[];
  bidMechanics: string[];
  tags: string[];
  metadata: Record<string, unknown>;
}

export interface EstimatorBriefClassification {
  verticals: string[];
  platforms: string[];
  productionTypes: string[];
  riskFlags: string[];
  bidMechanics: string[];
  tags: string[];
}

export interface EstimatorRetrievalBucket {
  id: string;
  label: string;
  purpose: string;
  topK: number;
  minSimilarity?: number;
  queryHint?: string;
  documents?: string[];
  documentTypes?: string[];
  sourceClasses?: string[];
  trustLevels?: string[];
  excludeDocuments?: string[];
  excludeDocumentPrefixes?: string[];
  verticals?: string[];
  platforms?: string[];
  productionTypes?: string[];
  riskFlags?: string[];
  bidMechanics?: string[];
  tags?: string[];
}

export interface EstimatorRetrievalPlan {
  classification: EstimatorBriefClassification;
  buckets: EstimatorRetrievalBucket[];
}

type TaxonomyField =
  | "verticals"
  | "platforms"
  | "productionTypes"
  | "riskFlags"
  | "bidMechanics"
  | "tags";

interface KeywordRule {
  pattern: RegExp;
  values: Partial<Record<TaxonomyField, string[]>>;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function withoutValues(values: string[], blocked: string[]): string[] {
  const blockedSet = new Set(blocked);
  return values.filter((value) => !blockedSet.has(value));
}

function normalizeDocName(filename: string): string {
  return filename.replace(/\.md$/, "");
}

function asString(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return null;
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return unique(
      value.map((item) => (typeof item === "string" ? item.trim() : "")),
    );
  }
  if (typeof value === "string") {
    return unique(value.split(",").map((item) => item.trim()));
  }
  return [];
}

const BRIEF_RULES: KeywordRule[] = [
  {
    pattern:
      /\b(healthcare|hospital|clinic|patient|physician|service line|hipaa|phi)\b/i,
    values: {
      verticals: ["healthcare"],
      productionTypes: ["healthcare_patient_story_multiplatform_campaign"],
      riskFlags: ["hipaa_authorization", "patient_release", "regulated_review"],
    },
  },
  {
    pattern:
      /\b(pharma|medical device|fda|mlr|fair balance|risk benefit|hcp|device demo|approved claims)\b/i,
    values: {
      verticals: ["pharma", "medical_device"],
      productionTypes: ["pharma_medical_device_claims_social_campaign"],
      riskFlags: [
        "medical_legal_regulatory_review",
        "regulated_review",
        "product_claims",
      ],
    },
  },
  {
    pattern:
      /\b(finra|wealth management|wealth advisor|financial services?|financial advisor|financial institution|financial brand|bank|banking|advisor|retirement|disclosure|insurance (?:carrier|company|broker|agency|brand))\b/i,
    values: {
      verticals: ["financial_services"],
      productionTypes: ["financial_services_compliance_brand_video"],
      riskFlags: ["finra_compliance", "compliance_review", "approval_chain"],
    },
  },
  {
    pattern:
      /\b(manufacturing|industrial|factory|plant|ppe|lockout|tagout|machinery|operator)\b/i,
    values: {
      verticals: ["manufacturing", "industrial"],
      productionTypes: ["industrial_manufacturing_product_demo_safety_site"],
      riskFlags: ["site_safety", "osha_safety", "technical_review"],
    },
  },
  {
    pattern:
      /\b(university|college|higher ed|student|faculty|campus|enrollment|admissions)\b/i,
    values: {
      verticals: ["higher_ed"],
      productionTypes: ["higher_ed_enrollment_student_story_campaign"],
      riskFlags: ["release_chain", "wcag_accessibility", "approval_chain"],
    },
  },
  {
    pattern:
      /\b(hotel|resort|hospitality|destination|travel tourism|tourism|amenity|food styling)\b/i,
    values: {
      verticals: ["hospitality", "travel_tourism"],
      productionTypes: ["hospitality_destination_still_motion_campaign"],
      riskFlags: ["weather_hold", "drone_permissions", "stills_retouching"],
    },
  },
  {
    pattern:
      /\b(real estate|developer|development|leasing|property|resident|render|amenity)\b/i,
    values: {
      verticals: ["real_estate"],
      productionTypes: ["real_estate_development_amenity_launch"],
      riskFlags: ["drone_permissions", "property_access", "release_chain"],
    },
  },
  {
    pattern:
      /\b(nonprofit|foundation|donor|fundraising|beneficiary|impact story|gala|vulnerable)\b/i,
    values: {
      verticals: ["nonprofit"],
      productionTypes: ["nonprofit_fundraising_impact_campaign"],
      riskFlags: ["release_chain", "budget_pressure", "privacy"],
    },
  },
  {
    // Client-industry signal only. A software/SaaS *client* does not by itself
    // make the job a product-demo launch; do not attach demo claims/approval
    // burden from the industry noun alone ("a software company wants a
    // testimonial" is a testimonial, not a SaaS demo).
    pattern:
      /\b(saas|software company|software platform|software brand|enterprise software|b2b software|enterprise tech)\b/i,
    values: {
      verticals: ["saas", "enterprise_tech"],
    },
  },
  {
    // Actual product-demo / sales-enablement *production* signals.
    pattern:
      /\b(screen capture|product demo|software demo|app demo|saas demo|ui animation|ui walkthrough|sales enablement|demo video)\b/i,
    values: {
      verticals: ["saas", "enterprise_tech"],
      productionTypes: ["saas_product_demo_sales_enablement_launch"],
      platforms: ["web", "sales_enablement"],
      riskFlags: ["product_claims", "approval_chain"],
    },
  },
  {
    pattern:
      /\b(event|conference|summit|keynote|panel|webinar|livestream|venue av)\b/i,
    values: {
      verticals: ["events"],
      productionTypes: ["corporate_event_keynote_webinar_repurpose"],
      riskFlags: ["venue_av_dependency", "rush_turnaround", "release_chain"],
    },
  },
  {
    pattern:
      /\b(monthly media day|media day|recurring content|mechanic shop|tool bag|engine additive|automotive product|product in context|bts stills|reserve asset library)\b/i,
    values: {
      verticals: [
        "automotive_aftermarket",
        "trades",
        "product_marketing",
        "recurring_content",
      ],
      productionTypes: [
        "lightweight_monthly_media_day",
        "product_lifestyle_still_motion_capture",
      ],
      riskFlags: ["scope_creep", "usage_rights", "deliverable_versioning"],
      bidMechanics: [
        "scenario_pricing",
        "add_ons_exclusions",
        "owned_gear_value",
        "role_compression",
      ],
    },
  },
  {
    pattern:
      /\b(podcast-style|podcast style|executive interview|corporate interview|partner interview|c-suite|office headquarters|client handles post|client handled post|two camera interview|seven people|vertical crop)\b/i,
    values: {
      verticals: ["corporate", "professional_services", "agency_support"],
      productionTypes: [
        "lean_branded_corporate_interview_series",
        "corporate_podcast_style_interview_day",
      ],
      riskFlags: [
        "location_access",
        "acoustic_control",
        "schedule_density",
        "client_handled_post",
      ],
      bidMechanics: [
        "labor_equipment_decoupling",
        "production_fee_markup",
        "insurance",
        "contingency",
        "payroll_burden",
      ],
    },
  },
  {
    pattern:
      /\b(rural property|ranch flyover|property flyover|acreage|plot lines|property boundary|survey map|d5|cad overlay|architectural render|render overlay|dual drone|side by side|side-by-side|bogata|faa|part 107)\b/i,
    values: {
      verticals: [
        "nonprofit",
        "real_estate",
        "rural_property",
        "architecture_development",
      ],
      productionTypes: [
        "rural_property_drone_development_flyover",
        "architectural_render_overlay_capture",
      ],
      riskFlags: [
        "faa_drone",
        "weather_hold",
        "remote_access",
        "property_access",
        "terrain_safety",
        "technical_handoff",
        "client_budget_pressure",
      ],
      bidMechanics: [
        "scenario_pricing",
        "contingency",
        "insurance",
        "owned_gear_value",
        "missing_assumptions",
        "budget_floor",
      ],
    },
  },
  {
    pattern:
      /\b(home battery|wall battery|energy storage|durability campaign|durability test|stress test|product stress|tannerite|thermite|flamethrower|firearms|gun range|pyro|pyrotechnic|aicp durability|high-speed camera|high speed camera|ember|phantom)\b/i,
    values: {
      verticals: ["energy_storage", "tech_hardware", "agency_support"],
      productionTypes: [
        "safety_heavy_aicp_durability_campaign",
        "agency_commercial_durability_campaign",
        "product_stress_test_campaign",
        "high_speed_firearms_pyro_production",
      ],
      riskFlags: [
        "safety",
        "pyro",
        "firearms",
        "impact_tests",
        "set_build",
        "high_speed_camera",
        "weather_hold",
        "data_media",
        "location_access",
        "client_budget_pressure",
        "relationship_budget_pressure",
      ],
      bidMechanics: [
        "budget_floor",
        "right_way_vs_reduced_scope",
        "scenario_pricing",
        "labor_equipment_decoupling",
        "owned_gear_value",
        "production_fee_markup",
        "payroll_burden",
        "insurance",
        "contingency",
        "required_line_families",
      ],
      tags: [
        "private_client_field_benchmark",
      ],
    },
  },
  {
    pattern:
      /\b(blinkbid|historical estimate|estimate archive|estimate actual|actual estimate|prior estimate|old quote|past quote|invoice|quick estimate|rate sheet|booking|cancellation|sales tax|signed estimate)\b/i,
    values: {
      productionTypes: [
        "historical_estimate_actual_pattern",
        "invoice_quick_estimate",
      ],
      riskFlags: ["usage_rights", "payment_terms", "cancellation_terms"],
      bidMechanics: [
        "historical_actuals",
        "payment_terms",
        "cancellation_terms",
        "sales_tax",
        "usage_rights",
      ],
      tags: ["blinkbid_estimate_archive", "private_estimate_actuals"],
    },
  },
  {
    pattern:
      /\b(g\/e|g&e|camera package|gear package|lighting grip|lighting\/grip|grip rental|dpgear|owned gear|kit rental)\b/i,
    values: {
      productionTypes: ["camera_ge_lighting_grip_support"],
      bidMechanics: [
        "owned_gear_value",
        "labor_equipment_decoupling",
        "equipment_rate_evidence",
      ],
      tags: ["crew_equipment", "blinkbid_estimate_archive"],
    },
  },
  {
    pattern: /\b(ctv|broadcast|streaming)\b/i,
    values: {
      platforms: ["ctv"],
      bidMechanics: ["usage_rights", "deliverable_matrix"],
    },
  },
  {
    pattern: /\b(youtube shorts|youtube short|yt shorts|shorts)\b/i,
    values: {
      platforms: ["youtube", "youtube_shorts"],
      bidMechanics: ["usage_rights", "deliverable_matrix"],
    },
  },
  {
    pattern: /\b(youtube)\b/i,
    values: {
      platforms: ["youtube"],
      bidMechanics: ["usage_rights", "deliverable_matrix"],
    },
  },
  {
    pattern: /\b(reels?|instagram|meta)\b/i,
    values: {
      platforms: ["meta", "instagram"],
      bidMechanics: ["usage_rights", "deliverable_matrix"],
    },
  },
  {
    pattern: /\b(tiktok)\b/i,
    values: {
      platforms: ["tiktok"],
      bidMechanics: ["usage_rights", "deliverable_matrix"],
    },
  },
  {
    pattern: /\b(linkedin)\b/i,
    values: {
      platforms: ["linkedin"],
      bidMechanics: ["usage_rights", "deliverable_matrix"],
    },
  },
  {
    pattern:
      /\b(cutdowns?|cut downs?|versions?|versioning|aspect ratios?|9:16|1:1|16:9|vertical and horizontal|horizontal and vertical|multi[-\s]?platform|multiple platforms|deliverable matrix)\b/i,
    values: {
      riskFlags: ["platform_versioning"],
      bidMechanics: ["deliverable_matrix"],
    },
  },
  {
    pattern: /\b(paid social|paid media|media buy|ad buy|ads?|advertising)\b/i,
    values: {
      platforms: ["paid_social"],
      riskFlags: ["paid_media_usage"],
      bidMechanics: ["usage_rights", "deliverable_matrix"],
    },
  },
  {
    // Stills as a deliverable line family (retouching/usage), NOT an ecommerce
    // reclassification. "and stills" inside a brand film is a stills line, not a
    // retail-media campaign.
    pattern:
      /\b(still|stills|photo|photography|photo retouch|retouch|retouched|headshots?)\b/i,
    values: {
      riskFlags: ["stills_retouching"],
      bidMechanics: ["required_line_families", "usage_rights"],
    },
  },
  {
    // Real ecommerce / retail-media signals.
    pattern:
      /\b(pdp|product detail page|ecommerce|e-commerce|sku|skus|retail media|amazon|shoppable)\b/i,
    values: {
      verticals: ["ecommerce", "retail_media"],
      platforms: ["retail_media", "ecommerce", "amazon"],
      bidMechanics: ["required_line_families", "usage_rights"],
    },
  },
  {
    // Real fashion-campaign signals only. A normal "wardrobe" department or a
    // bare "models" mention does not make a brand film a fashion still/motion
    // campaign.
    pattern:
      /\b(fashion|lookbook|fashion campaign|fashion shoot|fashion film|model casting|photo-led|photo led|campaign stills|lifestyle stills|apparel|runway)\b/i,
    values: {
      verticals: ["fashion", "stills"],
      productionTypes: ["fashion_still_motion_campaign"],
      riskFlags: ["stills_retouching", "talent_releases", "usage_rights"],
      bidMechanics: ["usage_rights", "required_line_families"],
    },
  },
  {
    pattern: /\b(drone|aerial|fpv|part 107)\b/i,
    values: {
      riskFlags: ["faa_drone", "drone_permissions", "weather_hold"],
      bidMechanics: ["insurance", "contingency"],
    },
  },
  {
    // Captions/subtitles as a deliverable line, not an accessibility-compliance
    // program. Social cutdown captions do not imply WCAG / Section 508 / LMS.
    pattern:
      /\b(caption|captions|subtitle|subtitles|transcript|transcription)\b/i,
    values: {
      bidMechanics: ["required_line_families"],
    },
  },
  {
    // Real accessibility-compliance / LMS-training signals.
    pattern:
      /\b(accessibility|wcag|section 508|ada compliance|screen reader|audio description|lms|e-learning|elearning|training module|scorm)\b/i,
    values: {
      platforms: ["lms"],
      riskFlags: ["wcag_accessibility", "section_508"],
      bidMechanics: ["required_line_families", "missing_assumptions"],
    },
  },
  {
    pattern:
      /\b(budget floor|price floor|pricing floor|minimum budget|walk-away floor|walk away floor|reduced scope|right way|premium option)\b/i,
    values: {
      bidMechanics: [
        "budget_floor",
        "right_way_vs_reduced_scope",
        "scenario_pricing",
        "add_ons_exclusions",
      ],
    },
  },
  {
    pattern:
      /\b(budget|ceiling|do not exceed|not exceed|max budget|maximum budget|budget cap|capped budget|add-on|exclusion|scenario)\b/i,
    values: {
      bidMechanics: ["scenario_pricing", "add_ons_exclusions"],
    },
  },
  {
    pattern: /\b(rate|rates)\b/i,
    values: {
      bidMechanics: ["rate_evidence_needed"],
    },
  },
  {
    pattern: /\b(markup|production fee|overhead)\b/i,
    values: {
      bidMechanics: ["production_fee_markup"],
    },
  },
  {
    pattern: /\b(payroll|fringe|burden)\b/i,
    values: {
      bidMechanics: ["payroll_burden"],
    },
  },
  {
    pattern: /\b(insurance)\b/i,
    values: {
      bidMechanics: ["insurance"],
    },
  },
  {
    pattern: /\b(contingency)\b/i,
    values: {
      bidMechanics: ["contingency"],
    },
  },
  {
    pattern: /\b(owned gear|equipment)\b/i,
    values: {
      bidMechanics: ["owned_gear_value"],
    },
  },
];

function applyNegativeSignals(
  query: string,
  classification: EstimatorBriefClassification,
): EstimatorBriefClassification {
  const next: EstimatorBriefClassification = {
    verticals: [...classification.verticals],
    platforms: [...classification.platforms],
    productionTypes: [...classification.productionTypes],
    riskFlags: [...classification.riskFlags],
    bidMechanics: [...classification.bidMechanics],
    tags: [...classification.tags],
  };

  if (
    /\b(no|without|exclude|excluding|not|zero)\s+(?:paid\s+)?(?:media|social|ads?|advertising|ad buy|media buy)\b/i.test(
      query,
    ) ||
    /\b(organic only|unpaid media|unpaid social)\b/i.test(query)
  ) {
    next.platforms = withoutValues(next.platforms, ["paid_social"]);
    next.riskFlags = withoutValues(next.riskFlags, ["paid_media_usage"]);
  }

  if (
    /\b(no|without|exclude|excluding|not|zero)\s+(?:ctv|broadcast|streaming)\b/i.test(
      query,
    )
  ) {
    next.platforms = withoutValues(next.platforms, ["ctv"]);
  }

  if (
    /\b(no|without|exclude|excluding|not|zero)\s+(?:platform versioning|versioning|versions|cutdowns|cut downs)\b/i.test(
      query,
    ) ||
    /\b(single|one)\s+(?:cut|version|export|reel)\b/i.test(query)
  ) {
    next.riskFlags = withoutValues(next.riskFlags, ["platform_versioning"]);
  }

  if (
    /\b(no|without|exclude|excluding|not|zero)\s+(?:drone|aerial|fpv|part 107)\b/i.test(
      query,
    )
  ) {
    next.productionTypes = withoutValues(next.productionTypes, [
      "rural_property_drone_development_flyover",
    ]);
    next.riskFlags = withoutValues(next.riskFlags, [
      "faa_drone",
      "drone_permissions",
      "weather_hold",
    ]);
    if (!/\binsurance\b/i.test(query)) {
      next.bidMechanics = withoutValues(next.bidMechanics, ["insurance"]);
    }
    if (!/\bcontingency\b/i.test(query)) {
      next.bidMechanics = withoutValues(next.bidMechanics, ["contingency"]);
    }
  }

  if (
    /\b(no|without|exclude|excluding|not|zero)\s+(?:talent|paid talent|actors?|models?)\b/i.test(
      query,
    )
  ) {
    next.riskFlags = withoutValues(next.riskFlags, [
      "talent_releases",
      "release_chain",
    ]);
  }

  if (
    /\b(budget ceiling|do not exceed|not exceed|max budget|maximum budget|budget cap|capped budget|hard cap|ceiling)\b/i.test(
      query,
    )
  ) {
    next.bidMechanics = withoutValues(next.bidMechanics, ["budget_floor"]);
    if (
      !/\b(reduced scope|phased scope|alternate option|alternative option|lower scope|scope reduction)\b/i.test(
        query,
      )
    ) {
      next.bidMechanics = withoutValues(next.bidMechanics, [
        "right_way_vs_reduced_scope",
      ]);
    }
  }

  return {
    verticals: unique(next.verticals),
    platforms: unique(next.platforms),
    productionTypes: unique(next.productionTypes),
    riskFlags: unique(next.riskFlags),
    bidMechanics: unique(next.bidMechanics),
    tags: unique(next.tags),
  };
}

const DOCUMENT_RULES: Array<{
  pattern: RegExp;
  metadata: Partial<EstimatorDocumentMetadata>;
}> = [
  {
    pattern:
      /crew-rates|equipment-rates|post-production-rates|research-.*rates|research-sag|research-camera|research-.*payroll|research-.*insurance/i,
    metadata: {
      sourceClass: "official_rate_reference",
      trustLevel: "high",
      bidMechanics: ["rate_evidence_needed"],
      tags: ["rates", "pricing_reference"],
    },
  },
  {
    pattern: /markup|production-numbers|budget-allocation|hidden-costs/i,
    metadata: {
      sourceClass: "curated_bid_strategy",
      trustLevel: "high",
      bidMechanics: [
        "budget_floor",
        "production_fee_markup",
        "payroll_burden",
        "insurance",
        "contingency",
      ],
      tags: ["financial_mechanics", "bid_defensibility"],
    },
  },
  {
    pattern: /platform|delivery-specs|agency-rfp/i,
    metadata: {
      sourceClass: "curated_research_synthesis",
      trustLevel: "high",
      platforms: [
        "ctv",
        "youtube",
        "youtube_shorts",
        "linkedin",
        "tiktok",
        "meta",
        "instagram",
        "web",
        "paid_social",
      ],
      bidMechanics: ["deliverable_matrix", "usage_rights"],
      tags: ["platform_delivery", "commercial_video"],
    },
  },
  {
    pattern: /corporate-video/i,
    metadata: {
      sourceClass: "curated_research_synthesis",
      trustLevel: "high",
      verticals: ["corporate", "saas", "professional_services", "events"],
      bidMechanics: ["archetype_routing", "missing_assumptions"],
      tags: ["corporate_video", "commercial_video"],
    },
  },
  {
    pattern: /industry-|commercial-brief|commercial-video-kb|regulated/i,
    metadata: {
      sourceClass: "curated_archetype_router",
      trustLevel: "high",
      tags: ["commercial_video", "retrieval_contract", "archetype_router"],
    },
  },
  {
    pattern: /glm-|field-benchmark|private-history/i,
    metadata: {
      sourceClass: "field_intelligence",
      trustLevel: "high",
      bidMechanics: ["budget_floor", "scale_band_selection"],
      tags: ["glm_field_intelligence", "benchmark"],
    },
  },
  {
    pattern: /private-client-field-benchmark/i,
    metadata: {
      sourceClass: "private_client_field_intelligence",
      trustLevel: "high",
      bidMechanics: [
        "budget_floor",
        "scenario_pricing",
        "add_ons_exclusions",
        "missing_assumptions",
      ],
      tags: ["private_client_field_benchmark", "glm_field_intelligence"],
    },
  },
  {
    pattern: /blinkbid-private-estimate-patterns/i,
    metadata: {
      sourceClass: "private_estimate_actuals",
      trustLevel: "high",
      bidMechanics: [
        "historical_actuals",
        "payment_terms",
        "cancellation_terms",
        "sales_tax",
        "usage_rights",
        "owned_gear_value",
        "labor_equipment_decoupling",
        "scenario_pricing",
      ],
      tags: [
        "blinkbid_estimate_archive",
        "private_estimate_actuals",
        "historical_pricing_patterns",
        "glm_field_intelligence",
      ],
    },
  },
  {
    pattern: /production-crew|production-equipment/i,
    metadata: {
      sourceClass: "curated_research_synthesis",
      trustLevel: "high",
      bidMechanics: ["required_line_families", "labor_equipment_decoupling"],
      tags: ["crew_equipment", "production_operations"],
    },
  },
  {
    pattern: /production-comms/i,
    metadata: {
      sourceClass: "curated_research_synthesis",
      trustLevel: "high",
      riskFlags: ["approval_chain", "scope_creep", "change_management"],
      bidMechanics: ["missing_assumptions", "scenario_pricing"],
      tags: ["communication", "producer_operations"],
    },
  },
  {
    pattern: /regional-deep/i,
    metadata: {
      sourceClass: "curated_research_synthesis",
      trustLevel: "medium",
      verticals: ["cross_industry"],
      bidMechanics: ["regional_adjustment", "location_complexity"],
      tags: ["regional_reference", "market_context"],
    },
  },
  {
    pattern: /scope-estimator|brief-signal|scope-multipliers|estimate-line/i,
    metadata: {
      sourceClass: "curated_decision_contract",
      trustLevel: "high",
      bidMechanics: [
        "brief_repair",
        "missing_assumptions",
        "required_line_families",
      ],
      tags: ["scope_estimator", "answer_contract"],
    },
  },
];

const ARCHETYPE_ROUTING_DOCUMENTS = [
  "industry-vertical-archetype-routing-2026",
  "industry-vertical-video-bid-intelligence-2026",
  "commercial-brief-pattern-decision-trees-2026",
  "corporate-video-rfp-archetypes-2026",
  "regulated-and-risk-heavy-video-bid-rules-2026",
];

const PLATFORM_DELIVERABLE_DOCUMENTS = [
  "platform-deliverables-still-motion-2026",
  "agency-rfp-still-motion-scope-patterns-2026",
  "platform-rfp-answer-contract-2026",
  "delivery-specs",
  "research-post-formulas-deliverables",
];

const LABOR_RATE_DOCUMENTS = ["crew-rates", "research-sag-aftra-rates"];

const EQUIPMENT_RATE_DOCUMENTS = [
  "equipment-rates",
  "research-camera-rental-rates",
  "research-lighting-grip-expendables",
  "research-vehicles-generators-insurance",
];

const CREW_EQUIPMENT_STRUCTURE_DOCUMENTS = [
  "crew-equipment-scope-multipliers",
  "production-crew-department-composition-decision-trees",
  "production-crew-union-strategic-math-jurisdictions",
  "production-equipment-camera-lens-package-strategy",
  "production-equipment-lighting-grip-specialty-rigs",
];

const MARKUP_BURDEN_DOCUMENTS = [
  "markup-and-burden",
  "budget-allocation",
  "hidden-costs",
  "research-incentives-payroll",
  "research-locations-permits-studios",
  "research-vehicles-generators-insurance",
  "production-numbers-aicp-budget-mathematics",
  "production-numbers-margin-markup-pricing-architecture",
  "production-numbers-music-talent-licensing-math",
  "production-numbers-specialty-production-economics",
];

const POST_PRICING_DOCUMENTS = [
  "post-production-rates",
  "research-post-formulas-deliverables",
  "delivery-specs",
  "platform-deliverables-still-motion-2026",
];

const SCENARIO_STRATEGY_DOCUMENTS = [
  "industry-rfp-scenario-pricing-playbook-2026",
  "scope-estimator-answer-contract",
  "glm-scope-estimator-failure-repair-playbook",
  "commercial-video-kb-taxonomy-and-retrieval-contract-2026",
  "corporate-video-bid-answer-contract-2026",
  "budget-allocation",
];

const DURABILITY_BENCHMARK_DOCUMENT =
  "private-client-field-benchmark-energy-storage-durability-2026";
const RURAL_DRONE_BENCHMARK_DOCUMENT =
  "private-client-field-benchmark-rural-drone-property-2026";

const FIELD_BENCHMARK_DOCUMENTS = [
  "glm-field-benchmark-scope-estimate-calibration",
  "glm-private-history-aggregate-priors",
  "glm-scope-estimator-failure-repair-playbook",
  "private-client-field-benchmark-monthly-media-day-2026",
  "private-client-field-benchmark-interview-series-2026",
  RURAL_DRONE_BENCHMARK_DOCUMENT,
];

const HISTORICAL_ESTIMATE_ACTUAL_DOCUMENTS = [
  "blinkbid-private-estimate-patterns-2016-2026",
  "private-client-field-benchmark-monthly-media-day-2026",
  "private-client-field-benchmark-interview-series-2026",
  "private-client-field-benchmark-rural-drone-property-2026",
];

const REGIONAL_DEEP_DOCUMENTS = [
  "regional-deep-southwest",
  "regional-deep-southeast",
  "regional-deep-midwest",
  "regional-deep-pacific-northwest",
  "regional-deep-mountain",
  "regional-deep-northeast",
];

function hasAny(values: string[], expected: string[]): boolean {
  return values.some((value) => expected.includes(value));
}

function isDurabilityBenchmarkEligible(
  classification: EstimatorBriefClassification,
): boolean {
  return (
    hasAny(classification.productionTypes, [
      "safety_heavy_aicp_durability_campaign",
      "agency_commercial_durability_campaign",
      "product_stress_test_campaign",
      "high_speed_firearms_pyro_production",
    ]) ||
    hasAny(classification.riskFlags, [
      "safety",
      "pyro",
      "firearms",
      "set_build",
      "high_speed_camera",
      "data_media",
    ]) ||
    hasAny(classification.verticals, ["energy_storage"])
  );
}

function addDurabilityBenchmarkWhenEligible(
  documents: string[],
  classification: EstimatorBriefClassification,
): string[] {
  if (!isDurabilityBenchmarkEligible(classification)) return documents;
  return unique([...documents, DURABILITY_BENCHMARK_DOCUMENT]);
}

function allowedRegionalDeepDocuments(query: string): string[] {
  const allowed: string[] = [];
  const add = (doc: string, pattern: RegExp) => {
    if (pattern.test(query)) allowed.push(doc);
  };

  add(
    "regional-deep-northeast",
    /\b(northeast|boston|philadelphia|pittsburgh|connecticut|providence|maine|vermont|new jersey|new york)\b/i,
  );
  add(
    "regional-deep-midwest",
    /\b(midwest|detroit|minneapolis|indianapolis|kansas city|cleveland|st\.?\s*louis|cincinnati)\b/i,
  );
  add(
    "regional-deep-pacific-northwest",
    /\b(pacific northwest|pnw|seattle|portland)\b/i,
  );
  add(
    "regional-deep-mountain",
    /\b(mountain west|denver|colorado|salt lake|utah|montana)\b/i,
  );
  add(
    "regional-deep-southwest",
    /\b(southwest|phoenix|arizona|san diego|las vegas|nevada|new mexico)\b/i,
  );
  add(
    "regional-deep-southeast",
    /\b(southeast|atlanta|georgia|nashville|tennessee|charlotte|north carolina|miami|florida)\b/i,
  );

  if (
    allowed.length === 0 &&
    !/\b(dfw|dallas|fort worth|local)\b/i.test(query) &&
    /\b(compare all regions|all regional markets|outside dfw|non-dfw)\b/i.test(
      query,
    )
  ) {
    return REGIONAL_DEEP_DOCUMENTS;
  }

  return unique(allowed);
}

function isPostOnlyRetrieval(query: string): boolean {
  return /\b(post[-\s]?only|edit[-\s]?only|editorial[-\s]?only|no[-\s]?shoot|no shoot(?:ing)? days?|zero shoot days?|shoot days?\s*[:=]\s*0|shootdays\s*[:=]\s*0|0 shoot days|no new production|no new capture|existing footage|supplied (?:footage|assets|media)|provided (?:footage|assets|media)|client[-\s]?provided (?:assets|footage|media)|source material already|assets already in hand)\b/i.test(
    query,
  );
}

function hasDroneNegation(query: string): boolean {
  return /\b(no|without|exclude|excluding|not|zero)\s+(?:drone|aerial|fpv|part 107)\b/i.test(
    query,
  );
}

function hasHardBudgetCeiling(query: string): boolean {
  return /\b(budget ceiling|do not exceed|not exceed|max budget|maximum budget|budget cap|capped budget|hard cap|ceiling)\b/i.test(
    query,
  );
}

function hasReducedScopeAsk(query: string): boolean {
  return /\b(reduced scope|phased scope|alternate option|alternative option|lower scope|scope reduction)\b/i.test(
    query,
  );
}

function applyPostOnlyRetrievalProfile(
  buckets: EstimatorRetrievalBucket[],
  query: string,
): EstimatorRetrievalBucket[] {
  if (!isPostOnlyRetrieval(query)) return buckets;
  const disabledBuckets = new Set([
    "vertical_risk",
    "labor_rate_evidence",
    "equipment_rate_evidence",
    "crew_equipment_scope_structure",
    "markup_burden_insurance_contingency",
    "scenario_strategy",
    "historical_estimate_actuals",
    "field_benchmarks",
    "broad_semantic",
  ]);

  return buckets.map((bucket) => {
    if (disabledBuckets.has(bucket.id)) return { ...bucket, topK: 0 };
    if (bucket.id === "platform_deliverables") {
      return {
        ...bucket,
        topK: Math.max(bucket.topK, 6),
        documents: [
          "platform-deliverables-still-motion-2026",
          "delivery-specs",
          "research-post-formulas-deliverables",
        ],
      };
    }
    if (bucket.id === "post_pricing_and_delivery_costs") {
      return {
        ...bucket,
        topK: Math.max(bucket.topK, 4),
        documents: [
          "post-production-rates",
          "research-post-formulas-deliverables",
          "delivery-specs",
          "platform-deliverables-still-motion-2026",
        ],
      };
    }
    return bucket;
  });
}

function applyBudgetCeilingRetrievalProfile(
  buckets: EstimatorRetrievalBucket[],
  query: string,
): EstimatorRetrievalBucket[] {
  if (!hasHardBudgetCeiling(query)) return buckets;
  const disabledBuckets = new Set([
    "scenario_strategy",
    "field_benchmarks",
    "historical_estimate_actuals",
    "broad_semantic",
  ]);

  return buckets.map((bucket) => {
    if (!disabledBuckets.has(bucket.id)) return bucket;
    if (bucket.id === "scenario_strategy" && hasReducedScopeAsk(query)) {
      return bucket;
    }
    return { ...bucket, topK: 0 };
  });
}

function shouldUseScenarioStrategy(
  classification: EstimatorBriefClassification,
): boolean {
  return hasAny(classification.bidMechanics, [
    "budget_floor",
    "right_way_vs_reduced_scope",
    "scenario_pricing",
    "add_ons_exclusions",
  ]);
}

function shouldUseHistoricalActuals(
  classification: EstimatorBriefClassification,
): boolean {
  return (
    hasAny(classification.bidMechanics, ["historical_actuals"]) ||
    isDurabilityBenchmarkEligible(classification)
  );
}

function shouldUseFieldBenchmarks(
  classification: EstimatorBriefClassification,
): boolean {
  return (
    isDurabilityBenchmarkEligible(classification) ||
    hasAny(classification.productionTypes, [
      "lightweight_monthly_media_day",
      "product_lifestyle_still_motion_capture",
      "lean_branded_corporate_interview_series",
      "corporate_podcast_style_interview_day",
      "rural_property_drone_development_flyover",
      "architectural_render_overlay_capture",
    ])
  );
}

function platformQueryHint(platforms: string[]): string {
  const labels: Record<string, string> = {
    ctv: "CTV streaming broadcast master",
    youtube: "YouTube horizontal master",
    youtube_shorts: "YouTube Shorts vertical cutdown",
    tiktok: "TikTok vertical cutdown",
    meta: "Meta social export",
    instagram: "Instagram reel story feed export",
    linkedin: "LinkedIn web export",
    paid_social: "paid social usage media buy",
    retail_media: "retail media",
    ecommerce: "ecommerce PDP",
    amazon: "Amazon retail media",
    web: "web export",
    sales_enablement: "sales enablement",
    lms: "LMS training captions accessibility",
  };
  const platformTerms = platforms
    .map((platform) => labels[platform])
    .filter(Boolean);
  return unique([
    ...platformTerms,
    "deliverable matrix",
    "exports",
    "captions",
    "aspect ratios",
    "usage rights",
    "raw footage",
  ]).join(" ");
}

function mergeMetadata(
  base: Partial<EstimatorDocumentMetadata>,
  override: Partial<EstimatorDocumentMetadata>,
): Partial<EstimatorDocumentMetadata> {
  const merged: Partial<EstimatorDocumentMetadata> = { ...base };
  const scalarKeys = [
    "documentTitle",
    "documentType",
    "retrievalIntent",
    "sourceClass",
    "trustLevel",
    "documentUpdatedAt",
    "metadata",
  ] as const;

  for (const key of scalarKeys) {
    const value = override[key];
    if (value !== null && value !== undefined) {
      Object.assign(merged, { [key]: value });
    }
  }

  return {
    ...merged,
    verticals: unique([
      ...(base.verticals ?? []),
      ...(override.verticals ?? []),
    ]),
    platforms: unique([
      ...(base.platforms ?? []),
      ...(override.platforms ?? []),
    ]),
    productionTypes: unique([
      ...(base.productionTypes ?? []),
      ...(override.productionTypes ?? []),
    ]),
    riskFlags: unique([
      ...(base.riskFlags ?? []),
      ...(override.riskFlags ?? []),
    ]),
    bidMechanics: unique([
      ...(base.bidMechanics ?? []),
      ...(override.bidMechanics ?? []),
    ]),
    tags: unique([...(base.tags ?? []), ...(override.tags ?? [])]),
  };
}

export function inferEstimatorDocumentMetadata(
  filename: string,
  frontmatter: Record<string, unknown>,
  content: string,
): EstimatorDocumentMetadata {
  const docName = normalizeDocName(filename);
  const haystack = `${docName}\n${content.slice(0, 5000)}`;
  let inferred: Partial<EstimatorDocumentMetadata> = {
    documentTitle: asString(frontmatter.title) ?? docName.replace(/-/g, " "),
    documentType: asString(frontmatter.type) ?? "estimator_reference",
    retrievalIntent: asString(frontmatter.retrieval_intent),
    sourceClass: "curated_research_synthesis",
    trustLevel: "medium",
    documentUpdatedAt: asString(frontmatter.updated_at),
    verticals: [],
    platforms: [],
    productionTypes: [],
    riskFlags: [],
    bidMechanics: [],
    tags: [],
  };

  for (const rule of DOCUMENT_RULES) {
    if (rule.pattern.test(docName)) {
      inferred = mergeMetadata(inferred, rule.metadata);
    }
  }

  for (const rule of BRIEF_RULES) {
    if (rule.pattern.test(haystack)) {
      inferred = mergeMetadata(inferred, rule.values);
    }
  }

  const frontmatterMetadata: Partial<EstimatorDocumentMetadata> = {
    documentTitle: asString(frontmatter.title),
    documentType: asString(frontmatter.type),
    retrievalIntent: asString(frontmatter.retrieval_intent),
    sourceClass: asString(frontmatter.source_class),
    trustLevel: asString(frontmatter.trust_level),
    documentUpdatedAt: asString(frontmatter.updated_at),
    verticals: asStringArray(frontmatter.verticals),
    platforms: asStringArray(frontmatter.platforms),
    productionTypes: asStringArray(frontmatter.production_types),
    riskFlags: asStringArray(frontmatter.risk_flags),
    bidMechanics: asStringArray(frontmatter.bid_mechanics),
    tags: asStringArray(frontmatter.tags),
  };
  inferred = mergeMetadata(inferred, frontmatterMetadata);
  const cleaned = applyNegativeSignals(haystack, {
    verticals: inferred.verticals ?? [],
    platforms: inferred.platforms ?? [],
    productionTypes: inferred.productionTypes ?? [],
    riskFlags: inferred.riskFlags ?? [],
    bidMechanics: inferred.bidMechanics ?? [],
    tags: inferred.tags ?? [],
  });
  inferred = {
    ...inferred,
    verticals: cleaned.verticals,
    platforms: cleaned.platforms,
    productionTypes: cleaned.productionTypes,
    riskFlags: cleaned.riskFlags,
    bidMechanics: cleaned.bidMechanics,
    tags: cleaned.tags,
  };

  return {
    documentTitle: inferred.documentTitle ?? null,
    documentType: inferred.documentType ?? null,
    retrievalIntent: inferred.retrievalIntent ?? null,
    sourceClass: inferred.sourceClass ?? null,
    trustLevel: inferred.trustLevel ?? null,
    documentUpdatedAt: inferred.documentUpdatedAt ?? null,
    verticals: inferred.verticals ?? [],
    platforms: inferred.platforms ?? [],
    productionTypes: inferred.productionTypes ?? [],
    riskFlags: inferred.riskFlags ?? [],
    bidMechanics: inferred.bidMechanics ?? [],
    tags: inferred.tags ?? [],
    metadata: frontmatter,
  };
}

export function classifyEstimatorBrief(
  query: string,
): EstimatorBriefClassification {
  let classification: EstimatorBriefClassification = {
    verticals: [],
    platforms: [],
    productionTypes: [],
    riskFlags: [],
    bidMechanics: [
      "missing_assumptions",
      "required_line_families",
      "rate_evidence_needed",
    ],
    tags: ["commercial_video"],
  };

  for (const rule of BRIEF_RULES) {
    if (rule.pattern.test(query)) {
      classification = {
        verticals: unique([
          ...classification.verticals,
          ...(rule.values.verticals ?? []),
        ]),
        platforms: unique([
          ...classification.platforms,
          ...(rule.values.platforms ?? []),
        ]),
        productionTypes: unique([
          ...classification.productionTypes,
          ...(rule.values.productionTypes ?? []),
        ]),
        riskFlags: unique([
          ...classification.riskFlags,
          ...(rule.values.riskFlags ?? []),
        ]),
        bidMechanics: unique([
          ...classification.bidMechanics,
          ...(rule.values.bidMechanics ?? []),
        ]),
        tags: unique([...classification.tags, ...(rule.values.tags ?? [])]),
      };
    }
  }

  if (classification.verticals.length === 0) {
    classification.verticals = ["cross_industry"];
  }

  return applyNegativeSignals(query, classification);
}

export function buildEstimatorRetrievalPlan(
  query: string,
): EstimatorRetrievalPlan {
  const classification = classifyEstimatorBrief(query);
  const allowedRegionalDocuments = allowedRegionalDeepDocuments(query);
  const excludedRegionalDocuments =
    allowedRegionalDocuments.length === REGIONAL_DEEP_DOCUMENTS.length
      ? []
      : REGIONAL_DEEP_DOCUMENTS.filter(
          (document) => !allowedRegionalDocuments.includes(document),
        );
  const defaultExcludedDocuments = isDurabilityBenchmarkEligible(classification)
    ? excludedRegionalDocuments
    : [DURABILITY_BENCHMARK_DOCUMENT, ...excludedRegionalDocuments];
  const droneExcludedDocuments = hasDroneNegation(query)
    ? [RURAL_DRONE_BENCHMARK_DOCUMENT]
    : [];
  const excludedDocuments = unique([
    ...defaultExcludedDocuments,
    ...droneExcludedDocuments,
  ]);
  const defaultExcludedDocumentPrefixes: string[] = [];
  const hasSpecificVertical =
    classification.verticals.length > 0 &&
    !(
      classification.verticals.length === 1 &&
      classification.verticals[0] === "cross_industry"
    );
  const verticalRiskTopK =
    classification.riskFlags.length > 0 ||
    hasSpecificVertical ||
    allowedRegionalDocuments.length > 0
      ? 4
      : 0;
  const markupTopK = hasAny(classification.bidMechanics, [
    "production_fee_markup",
    "payroll_burden",
    "insurance",
    "contingency",
    "budget_floor",
  ])
    ? 8
    : 0;
  const scenarioStrategyTopK = shouldUseScenarioStrategy(classification)
    ? 3
    : 0;
  const historicalActualsTopK = shouldUseHistoricalActuals(classification)
    ? 5
    : 0;
  const fieldBenchmarksTopK = shouldUseFieldBenchmarks(classification) ? 3 : 0;
  const broadSemanticTopK =
    hasSpecificVertical ||
    classification.productionTypes.length > 0 ||
    classification.riskFlags.length > 0 ||
    allowedRegionalDocuments.length > 0
      ? 6
      : 0;
  const markupBidMechanics = unique([
    "production_fee_markup",
    "payroll_burden",
    "insurance",
    "contingency",
    ...(classification.bidMechanics.includes("budget_floor")
      ? ["budget_floor"]
      : []),
  ]);
  const scenarioBidMechanics = unique([
    ...(classification.bidMechanics.includes("budget_floor")
      ? ["budget_floor"]
      : []),
    ...(classification.bidMechanics.includes("right_way_vs_reduced_scope")
      ? ["right_way_vs_reduced_scope"]
      : []),
    "scenario_pricing",
    "add_ons_exclusions",
  ]);
  const buckets: EstimatorRetrievalBucket[] = [
    {
      id: "archetype_routing",
      label: "Archetype routing",
      purpose: "Classify the brief into the most specific production type.",
      topK: 4,
      minSimilarity: 0.18,
      queryHint:
        "brief archetype production type scale band industry vertical RFP pattern scope risk",
      documents: ARCHETYPE_ROUTING_DOCUMENTS,
      excludeDocuments: excludedDocuments,
      excludeDocumentPrefixes: defaultExcludedDocumentPrefixes,
      productionTypes: classification.productionTypes,
    },
    {
      id: "vertical_risk",
      label: "Vertical risk and non-negotiables",
      purpose:
        "Retrieve regulated, safety, access, release, and approval requirements.",
      topK: verticalRiskTopK,
      minSimilarity: 0.18,
      queryHint:
        "compliance approval chain legal review safety non-negotiables permits releases access constraints",
      excludeDocuments: excludedDocuments,
      excludeDocumentPrefixes: defaultExcludedDocumentPrefixes,
      verticals: classification.verticals,
      riskFlags: classification.riskFlags,
    },
    {
      id: "platform_deliverables",
      label: "Platform and deliverable burden",
      purpose:
        "Retrieve platform, still/motion, post, captions, and usage guidance.",
      topK: 4,
      minSimilarity: 0.18,
      queryHint: platformQueryHint(classification.platforms),
      documents: PLATFORM_DELIVERABLE_DOCUMENTS,
      excludeDocuments: excludedDocuments,
      excludeDocumentPrefixes: defaultExcludedDocumentPrefixes,
      platforms: classification.platforms,
      bidMechanics: [
        "deliverable_matrix",
        "usage_rights",
        "required_line_families",
      ],
    },
    {
      id: "labor_rate_evidence",
      label: "Labor rate evidence",
      purpose:
        "Retrieve role rates, crew structure, payroll, and labor assumptions.",
      topK: 3,
      minSimilarity: 0.16,
      queryHint:
        "producer director DP gaffer grip AC sound HMU editor day rate labor crew payroll SAG union role compression",
      documents: LABOR_RATE_DOCUMENTS,
      excludeDocuments: excludedDocuments,
      excludeDocumentPrefixes: defaultExcludedDocumentPrefixes,
      bidMechanics: [
        "rate_evidence_needed",
        "payroll_burden",
        "labor_equipment_decoupling",
      ],
      tags: ["rates", "pricing_reference", "crew_equipment"],
    },
    {
      id: "equipment_rate_evidence",
      label: "Equipment rate evidence",
      purpose:
        "Retrieve owned gear value, subrentals, specialty equipment, and kit fees.",
      topK: 3,
      minSimilarity: 0.16,
      queryHint:
        "owned gear rental value camera package lens lighting grip truck monitor kit fee subrental specialty equipment expendables",
      documents: addDurabilityBenchmarkWhenEligible(
        EQUIPMENT_RATE_DOCUMENTS,
        classification,
      ),
      excludeDocuments: excludedDocuments,
      excludeDocumentPrefixes: defaultExcludedDocumentPrefixes,
      bidMechanics: [
        "rate_evidence_needed",
        "owned_gear_value",
        "labor_equipment_decoupling",
      ],
      tags: ["rates", "pricing_reference", "crew_equipment"],
    },
    {
      id: "crew_equipment_scope_structure",
      label: "Crew and equipment scope structure",
      purpose:
        "Retrieve scale-aware crew footprints, department triggers, and labor/equipment decoupling rules.",
      topK: 4,
      minSimilarity: 0.16,
      queryHint:
        "crew department structure equipment package scale triggers role compression labor equipment decoupling line item families",
      documents: addDurabilityBenchmarkWhenEligible(
        CREW_EQUIPMENT_STRUCTURE_DOCUMENTS,
        classification,
      ),
      excludeDocuments: excludedDocuments,
      excludeDocumentPrefixes: defaultExcludedDocumentPrefixes,
      bidMechanics: ["required_line_families", "labor_equipment_decoupling"],
      tags: ["crew_equipment", "scope_estimator"],
    },
    {
      id: "markup_burden_insurance_contingency",
      label: "Markup, burden, insurance, and contingency",
      purpose:
        "Retrieve production fee, overhead, payroll burden, insurance, contingency, and margin discipline.",
      topK: markupTopK,
      minSimilarity: 0.1,
      queryHint: [
        "markup-and-burden production fee markup overhead payroll burden insurance contingency subrental markup margin defensible line item",
        classification.bidMechanics.includes("budget_floor")
          ? "AICP budget floor"
          : null,
      ]
        .filter(Boolean)
        .join(" "),
      documents: addDurabilityBenchmarkWhenEligible(
        MARKUP_BURDEN_DOCUMENTS,
        classification,
      ),
      excludeDocuments: excludedDocuments,
      excludeDocumentPrefixes: defaultExcludedDocumentPrefixes,
      bidMechanics: markupBidMechanics,
      tags: ["financial_mechanics", "bid_defensibility"],
    },
    {
      id: "post_pricing_and_delivery_costs",
      label: "Post pricing and delivery costs",
      purpose:
        "Retrieve edit, color, sound, motion, revision, export, caption, and delivery cost logic.",
      topK: 3,
      minSimilarity: 0.16,
      queryHint:
        "editing color sound design motion graphics revision rounds captions exports deliverables post percentage versioning platform delivery",
      documents: addDurabilityBenchmarkWhenEligible(
        POST_PRICING_DOCUMENTS,
        classification,
      ),
      excludeDocuments: excludedDocuments,
      excludeDocumentPrefixes: defaultExcludedDocumentPrefixes,
      bidMechanics: ["rate_evidence_needed", "deliverable_matrix"],
    },
    {
      id: "scenario_strategy",
      label: "Scenario and scope-option strategy",
      purpose:
        "Retrieve reduced-scope, add-on, exclusion, and budget constraint logic.",
      topK: scenarioStrategyTopK,
      minSimilarity: 0.16,
      queryHint: [
        "reduced scope premium option add-ons exclusions payment milestones defensible savings non-negotiables",
        classification.bidMechanics.includes("right_way_vs_reduced_scope")
          ? "right way"
          : null,
        classification.bidMechanics.includes("budget_floor")
          ? "budget floor"
          : null,
      ]
        .filter(Boolean)
        .join(" "),
      documents: addDurabilityBenchmarkWhenEligible(
        SCENARIO_STRATEGY_DOCUMENTS,
        classification,
      ),
      excludeDocuments: excludedDocuments,
      excludeDocumentPrefixes: defaultExcludedDocumentPrefixes,
      bidMechanics: scenarioBidMechanics,
    },
    {
      id: "historical_estimate_actuals",
      label: "Historical estimate actuals",
      purpose:
        "Retrieve private BlinkBid and GLM estimate-history patterns as evidence for totals, terms, taxes, usage, cancellation, payment, quick estimates, invoices, and package behavior.",
      topK: historicalActualsTopK,
      minSimilarity: 0.14,
      queryHint:
        "BlinkBid historical estimate actual prior quote invoice quick estimate rate sheet sales tax booking cancellation rights reserved payment terms G/E camera package B-roll commercial production",
      documents: addDurabilityBenchmarkWhenEligible(
        HISTORICAL_ESTIMATE_ACTUAL_DOCUMENTS,
        classification,
      ),
      excludeDocuments: excludedDocuments,
      excludeDocumentPrefixes: defaultExcludedDocumentPrefixes,
      bidMechanics: [
        "historical_actuals",
        "payment_terms",
        "cancellation_terms",
        "sales_tax",
        "usage_rights",
        "owned_gear_value",
        "labor_equipment_decoupling",
      ],
      tags: [
        "blinkbid_estimate_archive",
        "private_estimate_actuals",
        "historical_pricing_patterns",
      ],
    },
    {
      id: "field_benchmarks",
      label: "GLM field benchmarks",
      purpose: "Retrieve GLM field intelligence and actual benchmark lessons.",
      topK: fieldBenchmarksTopK,
      minSimilarity: 0.16,
      queryHint:
        "GLM field intelligence private client benchmark budget floor Joey DFW rates role compression safety",
      documents: addDurabilityBenchmarkWhenEligible(
        FIELD_BENCHMARK_DOCUMENTS,
        classification,
      ),
      excludeDocuments: excludedDocuments,
      excludeDocumentPrefixes: defaultExcludedDocumentPrefixes,
      tags: ["glm_field_intelligence", "benchmark"],
    },
    {
      id: "broad_semantic",
      label: "Broad semantic fallback",
      purpose: "Catch useful context that metadata filters miss.",
      topK: broadSemanticTopK,
      minSimilarity: 0.22,
      excludeDocuments: excludedDocuments,
      excludeDocumentPrefixes: [...defaultExcludedDocumentPrefixes, "cbi/"],
    },
  ];

  const profiledBuckets = applyBudgetCeilingRetrievalProfile(
    applyPostOnlyRetrievalProfile(buckets, query),
    query,
  );
  return { classification, buckets: profiledBuckets };
}

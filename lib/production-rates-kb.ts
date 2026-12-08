/**
 * Project Engine Production Rates Intelligence retrieval module.
 *
 * This is semantic decision support for scope, scenarios, estimates, proposals,
 * mobilization, modern content-capture, vendor quote intake, and margin/risk
 * checks. It complements rate_mentions, which remains the exact line-level
 * source for rate and money claims.
 */
// TENANT-NOTE: This KB is platform-shared (cross-tenant) by design.
// It uses a raw pg.Pool to bypass tenant-scoped Prisma middleware, matching the
// existing vector KB modules. If production-rates content becomes tenant-private,
// switch to prisma and add tenantId scoping before exposing it tenant-wide.
import pg from "pg";
import { assertLocalDevelopmentDatabase } from "./development-database";
import { normalizePostgresConnectionString } from "./postgres-connection";
import { embed } from "ai";
import { clampEmbeddingQuery } from "./embedding-query";
import { logWarn } from "./logger";

let pool: pg.Pool | null = null;

function getPool(): pg.Pool {
  if (!pool) {
    const connectionString =
      process.env.POSTGRES_PRISMA_URL || process.env.POSTGRES_URL;
    if (!connectionString) {
      throw new Error("No POSTGRES_URL found");
    }
    assertLocalDevelopmentDatabase();
    pool = new pg.Pool({
      connectionString: normalizePostgresConnectionString(connectionString),
      ssl: { rejectUnauthorized: false },
      max: 5,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 10000,
    });
  }
  return pool;
}

export const PRODUCTION_RATES_LANES = [
  "modern_content_capture_asset_library",
  "content_day_always_on_economics",
  "vertical_social_shortform",
  "creator_ugc_hybrid_production",
  "performance_creative_variant_systems",
  "event_activation_rapid_turn_content",
  "product_ecommerce_shoppable_media",
  "testimonial_field_case_study_content",
  "podcast_webinar_clip_engine",
  "dam_asset_library_handoff",
  "mobile_native_pro_hybrid_capture",
  "ai_versioning_localization_accessibility",
  "internal_comms_training_content",
  "crew_labor_rates",
  "estimating_budgeting",
  "rental_equipment_rates",
  "vendor_quote_intelligence",
  "post_finishing_rates",
  "rights_talent_usage",
  "legal_insurance_compliance",
  "tax_incentives",
  "client_scope_sales",
  "meeting_transcripts",
  "general_reference",
] as const;

export type ProductionRatesLane = (typeof PRODUCTION_RATES_LANES)[number];

export const PRODUCTION_RATES_PROFILES = [
  "assistant_producer_decision_support",
  "rate_lookup",
  "estimate_sanity_check",
  "modern_content_capture",
  "vendor_quote_intake",
] as const;

export type ProductionRatesProfile = (typeof PRODUCTION_RATES_PROFILES)[number];

export const PRODUCTION_RATES_EVIDENCE_CLASSES = [
  "glm_historical_field_evidence",
  "estimating_budgeting_reference",
  "crew_labor_rate_reference",
  "rental_equipment_rate_reference",
  "client_scope_sales_proposal",
  "post_finishing_deliverables",
  "legal_insurance_compliance_reference",
  "vendor_quote_invoice_control",
  "rights_talent_usage_reference",
  "tax_incentive_regional_finance",
  "general_reference_review_only",
] as const;

export type ProductionRatesEvidenceClass =
  (typeof PRODUCTION_RATES_EVIDENCE_CLASSES)[number];

export interface ProductionRatesChunk {
  id: number;
  chunkId: string;
  docId: string;
  documentName: string;
  documentTitle: string | null;
  docType: string | null;
  lane: ProductionRatesLane | string | null;
  sectionHeader: string | null;
  chunkIndex: number;
  content: string;
  contextualizedText: string | null;
  tokenCount: number;
  sourcePath: string | null;
  citationAnchor: string | null;
  contentSha256: string | null;
  textSha256: string | null;
  priorityPolicyVersion: string | null;
  projectEngineEvidenceClass: ProductionRatesEvidenceClass | string | null;
  projectEnginePriorityRank: number | null;
  projectEngineRetrievalWeight: number | null;
  sourceConfidentiality: string | null;
  clientSafeDefault: boolean;
  sourceCurrentness: string | null;
  sourceUsePosture: string | null;
  priorityReason: string | null;
  tags: string[];
  metadata: Record<string, unknown>;
  similarity: number;
}

export interface ProductionRateMentionEvidence {
  id: number;
  mentionId: string;
  docId: string;
  docType: string | null;
  lane: string | null;
  sourcePath: string | null;
  citationAnchor: string | null;
  lineNo: number | null;
  text: string;
  amounts: unknown[];
}

export interface ProductionRatesSearchOptions {
  topK?: number;
  minSimilarity?: number;
  profile?: ProductionRatesProfile;
  lanes?: ProductionRatesLane[];
  evidenceClasses?: ProductionRatesEvidenceClass[];
  docTypes?: string[];
  sourceConfidentialities?: string[];
  clientSafeOnly?: boolean;
}

export interface ProductionRatesContextOptions
  extends ProductionRatesSearchOptions {
  includeRateMentions?: boolean;
}

interface ProfileConfig {
  preferredLanes: readonly ProductionRatesLane[];
  preferredEvidenceClasses: readonly ProductionRatesEvidenceClass[];
  topK: number;
  includeRateMentions: boolean;
}

const PROFILE_CONFIGS: Record<ProductionRatesProfile, ProfileConfig> = {
  assistant_producer_decision_support: {
    includeRateMentions: true,
    topK: 8,
    preferredEvidenceClasses: [
      "glm_historical_field_evidence",
      "estimating_budgeting_reference",
      "crew_labor_rate_reference",
      "rental_equipment_rate_reference",
      "client_scope_sales_proposal",
      "post_finishing_deliverables",
    ],
    preferredLanes: [
      "modern_content_capture_asset_library",
      "content_day_always_on_economics",
      "vertical_social_shortform",
      "creator_ugc_hybrid_production",
      "performance_creative_variant_systems",
      "estimating_budgeting",
      "crew_labor_rates",
      "rental_equipment_rates",
      "post_finishing_rates",
      "client_scope_sales",
      "vendor_quote_intelligence",
      "legal_insurance_compliance",
      "rights_talent_usage",
      "tax_incentives",
    ],
  },
  rate_lookup: {
    includeRateMentions: true,
    topK: 10,
    preferredEvidenceClasses: [
      "glm_historical_field_evidence",
      "crew_labor_rate_reference",
      "rental_equipment_rate_reference",
      "post_finishing_deliverables",
    ],
    preferredLanes: [
      "crew_labor_rates",
      "rental_equipment_rates",
      "post_finishing_rates",
    ],
  },
  estimate_sanity_check: {
    includeRateMentions: true,
    topK: 12,
    preferredEvidenceClasses: [
      "glm_historical_field_evidence",
      "estimating_budgeting_reference",
      "client_scope_sales_proposal",
      "post_finishing_deliverables",
      "legal_insurance_compliance_reference",
    ],
    preferredLanes: [
      "modern_content_capture_asset_library",
      "content_day_always_on_economics",
      "performance_creative_variant_systems",
      "estimating_budgeting",
      "crew_labor_rates",
      "rental_equipment_rates",
      "client_scope_sales",
      "post_finishing_rates",
      "legal_insurance_compliance",
      "tax_incentives",
      "rights_talent_usage",
    ],
  },
  modern_content_capture: {
    includeRateMentions: true,
    topK: 14,
    preferredEvidenceClasses: [
      "glm_historical_field_evidence",
      "client_scope_sales_proposal",
      "post_finishing_deliverables",
      "estimating_budgeting_reference",
      "rights_talent_usage_reference",
    ],
    preferredLanes: [
      "modern_content_capture_asset_library",
      "content_day_always_on_economics",
      "vertical_social_shortform",
      "creator_ugc_hybrid_production",
      "performance_creative_variant_systems",
      "event_activation_rapid_turn_content",
      "product_ecommerce_shoppable_media",
      "testimonial_field_case_study_content",
      "podcast_webinar_clip_engine",
      "dam_asset_library_handoff",
      "mobile_native_pro_hybrid_capture",
      "ai_versioning_localization_accessibility",
      "internal_comms_training_content",
      "client_scope_sales",
      "post_finishing_rates",
    ],
  },
  vendor_quote_intake: {
    includeRateMentions: true,
    topK: 8,
    preferredEvidenceClasses: [
      "glm_historical_field_evidence",
      "vendor_quote_invoice_control",
      "rental_equipment_rate_reference",
      "legal_insurance_compliance_reference",
    ],
    preferredLanes: [
      "vendor_quote_intelligence",
      "rental_equipment_rates",
      "legal_insurance_compliance",
    ],
  },
};

const PRODUCTION_RATES_CHUNK_SELECT = `
  id,
  chunk_id,
  doc_id,
  document_title,
  doc_type,
  lane,
  section_header,
  chunk_index,
  content,
  contextualized_text,
  token_count,
  source_path,
  citation_anchor,
  content_sha256,
  text_sha256,
  priority_policy_version,
  project_engine_evidence_class,
  project_engine_priority_rank,
  project_engine_retrieval_weight,
  source_confidentiality,
  client_safe_default,
  source_currentness,
  source_use_posture,
  priority_reason,
  tags,
  metadata
`;

function rowToProductionRatesChunk(
  row: Record<string, unknown>,
): ProductionRatesChunk {
  const title =
    typeof row.document_title === "string" && row.document_title.trim()
      ? row.document_title
      : typeof row.source_path === "string"
        ? row.source_path
        : String(row.doc_id);

  return {
    id: Number(row.id),
    chunkId: String(row.chunk_id),
    docId: String(row.doc_id),
    documentName: title,
    documentTitle:
      typeof row.document_title === "string" ? row.document_title : null,
    docType: typeof row.doc_type === "string" ? row.doc_type : null,
    lane: typeof row.lane === "string" ? row.lane : null,
    sectionHeader:
      typeof row.section_header === "string" ? row.section_header : null,
    chunkIndex: Number(row.chunk_index),
    content: String(row.content),
    contextualizedText:
      typeof row.contextualized_text === "string"
        ? row.contextualized_text
        : null,
    tokenCount: Number(row.token_count ?? Math.ceil(String(row.content).length / 4)),
    sourcePath: typeof row.source_path === "string" ? row.source_path : null,
    citationAnchor:
      typeof row.citation_anchor === "string" ? row.citation_anchor : null,
    contentSha256:
      typeof row.content_sha256 === "string" ? row.content_sha256 : null,
    textSha256: typeof row.text_sha256 === "string" ? row.text_sha256 : null,
    priorityPolicyVersion:
      typeof row.priority_policy_version === "string"
        ? row.priority_policy_version
        : null,
    projectEngineEvidenceClass:
      typeof row.project_engine_evidence_class === "string"
        ? row.project_engine_evidence_class
        : null,
    projectEnginePriorityRank:
      row.project_engine_priority_rank == null
        ? null
        : Number(row.project_engine_priority_rank),
    projectEngineRetrievalWeight:
      row.project_engine_retrieval_weight == null
        ? null
        : Number(row.project_engine_retrieval_weight),
    sourceConfidentiality:
      typeof row.source_confidentiality === "string"
        ? row.source_confidentiality
        : null,
    clientSafeDefault: Boolean(row.client_safe_default),
    sourceCurrentness:
      typeof row.source_currentness === "string" ? row.source_currentness : null,
    sourceUsePosture:
      typeof row.source_use_posture === "string" ? row.source_use_posture : null,
    priorityReason:
      typeof row.priority_reason === "string" ? row.priority_reason : null,
    tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
    metadata:
      row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {},
    similarity: parseFloat(String(row.similarity ?? 0)),
  };
}

function buildMetadataFilters(
  options: ProductionRatesSearchOptions,
  params: unknown[],
): string[] {
  const filters: string[] = [];
  const profile = options.profile
    ? PROFILE_CONFIGS[options.profile]
    : undefined;
  const lanes = options.lanes?.length
    ? options.lanes
    : profile?.preferredLanes;
  const evidenceClasses = options.evidenceClasses?.length
    ? options.evidenceClasses
    : undefined;

  if (lanes && lanes.length > 0) {
    params.push(lanes);
    filters.push(`lane = ANY($${params.length}::text[])`);
  }
  if (evidenceClasses && evidenceClasses.length > 0) {
    params.push(evidenceClasses);
    filters.push(`project_engine_evidence_class = ANY($${params.length}::text[])`);
  }
  if (options.docTypes && options.docTypes.length > 0) {
    params.push(options.docTypes);
    filters.push(`doc_type = ANY($${params.length}::text[])`);
  }
  if (
    options.sourceConfidentialities &&
    options.sourceConfidentialities.length > 0
  ) {
    params.push(options.sourceConfidentialities);
    filters.push(`source_confidentiality = ANY($${params.length}::text[])`);
  }
  if (options.clientSafeOnly) {
    filters.push(`client_safe_default = TRUE`);
  }

  return filters;
}

function profileScore(
  chunk: ProductionRatesChunk,
  profile?: ProductionRatesProfile,
  query?: string,
): number {
  const profileConfig = profile ? PROFILE_CONFIGS[profile] : null;
  let score = chunk.similarity;

  const weight = chunk.projectEngineRetrievalWeight ?? 1;
  score *= weight;

  if (chunk.projectEnginePriorityRank != null) {
    score += Math.max(0, 5 - chunk.projectEnginePriorityRank) * 0.08;
  }
  if (
    profileConfig &&
    chunk.lane &&
    profileConfig.preferredLanes.includes(chunk.lane as ProductionRatesLane)
  ) {
    score += 0.12;
  }
  if (
    profileConfig &&
    chunk.projectEngineEvidenceClass &&
    profileConfig.preferredEvidenceClasses.includes(
      chunk.projectEngineEvidenceClass as ProductionRatesEvidenceClass,
    )
  ) {
    score += 0.14;
  }
  if (chunk.projectEngineEvidenceClass === "glm_historical_field_evidence") {
    score += 0.08;
  }
  if (query && chunk.lane) {
    score += queryLaneBoost(query, chunk.lane);
  }

  return score;
}

function queryLaneBoost(query: string, lane: string): number {
  const q = query.toLowerCase();
  let boost = 0;

  if (/\b(?:payroll|burden|markup|production fee|estimate|budget|aicp|contingency)\b/.test(q)) {
    if (lane === "estimating_budgeting") boost += 0.55;
    if (lane === "crew_labor_rates") boost += 0.18;
    if (/\b(?:payroll|burden)\b/.test(q) && lane === "crew_labor_rates") {
      boost += 0.45;
    }
  }
  if (/\b(?:sub-rented|subrented|rental|camera|lighting|equipment)\b/.test(q)) {
    if (lane === "rental_equipment_rates") boost += 0.42;
    if (/\b(?:markup|production fee|estimate|budget)\b/.test(q) && lane === "estimating_budgeting") {
      boost += 0.5;
    }
  }
  if (/\b(?:texas|sb22|incentive|rebate|tax credit)\b/.test(q)) {
    if (lane === "tax_incentives") boost += 0.8;
    if (lane === "estimating_budgeting") boost += 0.18;
  }
  if (/\b(?:usage|licensing|license|talent|rights|permissions|buyout)\b/.test(q)) {
    if (lane === "rights_talent_usage") boost += 0.85;
    if (lane === "legal_insurance_compliance") boost += 0.45;
  }
  if (/\b(?:quote permissions|permissions|release|contract|approval|legal)\b/.test(q)) {
    if (lane === "legal_insurance_compliance") boost += 0.55;
  }
  if (/\b(?:ecommerce|amazon|pdp|product demo|shoppable)\b/.test(q)) {
    if (lane === "product_ecommerce_shoppable_media") boost += 0.95;
    if (lane === "dam_asset_library_handoff") boost += 0.25;
  }
  if (/\b(?:dam|metadata|asset library|handoff|naming convention)\b/.test(q)) {
    if (lane === "dam_asset_library_handoff") boost += 0.7;
    if (lane === "modern_content_capture_asset_library") boost += 0.35;
    if (lane === "product_ecommerce_shoppable_media" && /\b(?:ecommerce|product|shoppable)\b/.test(q)) {
      boost += 0.55;
    }
  }
  if (/\b(?:content capture|content day|evergreen|always-on|asset library)\b/.test(q)) {
    if (lane === "modern_content_capture_asset_library") boost += 0.45;
    if (lane === "content_day_always_on_economics") boost += 0.45;
  }

  return boost;
}

function rankProductionRatesChunks(
  chunks: ProductionRatesChunk[],
  topK: number,
  profile?: ProductionRatesProfile,
  query?: string,
): ProductionRatesChunk[] {
  const seen = new Set<string>();
  const ranked = [...chunks]
    .filter((chunk) => {
      if (seen.has(chunk.chunkId)) return false;
      seen.add(chunk.chunkId);
      return true;
    })
    .sort((a, b) => {
      const delta = profileScore(b, profile, query) - profileScore(a, profile, query);
      if (Math.abs(delta) > 0.0001) return delta;
      return (a.projectEnginePriorityRank ?? 99) - (b.projectEnginePriorityRank ?? 99);
    });

  const maxPerLane = Math.max(3, Math.ceil(topK * 0.6));
  const laneCounts = new Map<string, number>();
  const selected: ProductionRatesChunk[] = [];
  const overflow: ProductionRatesChunk[] = [];

  for (const chunk of ranked) {
    const laneKey = chunk.lane ?? "(unscoped)";
    const laneCount = laneCounts.get(laneKey) ?? 0;
    if (laneCount < maxPerLane) {
      selected.push(chunk);
      laneCounts.set(laneKey, laneCount + 1);
    } else {
      overflow.push(chunk);
    }
    if (selected.length >= topK) break;
  }

  if (selected.length < topK) {
    selected.push(...overflow.slice(0, topK - selected.length));
  }

  return selected.slice(0, topK);
}

function buildKeywordTsQuery(query: string): string {
  const stopWords = new Set([
    "about",
    "after",
    "also",
    "and",
    "are",
    "but",
    "can",
    "for",
    "from",
    "has",
    "have",
    "how",
    "into",
    "our",
    "should",
    "the",
    "this",
    "with",
    "that",
    "their",
    "they",
    "what",
    "will",
    "your",
  ]);
  const importantShortTokens = new Set(["ac", "ai", "dp", "pa", "tv"]);
  const tokens =
    query
      .toLowerCase()
      .match(/[a-z0-9]+/g)
      ?.filter((token) => {
        if (stopWords.has(token)) return false;
        return token.length >= 3 || importantShortTokens.has(token);
      })
      .slice(0, 48) ?? [];

  return [...new Set(tokens)].join(" | ");
}

async function getQueryEmbedding(query: string): Promise<number[]> {
  const clamped = clampEmbeddingQuery(query);
  if (clamped.wasTruncated) {
    logWarn(
      { route: "production-rates-kb:embed" },
      `embedding query truncated from ~${clamped.originalTokenEstimate} to ~${clamped.finalTokenEstimate} tokens`,
    );
  }

  try {
    const result = await embed({
      model: "openai/text-embedding-3-small",
      value: clamped.value,
      abortSignal: AbortSignal.timeout(8000),
    });
    return result.embedding;
  } catch {
    const result = await embed({
      model: "openai/text-embedding-3-small",
      value: clamped.value,
      abortSignal: AbortSignal.timeout(12000),
    });
    return result.embedding;
  }
}

export function inferProductionRatesProfile(
  query: string,
): ProductionRatesProfile {
  const q = query.toLowerCase();

  if (
    /\b(?:day rate|kit fee|crew rate|gaffer|dp|director of photography|1st\s*ac|sound mixer)\b/.test(
      q,
    )
  ) {
    return "rate_lookup";
  }
  if (
    /\b(content capture|content day|asset library|content library|brand asset library|always-on|evergreen|vertical|reels|tiktok|shorts|ugc|creator|influencer|event recap|same-day edit|ecommerce|shoppable|podcast clips|webinar clips|dam|asset tagging)\b/.test(
      q,
    )
  ) {
    return "modern_content_capture";
  }
  if (
    /\b(?:estimate|budget|bid|aicp|scope|overage|contingency|production fee|margin|line item|markup|payroll burden|sub-rented|subrented)\b/.test(
      q,
    )
  ) {
    return "estimate_sanity_check";
  }
  if (
    /\b(day rate|rate|rates|kit fee|crew|gaffer|dp|director of photography|payroll burden|markup|rental)\b/.test(
      q,
    )
  ) {
    return "rate_lookup";
  }
  if (/\b(?:usage|licensing|license|talent|rights|permissions|buyout)\b/.test(q)) {
    return "assistant_producer_decision_support";
  }
  if (
    /\b(quote|invoice|vendor|purchase order|direct pay|acceptance blocker)\b/.test(
      q,
    )
  ) {
    return "vendor_quote_intake";
  }

  return "assistant_producer_decision_support";
}

export async function getProductionRatesChunks(
  query: string,
  options: ProductionRatesSearchOptions = {},
): Promise<ProductionRatesChunk[]> {
  const profile = options.profile ?? inferProductionRatesProfile(query);
  const profileConfig = PROFILE_CONFIGS[profile];
  const topK = options.topK ?? profileConfig.topK;
  const minSimilarity = options.minSimilarity ?? 0.25;

  let embedding: number[] | null = null;
  try {
    embedding = await getQueryEmbedding(query);
  } catch (e) {
    logWarn(
      { route: "production-rates-kb:embed" },
      `embedding unavailable; falling back to keyword-only retrieval: ${(e as Error).message}`,
    );
  }

  const [vectorChunks, keywordChunks] = await Promise.all([
    embedding
      ? getVectorChunks(query, embedding, { ...options, profile, topK: topK * 2, minSimilarity })
      : Promise.resolve([]),
    getKeywordChunks(query, topK * 2, { ...options, profile }),
  ]);

  if (keywordChunks.length === 0) {
    return rankProductionRatesChunks(vectorChunks, topK, profile, query);
  }

  return rankProductionRatesChunks(
    mergeWithRRF(vectorChunks, keywordChunks, topK * 2),
    topK,
    profile,
    query,
  );
}

async function getVectorChunks(
  _query: string,
  embedding: number[],
  options: ProductionRatesSearchOptions & { topK: number; minSimilarity: number },
): Promise<ProductionRatesChunk[]> {
  const vectorStr = `[${embedding.join(",")}]`;
  const db = getPool();
  const params: unknown[] = [
    vectorStr,
    Math.max(15, options.topK),
    options.minSimilarity,
  ];
  const filters = buildMetadataFilters(options, params);
  const where = [
    `embedding IS NOT NULL`,
    `1 - (embedding <=> $1::vector) >= $3`,
    ...filters,
  ].join(" AND ");
  const sql = `SELECT
      ${PRODUCTION_RATES_CHUNK_SELECT},
      1 - (embedding <=> $1::vector) AS similarity
    FROM production_rates_chunks
    WHERE ${where}
    ORDER BY embedding <=> $1::vector
    LIMIT $2`;

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ivfflat.probes = 10");
    const result = await client.query(sql, params);
    await client.query("COMMIT");
    return result.rows.map(rowToProductionRatesChunk);
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

async function getKeywordChunks(
  query: string,
  topK: number,
  options: ProductionRatesSearchOptions = {},
): Promise<ProductionRatesChunk[]> {
  const keywordQuery = buildKeywordTsQuery(query);
  if (!keywordQuery) return [];

  const db = getPool();
  const params: unknown[] = [keywordQuery, topK];
  const filters = buildMetadataFilters(options, params);
  const where = [`search_vector @@ to_tsquery('english', $1)`, ...filters].join(
    " AND ",
  );

  const result = await db.query(
    `SELECT
      ${PRODUCTION_RATES_CHUNK_SELECT},
      ts_rank(search_vector, to_tsquery('english', $1)) AS similarity
    FROM production_rates_chunks
    WHERE ${where}
    ORDER BY ts_rank(search_vector, to_tsquery('english', $1)) DESC
    LIMIT $2`,
    params,
  );

  return result.rows.map(rowToProductionRatesChunk);
}

function mergeWithRRF(
  vectorResults: ProductionRatesChunk[],
  keywordResults: ProductionRatesChunk[],
  topK: number,
): ProductionRatesChunk[] {
  const k = 60;
  const scores = new Map<string, { score: number; chunk: ProductionRatesChunk }>();

  for (let i = 0; i < vectorResults.length; i++) {
    const chunk = vectorResults[i];
    scores.set(chunk.chunkId, { score: 1 / (k + i), chunk });
  }

  for (let i = 0; i < keywordResults.length; i++) {
    const chunk = keywordResults[i];
    const existing = scores.get(chunk.chunkId);
    if (existing) {
      existing.score += 1 / (k + i);
    } else {
      scores.set(chunk.chunkId, { score: 1 / (k + i), chunk });
    }
  }

  return Array.from(scores.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((entry) => ({
      ...entry.chunk,
      similarity: entry.score,
    }));
}

async function getRateMentionEvidenceForChunks(
  query: string,
  chunks: ProductionRatesChunk[],
  limit = 16,
): Promise<ProductionRateMentionEvidence[]> {
  const docIds = [...new Set(chunks.map((chunk) => chunk.docId))].slice(0, 16);
  if (docIds.length === 0) return [];

  const keywordQuery = buildKeywordTsQuery(query);
  const db = getPool();
  const params: unknown[] = [docIds, limit];
  const where = [`doc_id = ANY($1::text[])`];
  let order = `ORDER BY COALESCE(jsonb_array_length(amounts), 0) DESC, line_no ASC`;
  let selectRank = `0::float AS rank`;
  if (keywordQuery) {
    params.push(keywordQuery);
    where.push(
      `(search_vector @@ to_tsquery('english', $3) OR COALESCE(jsonb_array_length(amounts), 0) > 0)`,
    );
    selectRank = `ts_rank(search_vector, to_tsquery('english', $3)) AS rank`;
    order = `ORDER BY rank DESC, COALESCE(jsonb_array_length(amounts), 0) DESC, line_no ASC`;
  } else {
    where.push(`COALESCE(jsonb_array_length(amounts), 0) > 0`);
  }

  const result = await db.query(
    `SELECT id, mention_id, doc_id, doc_type, lane, source_path,
            citation_anchor, line_no, text, amounts, ${selectRank}
     FROM rate_mentions
     WHERE ${where.join(" AND ")}
     ${order}
     LIMIT $2`,
    params,
  );

  return result.rows.map((row) => ({
    id: Number(row.id),
    mentionId: row.mention_id,
    docId: row.doc_id,
    docType: row.doc_type,
    lane: row.lane,
    sourcePath: row.source_path,
    citationAnchor: row.citation_anchor,
    lineNo: row.line_no,
    text: row.text,
    amounts: row.amounts ?? [],
  }));
}

function formatChunkMetadata(chunk: ProductionRatesChunk): string {
  return [
    chunk.lane ? `lane=${chunk.lane}` : null,
    chunk.projectEngineEvidenceClass
      ? `evidence=${chunk.projectEngineEvidenceClass}`
      : null,
    chunk.projectEnginePriorityRank != null
      ? `priority_rank=${chunk.projectEnginePriorityRank}`
      : null,
    chunk.sourceConfidentiality
      ? `source_confidentiality=${chunk.sourceConfidentiality}`
      : null,
    `client_safe_default=${chunk.clientSafeDefault ? "true" : "false"}`,
    chunk.citationAnchor ? `citation=${chunk.citationAnchor}` : null,
  ]
    .filter(Boolean)
    .join("; ");
}

export async function getProductionRatesContext(
  query: string,
  maxChars = 5000,
  options: ProductionRatesContextOptions = {},
): Promise<string> {
  const profile = options.profile ?? inferProductionRatesProfile(query);
  const chunks = await getProductionRatesChunks(query, { ...options, profile });
  const includeRateMentions =
    options.includeRateMentions ?? PROFILE_CONFIGS[profile].includeRateMentions;
  const mentions = includeRateMentions
    ? await getRateMentionEvidenceForChunks(query, chunks)
    : [];
  const mentionsByDoc = new Map<string, ProductionRateMentionEvidence[]>();
  for (const mention of mentions) {
    const existing = mentionsByDoc.get(mention.docId) ?? [];
    if (existing.length < 3) {
      existing.push(mention);
      mentionsByDoc.set(mention.docId, existing);
    }
  }

  const parts: string[] = [
    `Project Engine production-rates profile: ${profile}`,
    "Use live GLM admin/project/estimate data above this static KB for current truth.",
    "Private/internal evidence may calibrate producer thinking but should not be quoted to clients unless rewritten safely.",
  ];
  let total = parts.join("\n").length;
  let currentDoc = "";

  for (const chunk of chunks) {
    if (chunk.documentName !== currentDoc) {
      currentDoc = chunk.documentName;
      const header = `\n--- From: ${currentDoc.replace(/-/g, " ")} ---\n`;
      if (total + header.length > maxChars) break;
      parts.push(header);
      total += header.length;
    }
    const metadata = `[${formatChunkMetadata(chunk)}]`;
    const section = chunk.sectionHeader ? `\n### ${chunk.sectionHeader}\n` : "\n";
    const body = `${section}${metadata}\n${chunk.content}`;
    if (total + body.length > maxChars) {
      const remaining = maxChars - total;
      if (remaining > 240) {
        parts.push(body.slice(0, remaining) + "...");
      }
      break;
    }
    parts.push(body);
    total += body.length;

    const docMentions = mentionsByDoc.get(chunk.docId) ?? [];
    if (docMentions.length > 0) {
      const mentionBlock = [
        "\nRate evidence from same source:",
        ...docMentions.map((mention) => {
          const amountTag =
            Array.isArray(mention.amounts) && mention.amounts.length > 0
              ? ` amounts=${JSON.stringify(mention.amounts)}`
              : "";
          return `- ${mention.citationAnchor ?? mention.sourcePath ?? mention.mentionId}: ${mention.text}${amountTag}`;
        }),
      ].join("\n");
      if (total + mentionBlock.length <= maxChars) {
        parts.push(mentionBlock);
        total += mentionBlock.length;
      }
    }
  }

  return parts.join("\n").trim();
}

export interface ProductionRatesGraphEdge {
  edgeKey: string;
  fromNodeKey: string;
  toNodeKey: string;
  edgeType: string;
  sourceTable: string | null;
  sourceId: string | null;
  metadata: Record<string, unknown>;
}

export interface ProductionRatesGraphNode {
  nodeKey: string;
  nodeType: string;
  label: string | null;
  metadata: Record<string, unknown>;
}

export interface ProductionRatesGraphExpansion {
  seedNodeKeys: string[];
  nodes: ProductionRatesGraphNode[];
  edges: ProductionRatesGraphEdge[];
}

export interface ProductionRatesGraphExpansionOptions {
  docIds?: string[];
  chunkIds?: string[];
  lanes?: ProductionRatesLane[];
  evidenceClasses?: ProductionRatesEvidenceClass[];
  profiles?: ProductionRatesProfile[];
  depth?: number;
  limit?: number;
}

function graphSeedKeys(
  options: ProductionRatesGraphExpansionOptions,
): string[] {
  return [
    ...(options.docIds ?? []).map((id) => `production_rates:document:${id}`),
    ...(options.chunkIds ?? []).map((id) => `production_rates:chunk:${id}`),
    ...(options.lanes ?? []).map((lane) => `production_rates:lane:${lane}`),
    ...(options.evidenceClasses ?? []).map(
      (evidenceClass) => `production_rates:evidence_class:${evidenceClass}`,
    ),
    ...(options.profiles ?? []).map(
      (profile) => `production_rates:retrieval_profile:${profile}`,
    ),
  ];
}

export async function expandProductionRatesGraph(
  options: ProductionRatesGraphExpansionOptions,
): Promise<ProductionRatesGraphExpansion> {
  const seeds = graphSeedKeys(options);
  if (seeds.length === 0) {
    return { seedNodeKeys: [], nodes: [], edges: [] };
  }

  const depth = Math.max(1, Math.min(options.depth ?? 1, 3));
  const limit = Math.max(1, Math.min(options.limit ?? 80, 300));
  const db = getPool();
  const edgeMap = new Map<string, ProductionRatesGraphEdge>();
  const frontier = new Set(seeds);
  const visited = new Set<string>();

  for (let i = 0; i < depth; i++) {
    const active = [...frontier].filter((key) => !visited.has(key));
    if (active.length === 0 || edgeMap.size >= limit) break;
    active.forEach((key) => visited.add(key));
    frontier.clear();

    const result = await db.query(
      `SELECT edge_key, from_node_key, to_node_key, edge_type,
              source_table, source_id, metadata
       FROM intelligence_graph_edges
       WHERE from_node_key = ANY($1::text[])
          OR to_node_key = ANY($1::text[])
       ORDER BY id ASC
       LIMIT $2`,
      [active, limit - edgeMap.size],
    );

    for (const row of result.rows) {
      if (!edgeMap.has(row.edge_key)) {
        edgeMap.set(row.edge_key, {
          edgeKey: row.edge_key,
          fromNodeKey: row.from_node_key,
          toNodeKey: row.to_node_key,
          edgeType: row.edge_type,
          sourceTable: row.source_table,
          sourceId: row.source_id,
          metadata:
            row.metadata && typeof row.metadata === "object"
              ? row.metadata
              : {},
        });
      }
      if (!visited.has(row.from_node_key)) frontier.add(row.from_node_key);
      if (!visited.has(row.to_node_key)) frontier.add(row.to_node_key);
    }
  }

  const nodeKeys = [
    ...new Set([
      ...seeds,
      ...Array.from(edgeMap.values()).flatMap((edge) => [
        edge.fromNodeKey,
        edge.toNodeKey,
      ]),
    ]),
  ];

  const nodesResult = await db.query(
    `SELECT node_key, node_type, label, metadata
     FROM intelligence_graph_nodes
     WHERE node_key = ANY($1::text[])
     ORDER BY node_type ASC, label ASC`,
    [nodeKeys],
  );

  const nodes = nodesResult.rows.map((row) => ({
    nodeKey: row.node_key,
    nodeType: row.node_type,
    label: row.label,
    metadata:
      row.metadata && typeof row.metadata === "object" ? row.metadata : {},
  }));

  return {
    seedNodeKeys: seeds,
    nodes,
    edges: [...edgeMap.values()],
  };
}

export async function getProductionRatesStats(): Promise<{
  totalChunks: number;
  chunksByLane: Record<string, number>;
  chunksByEvidenceClass: Record<string, number>;
  graphNodes: number;
  graphEdges: number;
}> {
  const db = getPool();
  const [totals, lanes, evidenceClasses, graphNodes, graphEdges] =
    await Promise.all([
      db.query(`SELECT COUNT(*)::int AS total_chunks FROM production_rates_chunks`),
      db.query(`
        SELECT lane, COUNT(*)::int AS n
        FROM production_rates_chunks
        GROUP BY lane
        ORDER BY n DESC
      `),
      db.query(`
        SELECT project_engine_evidence_class, COUNT(*)::int AS n
        FROM production_rates_chunks
        GROUP BY project_engine_evidence_class
        ORDER BY n DESC
      `),
      db.query(`
        SELECT COUNT(*)::int AS n
        FROM intelligence_graph_nodes
        WHERE node_key LIKE 'production_rates:%'
      `),
      db.query(`
        SELECT COUNT(*)::int AS n
        FROM intelligence_graph_edges
        WHERE metadata->>'kb_lane' = 'production_rates'
      `),
    ]);

  const chunksByLane: Record<string, number> = {};
  for (const row of lanes.rows) {
    chunksByLane[row.lane ?? "(unscoped)"] = Number(row.n);
  }
  const chunksByEvidenceClass: Record<string, number> = {};
  for (const row of evidenceClasses.rows) {
    chunksByEvidenceClass[row.project_engine_evidence_class ?? "(unscoped)"] =
      Number(row.n);
  }

  return {
    totalChunks: Number(totals.rows[0]?.total_chunks ?? 0),
    chunksByLane,
    chunksByEvidenceClass,
    graphNodes: Number(graphNodes.rows[0]?.n ?? 0),
    graphEdges: Number(graphEdges.rows[0]?.n ?? 0),
  };
}

/**
 * Estimator Knowledge Base retrieval module.
 * Handles vector similarity search against the estimator chunks in Neon pgvector.
 */
// TENANT-NOTE: This KB is platform-shared (cross-tenant) by design.
// It uses a raw pg.Pool to bypass the tenant-scoping Prisma extension.
// If KB content ever becomes tenant-private, switch to prisma client and add
// tenantId scoping. See lib/prisma.ts for the extension and
// reference_kb_ecosystem_state_2026_05.md memory for the table snapshot.
import pg from "pg";
import { embed } from "ai";
import { assertLocalDevelopmentDatabase } from "./development-database";
import {
  buildEstimatorRetrievalPlan,
  type EstimatorRetrievalBucket,
  type EstimatorRetrievalPlan,
} from "./estimator-kb-taxonomy";
import type { Taxonomy } from "./estimator-taxonomy";
import { classifyQueryWithJev, rerankWithJev } from "./jev-retrieval";
import {
  applyBoost,
  applyProvenanceWeight,
  type CandidateChunk,
} from "./estimator-boost";
import { logWarn } from "./logger";

const TAXONOMY_BOOST_ON = process.env.ESTIMATOR_TAXONOMY_BOOST === "true";
const BOOST_ALPHA = Number(process.env.ESTIMATOR_TAXONOMY_BOOST_ALPHA ?? 0.4);
// Reranker requires boost (it reasons over the classifier's predicted taxonomy).
const RERANKER_ON =
  TAXONOMY_BOOST_ON && process.env.ESTIMATOR_TAXONOMY_RERANKER === "true";

let pool: pg.Pool | null = null;

function getPool(): pg.Pool {
  if (!pool) {
    const connectionString =
      process.env.POSTGRES_PRISMA_URL ||
      process.env.POSTGRES_URL ||
      process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("No POSTGRES_URL found");
    }
    assertLocalDevelopmentDatabase();
    // Production (Neon) requires SSL; local Postgres has none. Keep prod
    // behavior identical, relax only for localhost.
    const isLocal = /(@|\/\/)(localhost|127\.0\.0\.1)/.test(connectionString);
    pool = new pg.Pool({
      connectionString,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 5,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 10000,
    });
  }
  return pool;
}

export interface EstimatorChunk {
  id: number;
  documentName: string;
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
  sectionHeader: string | null;
  content: string;
  tokenCount: number;
  similarity: number;
  taxonomy?: Taxonomy;
}

export interface GetEstimatorChunksOptions {
  topK?: number;
  minSimilarity?: number;
  documents?: string[];
  documentTypes?: string[];
  sourceClasses?: string[];
  trustLevels?: string[];
  excludeDocuments?: string[];
  excludeDocumentPrefixes?: string[];
  includeCbi?: boolean;
  verticals?: string[];
  platforms?: string[];
  productionTypes?: string[];
  riskFlags?: string[];
  bidMechanics?: string[];
  tags?: string[];
}

export interface EstimatorIntelligenceBucketResult {
  bucket: EstimatorRetrievalBucket;
  chunks: EstimatorChunk[];
}

export interface EstimatorIntelligencePack {
  plan: EstimatorRetrievalPlan;
  bucketResults: EstimatorIntelligenceBucketResult[];
  chunks: EstimatorChunk[];
  compactText: string;
}

const ESTIMATOR_CHUNK_SELECT = `
  id,
  document_name,
  document_title,
  document_type,
  retrieval_intent,
  source_class,
  trust_level,
  document_updated_at,
  verticals,
  platforms,
  production_types,
  risk_flags,
  bid_mechanics,
  tags,
  section_header,
  content,
  token_count,
  taxonomy
`;

function rowToEstimatorChunk(row: Record<string, unknown>): EstimatorChunk {
  return {
    id: Number(row.id),
    documentName: String(row.document_name),
    documentTitle: typeof row.document_title === "string" ? row.document_title : null,
    documentType: typeof row.document_type === "string" ? row.document_type : null,
    retrievalIntent:
      typeof row.retrieval_intent === "string" ? row.retrieval_intent : null,
    sourceClass: typeof row.source_class === "string" ? row.source_class : null,
    trustLevel: typeof row.trust_level === "string" ? row.trust_level : null,
    documentUpdatedAt:
      typeof row.document_updated_at === "string" ? row.document_updated_at : null,
    verticals: Array.isArray(row.verticals) ? (row.verticals as string[]) : [],
    platforms: Array.isArray(row.platforms) ? (row.platforms as string[]) : [],
    productionTypes: Array.isArray(row.production_types)
      ? (row.production_types as string[])
      : [],
    riskFlags: Array.isArray(row.risk_flags) ? (row.risk_flags as string[]) : [],
    bidMechanics: Array.isArray(row.bid_mechanics)
      ? (row.bid_mechanics as string[])
      : [],
    tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
    sectionHeader:
      typeof row.section_header === "string" ? row.section_header : null,
    content: String(row.content),
    tokenCount: Number(row.token_count),
    similarity: parseFloat(String(row.similarity)),
    taxonomy:
      row.taxonomy && typeof row.taxonomy === "object"
        ? (row.taxonomy as Taxonomy)
        : {},
  };
}

function buildMetadataFilters(
  options: GetEstimatorChunksOptions,
  params: (string | number | string[])[]
): string[] {
  const filters: string[] = [];
  const addArrayFilter = (column: string, values: string[] | undefined) => {
    if (!values || values.length === 0) return;
    params.push(values);
    filters.push(`${column} && $${params.length}::text[]`);
  };

  if (options.documents && options.documents.length > 0) {
    params.push(options.documents);
    filters.push(`document_name = ANY($${params.length}::text[])`);
  }
  if (options.excludeDocuments && options.excludeDocuments.length > 0) {
    params.push(options.excludeDocuments);
    filters.push(`NOT (document_name = ANY($${params.length}::text[]))`);
  }
  if (options.excludeDocumentPrefixes && options.excludeDocumentPrefixes.length > 0) {
    params.push(options.excludeDocumentPrefixes.map((prefix) => `${prefix}%`));
    filters.push(`document_name NOT LIKE ALL($${params.length}::text[])`);
  }
  if (!options.includeCbi) {
    filters.push(`document_name NOT LIKE 'cbi/%'`);
  }
  if (options.documentTypes && options.documentTypes.length > 0) {
    params.push(options.documentTypes);
    filters.push(`document_type = ANY($${params.length}::text[])`);
  }
  if (options.sourceClasses && options.sourceClasses.length > 0) {
    params.push(options.sourceClasses);
    filters.push(`source_class = ANY($${params.length}::text[])`);
  }
  if (options.trustLevels && options.trustLevels.length > 0) {
    params.push(options.trustLevels);
    filters.push(`trust_level = ANY($${params.length}::text[])`);
  }
  addArrayFilter("verticals", options.verticals);
  addArrayFilter("platforms", options.platforms);
  addArrayFilter("production_types", options.productionTypes);
  addArrayFilter("risk_flags", options.riskFlags);
  addArrayFilter("bid_mechanics", options.bidMechanics);
  addArrayFilter("tags", options.tags);

  return filters;
}

/**
 * Retrieve the most relevant estimator chunks using hybrid search.
 * Combines vector similarity (semantic) with full-text keyword (exact match)
 * using Reciprocal Rank Fusion for final ranking.
 *
 * @param query - The search query to embed and match against
 * @param options.topK - Maximum number of results to return (default 10)
 * @param options.minSimilarity - Minimum similarity threshold for vector search (default 0.3)
 * @param options.documents - Optional filter by document name(s)
 */
export async function getEstimatorChunks(
  query: string,
  options: GetEstimatorChunksOptions = {}
): Promise<EstimatorChunk[]> {
  const directPlan = buildEstimatorRetrievalPlan(query);
  const retrievalQuery = sanitizeRetrievalQuery(query, directPlan);
  const embedding = await getQueryEmbedding(retrievalQuery);
  // When boost is on, oversample candidates so the boost layer has reorder
  // headroom. When off, provenance reorders the requested candidate set.
  const { topK = 10, ...rest } = options;
  const effectiveTopK = TAXONOMY_BOOST_ON ? topK * 2 : topK;

  // Classifier failure (LLM 5xx, parse error, etc.) must degrade to
  // no-boost retrieval rather than crash the whole pipeline. Catch the
  // rejection here and treat as null prediction.
  const classifierPromise = TAXONOMY_BOOST_ON
    ? classifyQueryWithJev(retrievalQuery).catch((e) => {
        logWarn(
          { route: 'estimator-kb:classifyQuery' },
          `classifier failed: ${(e as Error).message}; falling back to no-boost`,
        );
        return null;
      })
    : Promise.resolve(null);

  const [candidates, predicted] = await Promise.all([
    getEstimatorChunksForEmbedding(retrievalQuery, embedding, {
      ...rest,
      topK: effectiveTopK,
    }),
    classifierPromise,
  ]);

  if (!TAXONOMY_BOOST_ON || !predicted) {
    const provenanceInput: CandidateChunk[] = candidates.map((c) => ({
      id: String(c.id),
      score: c.similarity,
      taxonomy: c.taxonomy ?? {},
      sourceClass: c.sourceClass,
      documentType: c.documentType,
    }));
    const weighted = applyProvenanceWeight(provenanceInput);
    const byId = new Map(candidates.map((c) => [String(c.id), c]));

    return weighted
      .map((b) => {
        const original = byId.get(b.id);
        if (!original) throw new Error(`Provenance layer lost chunk id ${b.id}`);
        return { ...original, similarity: b.score };
      })
      .slice(0, topK);
  }

  const boostInput: CandidateChunk[] = candidates.map((c) => ({
    id: String(c.id),
    score: c.similarity,
    taxonomy: c.taxonomy ?? {},
    sourceClass: c.sourceClass,
    documentType: c.documentType,
  }));
  const boosted = applyProvenanceWeight(
    applyBoost(boostInput, predicted, BOOST_ALPHA),
  );
  const byId = new Map(candidates.map((c) => [String(c.id), c]));

  // JEV rates each of the top-10 boosted candidates for relevance and keeps
  // the best 5 (this was an Opus call). JEV unavailable degrades to boost order.
  if (RERANKER_ON) {
    const top10 = boosted.slice(0, 10);
    const rerankCandidates = top10
      .map((b) => {
        const orig = byId.get(b.id);
        return orig ? { id: b.id, snippet: orig.content.slice(0, 240) } : null;
      })
      .filter((c): c is { id: string; snippet: string } => c !== null);

    try {
      const rerankIds = await rerankWithJev(query, predicted, rerankCandidates);
      if (!rerankIds) throw new Error("JEV reranker unavailable");
      return rerankIds
        .map((id) => {
          const orig = byId.get(id);
          if (!orig) return null;
          const boostedScore = boosted.find((b) => b.id === id)?.score ?? orig.similarity;
          return { ...orig, similarity: boostedScore };
        })
        .filter((c): c is EstimatorChunk => c !== null);
    } catch (e) {
      logWarn(
        { route: 'estimator-kb:rerank' },
        `reranker failed: ${(e as Error).message}; falling back to boost order`,
      );
      // fall through to boost-only result
    }
  }

  return boosted.slice(0, topK).map((b) => {
    const original = byId.get(b.id);
    if (!original) throw new Error(`Boost layer lost chunk id ${b.id}`);
    return { ...original, similarity: b.score };
  });
}

async function getQueryEmbedding(query: string): Promise<number[]> {
  // Generate embedding for the query with retry on timeout.
  // First attempt: 8s timeout. Retry: 12s timeout. Prevents a single
  // transient slowdown from silently skipping the entire knowledge base.
  try {
    const result = await embed({
      model: "openai/text-embedding-3-small",
      value: query,
      abortSignal: AbortSignal.timeout(8000),
    });
    return result.embedding;
  } catch {
    const result = await embed({
      model: "openai/text-embedding-3-small",
      value: query,
      abortSignal: AbortSignal.timeout(12000),
    });
    return result.embedding;
  }
}

async function getEstimatorChunksForEmbedding(
  query: string,
  embedding: number[],
  options: GetEstimatorChunksOptions = {}
): Promise<EstimatorChunk[]> {
  const { topK = 10, minSimilarity = 0.3 } = options;

  const vectorStr = `[${embedding.join(",")}]`;
  const db = getPool();

  // Vector search
  const vectorParams: (string | number | string[])[] = [
    vectorStr,
    Math.max(15, topK * 2),
    minSimilarity,
  ];
  const vectorFilters = buildMetadataFilters(options, vectorParams);
  const vectorWhere = [
    `1 - (embedding <=> $1::vector) >= $3`,
    ...vectorFilters,
  ].join(" AND ");
  const vectorQuery = `SELECT
      ${ESTIMATOR_CHUNK_SELECT},
      1 - (embedding <=> $1::vector) AS similarity
    FROM estimator_chunks
    WHERE ${vectorWhere}
    ORDER BY embedding <=> $1::vector
    LIMIT $2`;

  // ivfflat probes fix: default probes=1 misses chunks in adjacent clusters.
  // SET LOCAL requires a transaction. See production-intel-kb.ts for diagnosis.
  const client = await db.connect();
  let vectorResult;
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ivfflat.probes = 10");
    vectorResult = await client.query(vectorQuery, vectorParams);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  const vectorChunks: EstimatorChunk[] = vectorResult.rows.map(rowToEstimatorChunk);

  // Keyword search (fallback to vector-only if no keyword matches)
  const keywordChunks = await getKeywordChunks(query, 10, options);

  if (keywordChunks.length === 0) {
    return vectorChunks.slice(0, topK);
  }

  return mergeWithRRF(vectorChunks, keywordChunks, topK);
}

/**
 * Retrieve estimator chunks using full-text keyword search.
 * Complements vector search by finding exact term matches.
 */
async function getKeywordChunks(
  query: string,
  topK: number = 10,
  options: GetEstimatorChunksOptions = {}
): Promise<EstimatorChunk[]> {
  const keywordQuery = buildKeywordTsQuery(query);
  if (!keywordQuery) return [];

  const db = getPool();
  const params: (string | number | string[])[] = [keywordQuery, topK];
  const filters = buildMetadataFilters(options, params);
  const where = [`search_vector @@ to_tsquery('english', $1)`, ...filters].join(
    " AND "
  );

  const result = await db.query(
    `SELECT
      ${ESTIMATOR_CHUNK_SELECT},
      ts_rank(search_vector, to_tsquery('english', $1)) AS similarity
    FROM estimator_chunks
    WHERE ${where}
    ORDER BY ts_rank(search_vector, to_tsquery('english', $1)) DESC
    LIMIT $2`,
    params
  );

  return result.rows.map(rowToEstimatorChunk);
}

function buildKeywordTsQuery(query: string): string {
  const stopWords = new Set([
    "about",
    "after",
    "also",
    "and",
    "are",
    "but",
    "for",
    "from",
    "has",
    "have",
    "into",
    "our",
    "the",
    "this",
    "with",
    "that",
    "their",
    "they",
    "will",
    "your",
  ]);
  const importantShortTokens = new Set(["ac", "dp", "tv"]);
  const tokens =
    query
      .toLowerCase()
      .match(/[a-z0-9]+/g)
      ?.filter((token) => {
        if (stopWords.has(token)) return false;
        return token.length >= 3 || importantShortTokens.has(token);
      })
      .slice(0, 40) ?? [];

  return [...new Set(tokens)].join(" | ");
}

/**
 * Merge vector and keyword search results using Reciprocal Rank Fusion.
 * RRF_score(chunk) = 1/(k + vector_rank) + 1/(k + keyword_rank)
 * Chunks appearing in both lists get boosted; single-source chunks still appear.
 */
function mergeWithRRF(
  vectorResults: EstimatorChunk[],
  keywordResults: EstimatorChunk[],
  topK: number
): EstimatorChunk[] {
  const k = 60; // Standard RRF constant
  const scores = new Map<number, { score: number; chunk: EstimatorChunk }>();

  // Score vector results
  for (let i = 0; i < vectorResults.length; i++) {
    const chunk = vectorResults[i];
    scores.set(chunk.id, {
      score: 1 / (k + i),
      chunk,
    });
  }

  // Add keyword scores
  for (let i = 0; i < keywordResults.length; i++) {
    const chunk = keywordResults[i];
    const existing = scores.get(chunk.id);
    if (existing) {
      existing.score += 1 / (k + i);
    } else {
      scores.set(chunk.id, {
        score: 1 / (k + i),
        chunk,
      });
    }
  }

  return Array.from(scores.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((entry) => entry.chunk);
}

function dedupeChunks(chunks: EstimatorChunk[]): EstimatorChunk[] {
  const seen = new Set<number>();
  const deduped: EstimatorChunk[] = [];
  for (const chunk of chunks) {
    if (seen.has(chunk.id)) continue;
    seen.add(chunk.id);
    deduped.push(chunk);
  }
  return deduped;
}

function estimateTextTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function formatChunkMetadata(chunk: EstimatorChunk): string[] {
  return [
    chunk.documentTitle ? `title=${chunk.documentTitle}` : null,
    chunk.documentType ? `type=${chunk.documentType}` : null,
    chunk.sourceClass ? `sourceClass=${chunk.sourceClass}` : null,
    chunk.trustLevel ? `trust=${chunk.trustLevel}` : null,
    chunk.retrievalIntent ? `intent=${chunk.retrievalIntent}` : null,
    chunk.verticals.length ? `verticals=${chunk.verticals.join(",")}` : null,
    chunk.platforms.length ? `platforms=${chunk.platforms.join(",")}` : null,
    chunk.productionTypes.length
      ? `productionTypes=${chunk.productionTypes.join(",")}`
      : null,
    chunk.riskFlags.length ? `riskFlags=${chunk.riskFlags.join(",")}` : null,
    chunk.bidMechanics.length
      ? `bidMechanics=${chunk.bidMechanics.join(",")}`
      : null,
  ].filter((line): line is string => Boolean(line));
}

function truncateToTokenBudget(text: string, maxTokens: number): string {
  const maxChars = Math.max(0, maxTokens * 4);
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars).trimEnd()}\n[truncated for bucket budget]`;
}

function formatChunkForBucket(chunk: EstimatorChunk, remainingTokens: number): string {
  const metadataLines = formatChunkMetadata(chunk);
  const header = [
    `\n--- From: ${chunk.documentName.replace(/-/g, " ")} ---`,
    ...metadataLines.map((line) => `meta: ${line}`),
    chunk.sectionHeader ? `\n### ${chunk.sectionHeader}` : null,
    "",
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
  const headerTokens = estimateTextTokens(header);
  const contentBudget = Math.max(120, remainingTokens - headerTokens);
  return `${header}\n${truncateToTokenBudget(chunk.content, contentBudget)}`;
}

function formatBucketedContext(
  plan: EstimatorRetrievalPlan,
  bucketResults: EstimatorIntelligenceBucketResult[],
  maxTokens: number,
): string {
  const header = formatRetrievalPlanHeader(plan);
  const headerTokens = estimateTextTokens(header);
  const usableTokens = Math.max(1200, maxTokens - headerTokens);
  const perBucketTokens = Math.max(
    420,
    Math.floor(usableTokens / Math.max(1, bucketResults.length)),
  );
  const parts = [header];

  for (const result of bucketResults) {
    let bucketTokens = 0;
    const bucketHeader = [
      `\n\n## Retrieval bucket: ${result.bucket.label}`,
      `purpose=${result.bucket.purpose}`,
      result.bucket.queryHint ? `queryHint=${result.bucket.queryHint}` : null,
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n");
    parts.push(bucketHeader);
    bucketTokens += estimateTextTokens(bucketHeader);

    for (const chunk of result.chunks) {
      if (bucketTokens >= perBucketTokens) break;
      const remaining = perBucketTokens - bucketTokens;
      const formatted = formatChunkForBucket(chunk, remaining);
      parts.push(formatted);
      bucketTokens += estimateTextTokens(formatted);
    }
  }

  return parts.join("\n");
}

function formatRetrievalPlanHeader(plan: EstimatorRetrievalPlan): string {
  const { classification } = plan;
  return [
    "ESTIMATOR RETRIEVAL PLAN",
    `verticals=${classification.verticals.join(",") || "none"}`,
    `platforms=${classification.platforms.join(",") || "none"}`,
    `productionTypes=${classification.productionTypes.join(",") || "none"}`,
    `riskFlags=${classification.riskFlags.join(",") || "none"}`,
    `bidMechanics=${classification.bidMechanics.join(",") || "none"}`,
    "",
    "RETRIEVAL USE CONTRACT",
    "- Treat these buckets as bid intelligence constraints, not optional background.",
    "- For mid-market, agency, regulated, paid-media, or complex commercial work, include producer/pre-production and production management unless the brief explicitly removes them.",
    "- Keep labor, owned gear, subrentals, payroll burden, production fee, insurance, contingency, post, usage, and exclusions mechanically separate when the scale warrants them. Apply ONE production fee (PERCENT_OF_BTL, ~20-25%); never stack a second PERCENT_OF_TOTAL production fee on top of it. Agency markup is a separate line ONLY when an agency sits between the production company and the client; on direct or no-agency briefs there is no agency-markup line.",
    "- If the brief has medical/legal/regulatory, claims, FINRA, HIPAA, safety, drone, stunt, hazardous, paid-media, or multi-platform pressure, do not downscale just because the shoot looks simple.",
    "- Treat stated client budget guidance as a HARD ANCHOR, not optional background. A stated benchmark, target, range, or 'is $X realistic?' means the recommended estimate lands AT or within ~10% of that number, never above it. A ceiling/cap/do-not-exceed is a hard upper limit. A 'floor' or 'budget floor after maximum savings' is the BOTTOM of the reduced-scope option, NOT a signal to raise the recommended estimate; do not inflate above the benchmark because a floor was mentioned. If the right-way scope genuinely cannot fit the stated number, say so explicitly and show the gap rather than silently exceeding it.",
    "- Every estimate line should carry rateBasis, sourceClass, sourceDocument, and confidence when the tool schema allows it; use estimator_assumption only when retrieved evidence is absent.",
    "- Use right-way vs reduced-scope options for budget pressure. Do not create savings by removing non-negotiable safety, compliance, producer, or approval work.",
    ...formatProductionTypeContracts(plan),
  ].join("\n");
}

function formatProductionTypeContracts(plan: EstimatorRetrievalPlan): string[] {
  const types = new Set(plan.classification.productionTypes);
  const lines: string[] = [];
  if (types.has("pharma_medical_device_claims_social_campaign")) {
    lines.push(
      "",
      "PRODUCTION TYPE CONTRACT: pharma_medical_device_claims_social_campaign",
      "- Treat as agency_commercial unless the brief explicitly limits scope to a reduced-scope/internal draft.",
      "- Right-way estimate should not fall below the stated client budget range or below roughly $100K when paid media, MLR, risk/benefit supers, device demos, trade-show versions, and multiple social cutdowns are present.",
      "- Required structure: producer/pre-pro, production management, director/DP, camera, G&E, sound, HMU/wardrobe or product styling as applicable, device/product demo support, data/media, post edit/color/sound/motion, deliverable exports, usage rights, insurance, payroll burden, production fee/markup, contingency, and add-ons/exclusions.",
      "- Missing assumptions must include approved claims, MLR/review rounds, risk/benefit language, usage terms, trade-show specs, revision/version-control burden, and payment terms when absent.",
    );
  }
  if (types.has("healthcare_patient_story_multiplatform_campaign")) {
    lines.push(
      "",
      "PRODUCTION TYPE CONTRACT: healthcare_patient_story_multiplatform_campaign",
      "- Treat as mid_market_commercial when patient/physician interviews, clinical access, paid social, captions, and medical/legal review are present.",
      "- Do not price as a simple interview: include patient authorization, HIPAA-safe zones, compassionate producing, security/load-in, producer/pre-pro, post versioning, usage, insurance, contingency, and accessibility/captions.",
    );
  }
  if (types.has("financial_services_compliance_brand_video")) {
    lines.push(
      "",
      "PRODUCTION TYPE CONTRACT: financial_services_compliance_brand_video",
      "- Treat as mid_market_commercial when partner interviews, paid social, disclosure-safe graphics, compliance review, and recruiting/event deliverables are present.",
      "- Include approval-chain management, disclosure/lower-third handling, usage, revisions, payment milestones, producer/pre-pro, production fee, insurance, payroll burden, and contingency.",
    );
  }
  if (types.has("hospitality_destination_still_motion_campaign")) {
    lines.push(
      "",
      "PRODUCTION TYPE CONTRACT: hospitality_destination_still_motion_campaign",
      "- Treat as agency_commercial when stills and motion, lifestyle talent, drone, travel, food/property readiness, retouching, and paid social are present.",
      "- Separate photo/video crews or shared-crew assumptions, weather holds, travel, food styling, property access, retouched still count, usage, post, insurance, production fee, and contingency.",
    );
  }
  if (types.has("real_estate_development_amenity_launch")) {
    lines.push(
      "",
      "PRODUCTION TYPE CONTRACT: real_estate_development_amenity_launch",
      "- Treat as mid_market_commercial when amenity walkthrough, lifestyle scenes, drone/twilight, render integration, stills, and leasing/investor usage are present.",
      "- Include property access, tenant/resident releases, drone/FAA checks, construction constraints, render-file assumptions, retouching, paid usage, production fee, insurance, payroll burden, and contingency.",
    );
  }
  if (types.has("saas_product_demo_sales_enablement_launch")) {
    lines.push(
      "",
      "PRODUCTION TYPE CONTRACT: saas_product_demo_sales_enablement_launch",
      "- Separate live action, screen capture, UI animation, claims review, sales enablement, LinkedIn/web/CTV versions, captions, and product-team approval.",
    );
  }
  if (types.has("corporate_event_keynote_webinar_repurpose")) {
    lines.push(
      "",
      "PRODUCTION TYPE CONTRACT: corporate_event_keynote_webinar_repurpose",
      "- Separate venue AV dependencies, show-flow risk, recording crew, client monitoring, release handling, rush turnaround, repurposed cutdowns, captions, and event-day contingency.",
    );
  }
  return lines;
}

function sanitizeRetrievalQuery(
  query: string,
  plan: EstimatorRetrievalPlan
): string {
  let sanitized = query;
  const { classification } = plan;

  if (
    !classification.platforms.includes("paid_social") &&
    !classification.riskFlags.includes("paid_media_usage")
  ) {
    sanitized = sanitized.replace(
      /\b(no|without|exclude|excluding|not|zero)\s+(?:paid\s+)?(?:media|social|ads?|advertising|ad buy|media buy)\b/gi,
      "organic unpaid distribution"
    );
    sanitized = sanitized.replace(
      /\b(organic only|unpaid media|unpaid social)\b/gi,
      "organic unpaid distribution"
    );
  }

  if (!classification.platforms.includes("ctv")) {
    sanitized = sanitized.replace(
      /\b(no|without|exclude|excluding|not|zero)\s+(?:ctv|broadcast|streaming)\b/gi,
      "single social web deliverable"
    );
  }

  if (
    !classification.riskFlags.includes("faa_drone") &&
    !classification.riskFlags.includes("drone_permissions")
  ) {
    sanitized = sanitized.replace(
      /\b(no|without|exclude|excluding|not|zero)\s+(?:drone|aerial|fpv|part 107)\b/gi,
      "ground-only capture"
    );
  }

  if (!classification.riskFlags.includes("platform_versioning")) {
    sanitized = sanitized.replace(
      /\b(no|without|exclude|excluding|not|zero)\s+(?:platform versioning|versioning|versions|cutdowns|cut downs)\b/gi,
      "single deliverable"
    );
  }

  return sanitized;
}

export async function getEstimatorIntelligencePack(
  query: string,
  maxTokens: number = 12000
): Promise<EstimatorIntelligencePack> {
  const plan = buildEstimatorRetrievalPlan(query);
  const retrievalQuery = sanitizeRetrievalQuery(query, plan);
  const embedding = await getQueryEmbedding(retrievalQuery);
  const bucketResults: EstimatorIntelligenceBucketResult[] = [];
  const allChunks: EstimatorChunk[] = [];

  for (const bucket of plan.buckets) {
    const bucketQuery = [retrievalQuery, bucket.queryHint].filter(Boolean).join("\n");
    const chunks = await getEstimatorChunksForEmbedding(bucketQuery, embedding, {
      topK: bucket.topK,
      minSimilarity: bucket.minSimilarity,
      documents: bucket.documents,
      documentTypes: bucket.documentTypes,
      sourceClasses: bucket.sourceClasses,
      trustLevels: bucket.trustLevels,
      excludeDocuments: bucket.excludeDocuments,
      excludeDocumentPrefixes: bucket.excludeDocumentPrefixes,
      verticals: bucket.verticals,
      platforms: bucket.platforms,
      productionTypes: bucket.productionTypes,
      riskFlags: bucket.riskFlags,
      bidMechanics: bucket.bidMechanics,
      tags: bucket.tags,
    });
    if (chunks.length > 0) {
      bucketResults.push({ bucket, chunks });
      allChunks.push(...chunks);
    }
  }

  const chunks = dedupeChunks(allChunks);
  const compactText = formatBucketedContext(plan, bucketResults, maxTokens);

  return { plan, bucketResults, chunks, compactText };
}

/**
 * Retrieve relevant estimator chunks and format them as context for the LLM.
 * Groups chunks by document with headers and stays within a token budget.
 *
 * @param query - The search query
 * @param maxTokens - Maximum token budget for the returned context (default 8000)
 */
export async function getEstimatorContext(
  _query: string,
  _maxTokens: number = 12000,
  privateRetrieval: EstimatorPrivateRetrievalOptions = {}
): Promise<string> {
  if (privateRetrieval.includePrivate || privateRetrieval.privateTenantId) {
    throw new TenantKnowledgeRetrievalUnavailableError(
      "Tenant-private knowledge retrieval is unavailable because no tenant-keyed private store exists.",
    );
  }

  // The configured estimator_chunks corpus is preserved for offline review,
  // but it is not a Production Engine tenant-runtime baseline. Its live rows
  // have incomplete provenance and include donor-specific rate/rental sources.
  // Runtime generation therefore proceeds without shared RAG until a separate,
  // fully curated Product Engine corpus is intentionally installed.
  return "";
}

/**
 * Compatibility signature for callers that previously claimed tenant-private
 * retrieval. getEstimatorContext rejects these options before embedding or SQL
 * rather than silently querying a shared corpus.
 */
export interface EstimatorPrivateRetrievalOptions {
  includePrivate?: boolean;
  privateTenantId?: string;
  privateTopK?: number;
}

export const TENANT_KNOWLEDGE_RUNTIME_STATE = "disabled_unreviewed_corpus" as const;

export class TenantKnowledgeRetrievalUnavailableError extends Error {
  readonly code = "TENANT_KNOWLEDGE_RETRIEVAL_UNAVAILABLE";

  constructor(message: string) {
    super(message);
    this.name = "TenantKnowledgeRetrievalUnavailableError";
  }
}

export function estimatorPrivateRetrievalForTenant(
  tenantId: string | null | undefined,
  privateTopK?: number,
): EstimatorPrivateRetrievalOptions {
  if (!tenantId) return {};
  return {
    includePrivate: true,
    privateTenantId: tenantId,
    ...(privateTopK ? { privateTopK } : {}),
  };
}

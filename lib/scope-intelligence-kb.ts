/**
 * Scope Intelligence retrieval module.
 *
 * Source lane:
 *   Scope Intelligence/CRM/client-brief-intelligence
 *
 * This lane is brief/scope risk intelligence for Project Engine. It detects
 * budget-scope mismatch, vague brief language, missing assumptions,
 * deliverable misunderstandings, scope creep, client type patterns, and
 * producer response moves. It is internal decision support only. Live project,
 * estimate, client, approval, schedule, and budget records remain higher
 * authority.
 */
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

export const SCOPE_INTELLIGENCE_PROFILES = [
  "brief_triage",
  "scope_engine_missing_assumptions",
  "estimator_risk_screen",
  "producer_response",
  "deliverable_spec_screen",
  "client_type_read",
] as const;

export type ScopeIntelligenceProfile =
  (typeof SCOPE_INTELLIGENCE_PROFILES)[number];

export interface ScopeIntelligenceChunk {
  id: number;
  chunkId: string;
  docId: string;
  kbId: string;
  documentName: string;
  documentTitle: string | null;
  docType: string | null;
  module: string | null;
  sectionHeader: string | null;
  chunkIndex: number;
  content: string;
  contextualizedText: string | null;
  tokenCount: number;
  sourcePath: string | null;
  relativePath: string | null;
  sourceType: string | null;
  authorityTier: string | null;
  sensitivity: string | null;
  aiExpose: boolean;
  clientExpose: boolean;
  riskTier: string | null;
  budgetSignal: boolean;
  routeIntents: string[];
  phraseSignals: string[];
  tags: string[];
  metadata: Record<string, unknown>;
  sourceSha256: string | null;
  textSha256: string | null;
  similarity: number;
  notePath?: string | null;
}

export interface ScopeIntelligenceSearchOptions {
  topK?: number;
  minSimilarity?: number;
  profile?: ScopeIntelligenceProfile;
  modules?: string[];
  routeIntents?: string[];
  riskTiers?: string[];
  clientExposeOnly?: boolean;
}

const PROFILE_FILTERS: Record<
  ScopeIntelligenceProfile,
  Pick<ScopeIntelligenceSearchOptions, "modules" | "routeIntents">
> = {
  brief_triage: {
    modules: [
      "01_budget-scope-mismatches",
      "02_crazy-impossible-asks",
      "03_vague-brief-decoding",
      "06_brief-red-flags",
      "07_client-type-patterns",
    ],
    routeIntents: [
      "client_brief_decoding",
      "scope_risk_detection",
      "intake_missing_assumptions",
    ],
  },
  scope_engine_missing_assumptions: {
    modules: [
      "01_budget-scope-mismatches",
      "03_vague-brief-decoding",
      "05_deliverable-misunderstandings",
      "06_brief-red-flags",
    ],
    routeIntents: [
      "intake_missing_assumptions",
      "estimator_scope_assumptions",
      "deliverable_spec_decoding",
    ],
  },
  estimator_risk_screen: {
    modules: [
      "01_budget-scope-mismatches",
      "04_scope-creep-patterns",
      "05_deliverable-misunderstandings",
      "08_pro-response-frameworks",
    ],
    routeIntents: [
      "budget_scope_mismatch",
      "estimator_scope_assumptions",
      "rights_usage_risk",
      "turnaround_risk",
    ],
  },
  producer_response: {
    modules: [
      "08_pro-response-frameworks",
      "04_scope-creep-patterns",
      "01_budget-scope-mismatches",
      "02_crazy-impossible-asks",
    ],
    routeIntents: [
      "producer_response_framework",
      "negotiation_boundary",
      "scope_creep_detection",
    ],
  },
  deliverable_spec_screen: {
    modules: ["05_deliverable-misunderstandings", "04_scope-creep-patterns"],
    routeIntents: [
      "deliverable_spec_decoding",
      "rights_usage_risk",
      "estimator_scope_assumptions",
    ],
  },
  client_type_read: {
    modules: [
      "07_client-type-patterns",
      "06_brief-red-flags",
      "08_pro-response-frameworks",
    ],
    routeIntents: [
      "client_type_pattern",
      "relationship_intelligence",
      "scope_risk_detection",
    ],
  },
};

const SCOPE_INTELLIGENCE_CHUNK_SELECT = `
  id, chunk_id, doc_id, kb_id, document_title, doc_type, module,
  section_header, chunk_index, content, contextualized_text, token_count,
  source_path, relative_path, source_type, authority_tier, sensitivity,
  ai_expose, client_expose, risk_tier, budget_signal, route_intents,
  phrase_signals, tags, metadata, source_sha256, text_sha256
`;

export async function getScopeIntelligenceChunks(
  query: string,
  options: ScopeIntelligenceSearchOptions = {},
): Promise<ScopeIntelligenceChunk[]> {
  const topK = options.topK ?? 8;
  const minSimilarity = options.minSimilarity ?? 0.25;
  const profileOptions = options.profile ? PROFILE_FILTERS[options.profile] : {};
  const mergedOptions = {
    ...options,
    modules: options.modules ?? profileOptions.modules,
    routeIntents: options.routeIntents ?? profileOptions.routeIntents,
  };

  let embedding: number[] | null = null;
  try {
    embedding = await getQueryEmbedding(query);
  } catch (e) {
    logWarn(
      { route: "scope-intelligence-kb:embed" },
      `embedding unavailable; falling back to keyword-only retrieval: ${(e as Error).message}`,
    );
  }

  const [vectorChunks, keywordChunks] = await Promise.all([
    embedding
      ? getVectorChunks(embedding, {
          ...mergedOptions,
          topK: topK * 2,
          minSimilarity,
        })
      : Promise.resolve([]),
    getKeywordChunks(query, topK * 2, mergedOptions),
  ]);

  if (keywordChunks.length === 0) return vectorChunks.slice(0, topK);
  return mergeWithRRF(vectorChunks, keywordChunks, topK);
}

export async function getScopeIntelligenceContext(
  query: string,
  maxChars = 5000,
  options: ScopeIntelligenceSearchOptions = {},
): Promise<string> {
  const chunks = await getScopeIntelligenceChunks(query, {
    ...options,
    topK: options.topK ?? 8,
  });

  if (chunks.length === 0) return "";

  const parts: string[] = [];
  let total = 0;
  for (const chunk of chunks) {
    const header = [
      `Source: ${chunk.documentTitle ?? chunk.documentName}`,
      chunk.module ? `Module: ${chunk.module}` : "",
      chunk.riskTier ? `Risk: ${chunk.riskTier}` : "",
      chunk.routeIntents.length > 0
        ? `Intents: ${chunk.routeIntents.join(", ")}`
        : "",
      chunk.sourcePath ? `Path: ${chunk.sourcePath}` : "",
    ]
      .filter(Boolean)
      .join(" | ");
    const block = `\n[${header}]\n${chunk.content}`;
    if (total + block.length > maxChars) break;
    parts.push(block);
    total += block.length;
  }

  return parts.join("\n");
}

export async function getScopeIntelligenceStats(): Promise<{
  totalChunks: number;
  chunksByModule: Record<string, number>;
  chunksByRiskTier: Record<string, number>;
  graphNodes: number;
  graphEdges: number;
}> {
  const db = getPool();
  const [totals, modules, riskTiers, graphNodes, graphEdges] =
    await Promise.all([
      db.query(`SELECT COUNT(*)::int AS total_chunks FROM scope_intelligence_chunks`),
      db.query(`
        SELECT module, COUNT(*)::int AS n
        FROM scope_intelligence_chunks
        GROUP BY module
        ORDER BY n DESC
      `),
      db.query(`
        SELECT risk_tier, COUNT(*)::int AS n
        FROM scope_intelligence_chunks
        GROUP BY risk_tier
        ORDER BY n DESC
      `),
      db.query(`
        SELECT COUNT(*)::int AS n
        FROM intelligence_graph_nodes
        WHERE node_key LIKE 'scope_intelligence:%'
      `),
      db.query(`
        SELECT COUNT(*)::int AS n
        FROM intelligence_graph_edges
        WHERE metadata->>'kb_lane' = 'scope_intelligence'
      `),
    ]);

  return {
    totalChunks: Number(totals.rows[0]?.total_chunks ?? 0),
    chunksByModule: Object.fromEntries(
      modules.rows.map((row) => [row.module ?? "(unscoped)", Number(row.n)]),
    ),
    chunksByRiskTier: Object.fromEntries(
      riskTiers.rows.map((row) => [row.risk_tier ?? "(unscoped)", Number(row.n)]),
    ),
    graphNodes: Number(graphNodes.rows[0]?.n ?? 0),
    graphEdges: Number(graphEdges.rows[0]?.n ?? 0),
  };
}

async function getQueryEmbedding(query: string): Promise<number[]> {
  const clamped = clampEmbeddingQuery(query);
  const result = await embed({
    model: "openai/text-embedding-3-small",
    value: clamped.value,
    abortSignal: AbortSignal.timeout(12_000),
  });
  return result.embedding;
}

async function getVectorChunks(
  embedding: number[],
  options: ScopeIntelligenceSearchOptions & {
    topK: number;
    minSimilarity: number;
  },
): Promise<ScopeIntelligenceChunk[]> {
  const vectorStr = `[${embedding.join(",")}]`;
  const db = getPool();
  const params: unknown[] = [
    vectorStr,
    Math.max(10, options.topK),
    options.minSimilarity,
  ];
  const filters = buildMetadataFilters(options, params);
  const where = [
    `embedding IS NOT NULL`,
    `1 - (embedding <=> $1::vector) >= $3`,
    ...filters,
  ].join(" AND ");

  const result = await db.query(
    `SELECT
       ${SCOPE_INTELLIGENCE_CHUNK_SELECT},
       1 - (embedding <=> $1::vector) AS similarity
     FROM scope_intelligence_chunks
     WHERE ${where}
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
    params,
  );

  return result.rows.map(rowToScopeIntelligenceChunk);
}

async function getKeywordChunks(
  query: string,
  topK: number,
  options: ScopeIntelligenceSearchOptions = {},
): Promise<ScopeIntelligenceChunk[]> {
  const db = getPool();
  const params: unknown[] = [query, topK];
  const filters = buildMetadataFilters(options, params);
  const where = [
    `search_vector @@ plainto_tsquery('english', $1)`,
    ...filters,
  ].join(" AND ");

  const result = await db.query(
    `SELECT
       ${SCOPE_INTELLIGENCE_CHUNK_SELECT},
       ts_rank(search_vector, plainto_tsquery('english', $1)) AS similarity
     FROM scope_intelligence_chunks
     WHERE ${where}
     ORDER BY ts_rank(search_vector, plainto_tsquery('english', $1)) DESC
     LIMIT $2`,
    params,
  );

  return result.rows.map(rowToScopeIntelligenceChunk);
}

function buildMetadataFilters(
  options: ScopeIntelligenceSearchOptions,
  params: unknown[],
): string[] {
  const filters: string[] = [];
  if (options.modules?.length) {
    params.push(options.modules);
    filters.push(`module = ANY($${params.length}::text[])`);
  }
  if (options.routeIntents?.length) {
    params.push(options.routeIntents);
    filters.push(`route_intents && $${params.length}::text[]`);
  }
  if (options.riskTiers?.length) {
    params.push(options.riskTiers);
    filters.push(`risk_tier = ANY($${params.length}::text[])`);
  }
  if (options.clientExposeOnly) {
    filters.push(`client_expose = TRUE`);
  }
  return filters;
}

function mergeWithRRF(
  vectorResults: ScopeIntelligenceChunk[],
  keywordResults: ScopeIntelligenceChunk[],
  topK: number,
): ScopeIntelligenceChunk[] {
  const k = 60;
  const scores = new Map<string, { score: number; chunk: ScopeIntelligenceChunk }>();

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
    .map((entry) => ({ ...entry.chunk, similarity: entry.score }));
}

function rowToScopeIntelligenceChunk(row: Record<string, unknown>): ScopeIntelligenceChunk {
  return {
    id: Number(row.id),
    chunkId: String(row.chunk_id),
    docId: String(row.doc_id),
    kbId: String(row.kb_id),
    documentName: String(row.relative_path ?? row.document_title ?? row.doc_id),
    documentTitle: nullableString(row.document_title),
    docType: nullableString(row.doc_type),
    module: nullableString(row.module),
    sectionHeader: nullableString(row.section_header),
    chunkIndex: Number(row.chunk_index),
    content: String(row.content ?? ""),
    contextualizedText: nullableString(row.contextualized_text),
    tokenCount: Number(row.token_count ?? Math.ceil(String(row.content ?? "").length / 4)),
    sourcePath: nullableString(row.source_path),
    relativePath: nullableString(row.relative_path),
    sourceType: nullableString(row.source_type),
    authorityTier: nullableString(row.authority_tier),
    sensitivity: nullableString(row.sensitivity),
    aiExpose: Boolean(row.ai_expose),
    clientExpose: Boolean(row.client_expose),
    riskTier: nullableString(row.risk_tier),
    budgetSignal: Boolean(row.budget_signal),
    routeIntents: stringArray(row.route_intents),
    phraseSignals: stringArray(row.phrase_signals),
    tags: stringArray(row.tags),
    metadata:
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : {},
    sourceSha256: nullableString(row.source_sha256),
    textSha256: nullableString(row.text_sha256),
    similarity: Number.parseFloat(String(row.similarity ?? 0)),
    notePath: nullableString(row.source_path),
  };
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

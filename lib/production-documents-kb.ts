import { embed } from "ai";
import pg from "pg";
import { assertLocalDevelopmentDatabase } from "./development-database";
import { clampEmbeddingQuery } from "./embedding-query";
import { normalizePostgresConnectionString } from "./postgres-connection";

let pool: pg.Pool | null = null;

function getPool(): pg.Pool | null {
  const connectionString =
    process.env.POSTGRES_PRISMA_URL || process.env.POSTGRES_URL;
  if (!connectionString) return null;
  if (!pool) assertLocalDevelopmentDatabase();
  pool ??= new pg.Pool({
    connectionString: normalizePostgresConnectionString(connectionString),
    ssl: { rejectUnauthorized: false },
    max: 5,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 10_000,
  });
  return pool;
}

export interface ProductionDocumentChunk {
  id: number;
  documentName: string;
  sectionHeader: string | null;
  content: string;
  tokenCount: number;
  intent: string | null;
  category: string | null;
  canonical: boolean | null;
  similarity: number;
}

export interface GetProductionDocumentChunksOptions {
  topK?: number;
  minSimilarity?: number;
  intent?: string | string[];
  category?: string | string[];
  canonicalOnly?: boolean;
}

function filterClause(
  options: GetProductionDocumentChunksOptions,
  startIndex: number,
) {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let index = startIndex;
  if (options.intent) {
    conditions.push(`intent = ANY($${index}::text[])`);
    params.push(
      Array.isArray(options.intent) ? options.intent : [options.intent],
    );
    index += 1;
  }
  if (options.category) {
    conditions.push(`category = ANY($${index}::text[])`);
    params.push(
      Array.isArray(options.category) ? options.category : [options.category],
    );
    index += 1;
  }
  if (options.canonicalOnly) conditions.push("canonical IS NOT FALSE");
  return {
    sql: conditions.length ? ` AND ${conditions.join(" AND ")}` : "",
    params,
  };
}

function mapRows(rows: Record<string, unknown>[]): ProductionDocumentChunk[] {
  return rows.map((row) => ({
    id: Number(row.id),
    documentName: String(row.document_name),
    sectionHeader:
      typeof row.section_header === "string" ? row.section_header : null,
    content: String(row.content),
    tokenCount: Number(row.token_count),
    intent: typeof row.intent === "string" ? row.intent : null,
    category: typeof row.category === "string" ? row.category : null,
    canonical: typeof row.canonical === "boolean" ? row.canonical : null,
    similarity: Number(row.similarity),
  }));
}

async function keywordChunks(
  query: string,
  topK: number,
  options: GetProductionDocumentChunksOptions,
): Promise<ProductionDocumentChunk[]> {
  const database = getPool();
  if (!database) return [];
  const filter = filterClause(options, 3);
  try {
    const result = await database.query(
      `SELECT id, document_name, section_header, content, token_count,
        intent, category, canonical,
        ts_rank(search_vector, plainto_tsquery('english', $1)) AS similarity
       FROM production_documents_chunks
       WHERE search_vector @@ plainto_tsquery('english', $1)${filter.sql}
       ORDER BY similarity DESC
       LIMIT $2`,
      [query, topK, ...filter.params],
    );
    return mapRows(result.rows);
  } catch {
    // The shared document corpus is an optional platform baseline. A tenant
    // without that corpus still gets a complete document workflow.
    return [];
  }
}

async function vectorChunks(
  query: string,
  minSimilarity: number,
  options: GetProductionDocumentChunksOptions,
): Promise<ProductionDocumentChunk[]> {
  const database = getPool();
  if (!database) return [];
  try {
    const clamped = clampEmbeddingQuery(query);
    const result = await embed({
      model: "openai/text-embedding-3-small",
      value: clamped.value,
      abortSignal: AbortSignal.timeout(8_000),
    });
    const filter = filterClause(options, 4);
    const rows = await database.query(
      `SELECT id, document_name, section_header, content, token_count,
        intent, category, canonical,
        1 - (embedding <=> $1::vector) AS similarity
       FROM production_documents_chunks
       WHERE 1 - (embedding <=> $1::vector) >= $3${filter.sql}
       ORDER BY embedding <=> $1::vector
       LIMIT $2`,
      [`[${result.embedding.join(",")}]`, 15, minSimilarity, ...filter.params],
    );
    return mapRows(rows.rows);
  } catch {
    return [];
  }
}

export async function getProductionDocumentChunks(
  query: string,
  options: GetProductionDocumentChunksOptions = {},
): Promise<ProductionDocumentChunk[]> {
  const topK = options.topK ?? 10;
  const [keyword, vector] = await Promise.all([
    keywordChunks(query, 10, options),
    vectorChunks(query, options.minSimilarity ?? 0.3, options),
  ]);
  if (!vector.length) return keyword.slice(0, topK);
  if (!keyword.length) return vector.slice(0, topK);

  const reciprocalRank = new Map<
    number,
    { score: number; chunk: ProductionDocumentChunk }
  >();
  for (const [index, chunk] of vector.entries()) {
    reciprocalRank.set(chunk.id, { score: 1 / (60 + index), chunk });
  }
  for (const [index, chunk] of keyword.entries()) {
    const prior = reciprocalRank.get(chunk.id);
    if (prior) prior.score += 1 / (60 + index);
    else
      reciprocalRank.set(chunk.id, {
        score: 1 / (60 + index),
        chunk,
      });
  }
  return [...reciprocalRank.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(({ chunk }) => chunk);
}

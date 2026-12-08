/**
 * Production ingest for the PE estimator RAG.
 *
 * Chunks the 20 curated estimator docs with Chonkie SemanticChunker (the
 * benchmark winner), embeds with openai/text-embedding-3-small (1536-d, to
 * match lib/estimator-kb.ts query embeddings), and writes the exact
 * `estimator_chunks` schema the copied runtime retrieval reads.
 *
 * Zero connection to GLM: reads a copy of the curated source, writes to the
 * PE-owned Postgres. Skips any named-client private intelligence (gate).
 *
 * Run:  set -a; . ./.env.local; set +a; npx tsx scripts/ingest-estimator-kb.ts
 * Env:  POSTGRES_URL or POSTGRES_PRISMA_URL (PE-owned), AI_GATEWAY_API_KEY,
 *       KB_PATH (source dir), CHUNK_SIZE (default 2000)
 */

import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { SemanticChunker } from "@chonkiejs/core";
import { embedMany } from "ai";
import pg from "pg";

const SRC =
  process.env.KB_PATH || path.join(process.cwd(), "kb", "estimator");
const CHUNK_SIZE = Number(process.env.CHUNK_SIZE || 2000);
const CONNECTION =
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL ||
  process.env.DATABASE_URL;

if (!CONNECTION) throw new Error("Set POSTGRES_URL (PE-owned Postgres).");
if (!process.env.AI_GATEWAY_API_KEY && !process.env.OPENAI_API_KEY)
  throw new Error("Set AI_GATEWAY_API_KEY (embeddings).");

const EMBED_MODEL = "openai/text-embedding-3-small";

async function embed(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 96) {
    const { embeddings } = await embedMany({
      model: EMBED_MODEL,
      values: texts.slice(i, i + 96),
    });
    out.push(...embeddings);
  }
  return out;
}

type Doc = {
  name: string;
  title: string;
  type: string | null;
  sourceClass: string | null;
  trustLevel: string | null;
  updatedAt: string | null;
  content: string;
};

function loadDocs(): Doc[] {
  const docs: Doc[] = [];
  for (const f of fs.readdirSync(SRC).filter((x) => x.endsWith(".md"))) {
    const { data, content } = matter(fs.readFileSync(path.join(SRC, f), "utf8"));
    if (
      data.source_class === "private_client_field_intelligence" ||
      data.sensitivity === "internal_private"
    ) {
      console.log(`  [gate] skipped private doc: ${f}`);
      continue;
    }
    docs.push({
      name: f,
      title: String(data.title ?? f),
      type: data.type ? String(data.type) : null,
      sourceClass: data.source_class ? String(data.source_class) : null,
      trustLevel: data.trust_level
        ? String(data.trust_level)
        : data.status
          ? String(data.status)
          : null,
      updatedAt: data.updated_at ? String(data.updated_at) : null,
      content,
    });
  }
  return docs;
}

const vecLit = (v: number[]) => `[${v.join(",")}]`;
const sectionOf = (text: string) =>
  text.match(/^#{1,6}\s+(.+)$/m)?.[1]?.trim() ?? null;

async function ensureSchema(client: pg.Client) {
  await client.query(`CREATE EXTENSION IF NOT EXISTS vector`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS estimator_chunks (
      id              BIGSERIAL PRIMARY KEY,
      document_name   TEXT NOT NULL,
      section_header  TEXT,
      chunk_index     INTEGER NOT NULL,
      content         TEXT NOT NULL,
      embedding       vector(1536),
      search_vector   tsvector,
      token_count     INTEGER NOT NULL,
      document_title  TEXT,
      document_type   TEXT,
      retrieval_intent TEXT,
      source_class    TEXT,
      trust_level     TEXT,
      document_updated_at TEXT,
      verticals       TEXT[] DEFAULT '{}',
      platforms       TEXT[] DEFAULT '{}',
      production_types TEXT[] DEFAULT '{}',
      risk_flags      TEXT[] DEFAULT '{}',
      bid_mechanics   TEXT[] DEFAULT '{}',
      tags            TEXT[] DEFAULT '{}',
      metadata        JSONB DEFAULT '{}'::jsonb,
      taxonomy        JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at      TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

async function main() {
  console.log(`\nPE estimator ingest: Chonkie semantic → estimator_chunks`);
  console.log(`Source: ${SRC}`);
  const docs = loadDocs();
  console.log(`Loaded ${docs.length} curated docs · chunkSize=${CHUNK_SIZE}\n`);

  const semantic = await SemanticChunker.create({
    embeddings: embed,
    chunkSize: CHUNK_SIZE,
    threshold: 0.8,
  });

  // Chunk every doc, carrying document metadata onto each chunk.
  type Row = {
    doc: Doc;
    sectionHeader: string | null;
    chunkIndex: number;
    content: string;
    tokenCount: number;
  };
  const rows: Row[] = [];
  for (const doc of docs) {
    if (!doc.content.trim()) continue;
    const chunks = await semantic.chunk(doc.content);
    chunks.forEach((c, i) =>
      rows.push({
        doc,
        sectionHeader: sectionOf(c.text),
        chunkIndex: i,
        content: c.text,
        tokenCount: c.tokenCount,
      })
    );
    console.log(`  ${doc.name}: ${chunks.length} chunks`);
  }
  console.log(`\nTotal ${rows.length} chunks. Embedding...`);
  const vecs = await embed(rows.map((r) => r.content));

  const client = new pg.Client({ connectionString: CONNECTION });
  await client.connect();
  try {
    await ensureSchema(client);
    const names = [...new Set(docs.map((d) => d.name))];
    await client.query(
      `DELETE FROM estimator_chunks WHERE document_name = ANY($1::text[])`,
      [names]
    );
    console.log(`Cleared prior chunks for ${names.length} docs. Inserting...`);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      await client.query(
        `INSERT INTO estimator_chunks
          (document_name, section_header, chunk_index, content, embedding,
           search_vector, token_count, document_title, document_type,
           source_class, trust_level, document_updated_at)
         VALUES ($1,$2,$3,$4,$5::vector, to_tsvector('english',$4), $6,$7,$8,$9,$10,$11)`,
        [
          r.doc.name,
          r.sectionHeader,
          r.chunkIndex,
          r.content,
          vecLit(vecs[i]),
          r.tokenCount,
          r.doc.title,
          r.doc.type,
          r.doc.sourceClass,
          r.doc.trustLevel,
          r.doc.updatedAt,
        ]
      );
    }

    console.log(`Building indexes...`);
    await client.query(`DROP INDEX IF EXISTS estimator_chunks_embedding_idx`);
    await client.query(
      `CREATE INDEX estimator_chunks_embedding_idx ON estimator_chunks
       USING ivfflat (embedding vector_cosine_ops) WITH (lists = 50)`
    );
    await client.query(
      `CREATE INDEX IF NOT EXISTS estimator_chunks_search_idx ON estimator_chunks USING gin(search_vector)`
    );

    const { rows: count } = await client.query(
      `SELECT COUNT(*)::int AS n FROM estimator_chunks`
    );
    console.log(`\nDone. estimator_chunks now holds ${count[0].n} rows.\n`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

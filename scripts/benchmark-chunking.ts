/**
 * Chonkie chunking benchmark for the Production Engine estimator RAG.
 *
 * Chunks the 20 curated estimator docs two ways with Chonkie, embeds them,
 * loads each into an in-process pglite + pgvector table, then scores retrieval
 * over labeled estimator queries (recall@5 against expected source docs +
 * keyword coverage). Picks the better chunker.
 *
 * Embedder is pluggable: production `openai/text-embedding-3-small` when a key
 * (OPENAI_API_KEY / AI_GATEWAY_API_KEY) is present, otherwise a local on-device
 * model so the benchmark runs with zero credentials. Chunk-strategy RANKING is
 * robust to the embedder; production will re-embed the winner with
 * text-embedding-3-small on the PE-owned database.
 *
 * Run:  npx tsx scripts/benchmark-chunking.ts
 * Env:  KB_PATH (source dir), CHUNK_SIZE (default 512)
 */

import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { RecursiveChunker, TableChunker, SemanticChunker } from "@chonkiejs/core";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

const SRC =
  process.env.KB_PATH ||
  "/Volumes/Projects-1/GLM-KNOWLEDGE-BASE/Estimates/estimating_and_pricing/AI Estimator Engine";
const CHUNK_SIZE = Number(process.env.CHUNK_SIZE || 512);

// ── Embedder (pluggable) ──────────────────────────────────────────────────
type Embedder = {
  name: string;
  dims: number;
  embed: (texts: string[]) => Promise<number[][]>;
};

async function makeEmbedder(): Promise<Embedder> {
  const hasKey = process.env.OPENAI_API_KEY || process.env.AI_GATEWAY_API_KEY;
  if (hasKey) {
    const { embedMany } = await import("ai");
    return {
      name: "openai/text-embedding-3-small (production)",
      dims: 1536,
      embed: async (texts) => {
        const out: number[][] = [];
        for (let i = 0; i < texts.length; i += 96) {
          const { embeddings } = await embedMany({
            model: "openai/text-embedding-3-small",
            values: texts.slice(i, i + 96),
          });
          out.push(...embeddings);
        }
        return out;
      },
    };
  }
  const { pipeline } = await import("@huggingface/transformers");
  const extractor = await pipeline(
    "feature-extraction",
    "Xenova/all-MiniLM-L6-v2"
  );
  return {
    name: "local: Xenova/all-MiniLM-L6-v2 (proxy, no key)",
    dims: 384,
    embed: async (texts) => {
      const out: number[][] = [];
      for (const t of texts) {
        const res = await extractor(t.slice(0, 4000), {
          pooling: "mean",
          normalize: true,
        });
        out.push(Array.from(res.data as Float32Array));
      }
      return out;
    },
  };
}

// ── Source loading + confidentiality gate ─────────────────────────────────
type Doc = { name: string; title: string; content: string };

function loadDocs(): Doc[] {
  const files = fs.readdirSync(SRC).filter((f) => f.endsWith(".md"));
  const docs: Doc[] = [];
  for (const f of files) {
    const raw = fs.readFileSync(path.join(SRC, f), "utf8");
    const { data, content } = matter(raw);
    // Belt-and-suspenders: skip named-client private intelligence even though
    // the curated dir already excludes it (mirrors GLM's runtime gate).
    if (
      data.source_class === "private_client_field_intelligence" ||
      data.sensitivity === "internal_private"
    ) {
      console.log(`  [gate] skipped private doc: ${f}`);
      continue;
    }
    docs.push({ name: f, title: String(data.title ?? f), content });
  }
  return docs;
}

// ── Chunking strategies ───────────────────────────────────────────────────
type Chunk = { doc: string; content: string; tokenCount: number };

// Split markdown into alternating prose / table blocks (document order).
function splitBlocks(md: string): { type: "table" | "prose"; text: string }[] {
  const lines = md.split("\n");
  const isPipe = (l: string) => /^\s*\|.*\|\s*$/.test(l);
  const blocks: { type: "table" | "prose"; text: string }[] = [];
  let buf: string[] = [];
  let inTable = false;
  const flush = () => {
    if (buf.length) blocks.push({ type: inTable ? "table" : "prose", text: buf.join("\n") });
    buf = [];
  };
  for (const l of lines) {
    const pipe = isPipe(l);
    if (pipe !== inTable) {
      flush();
      inTable = pipe;
    }
    buf.push(l);
  }
  flush();
  return blocks;
}

// A real markdown table has a separator row like |---|---|.
function looksLikeTable(text: string): boolean {
  return text.split("\n").length >= 3 && /\|\s*:?-{2,}/.test(text);
}

async function chunkRecursiveTable(
  docs: Doc[],
  recursive: RecursiveChunker,
  table: TableChunker
): Promise<Chunk[]> {
  const chunks: Chunk[] = [];
  for (const doc of docs) {
    for (const block of splitBlocks(doc.content)) {
      if (block.type === "table" && looksLikeTable(block.text)) {
        try {
          for (const c of table.chunk(block.text)) {
            chunks.push({ doc: doc.name, content: c.text, tokenCount: c.tokenCount });
          }
          continue;
        } catch {
          /* fall through to recursive */
        }
      }
      if (!block.text.trim()) continue;
      for (const c of await recursive.chunk(block.text)) {
        chunks.push({ doc: doc.name, content: c.text, tokenCount: c.tokenCount });
      }
    }
  }
  return chunks;
}

async function chunkSemantic(docs: Doc[], semantic: SemanticChunker): Promise<Chunk[]> {
  const chunks: Chunk[] = [];
  for (const doc of docs) {
    if (!doc.content.trim()) continue;
    for (const c of await semantic.chunk(doc.content)) {
      chunks.push({ doc: doc.name, content: c.text, tokenCount: c.tokenCount });
    }
  }
  return chunks;
}

// ── Vector store (pglite) ─────────────────────────────────────────────────
const vecLit = (v: number[]) => `[${v.join(",")}]`;

async function loadStrategy(
  db: PGlite,
  tableName: string,
  chunks: Chunk[],
  embedder: Embedder
): Promise<void> {
  await db.exec(
    `DROP TABLE IF EXISTS ${tableName};
     CREATE TABLE ${tableName} (id serial primary key, doc text, content text, embedding vector(${embedder.dims}));`
  );
  const vecs = await embedder.embed(chunks.map((c) => c.content));
  for (let i = 0; i < chunks.length; i++) {
    await db.query(
      `INSERT INTO ${tableName} (doc, content, embedding) VALUES ($1, $2, $3::vector)`,
      [chunks[i].doc, chunks[i].content, vecLit(vecs[i])]
    );
  }
}

async function retrieve(
  db: PGlite,
  tableName: string,
  queryVec: number[],
  k = 5
): Promise<{ doc: string; content: string }[]> {
  const res = await db.query<{ doc: string; content: string }>(
    `SELECT doc, content FROM ${tableName} ORDER BY embedding <=> $1::vector LIMIT ${k}`,
    [vecLit(queryVec)]
  );
  return res.rows;
}

// ── Labeled estimator queries (expected source doc + key terms) ───────────
const QUERIES: { q: string; docs: string[]; terms: string[] }[] = [
  { q: "DFW gaffer day rate for the crew", docs: ["crew-rates.md"], terms: ["gaffer"] },
  { q: "ARRI Alexa camera package rental day rate", docs: ["research-camera-rental-rates.md", "equipment-rates.md"], terms: ["camera", "rental"] },
  { q: "SAG AFTRA day performer session scale rate", docs: ["research-sag-aftra-rates.md"], terms: ["sag"] },
  { q: "production fee and payroll burden markup percentage", docs: ["markup-and-burden.md"], terms: ["markup", "fee"] },
  { q: "color grade and online finishing post day rate", docs: ["post-production-rates.md", "research-post-formulas-deliverables.md"], terms: ["color", "grade"] },
  { q: "Texas film incentive and payroll tax credit", docs: ["research-incentives-payroll.md"], terms: ["incentive", "payroll"] },
  { q: "lighting grip truck package and expendables cost", docs: ["research-lighting-grip-expendables.md"], terms: ["grip", "expendables"] },
  { q: "location permit fee and studio stage rental", docs: ["research-locations-permits-studios.md"], terms: ["location", "permit"] },
  { q: "national commercial project archetype budget tier", docs: ["project-archetypes.md"], terms: ["archetype"] },
  { q: "general liability insurance and equipment floater", docs: ["research-vehicles-generators-insurance.md", "hidden-costs.md"], terms: ["insurance"] },
  { q: "social cutdown deliverable versioning spec", docs: ["delivery-specs.md", "research-post-formulas-deliverables.md"], terms: ["cutdown", "deliverable"] },
  { q: "regional rate modifier for LA and NYC markets", docs: ["regional-modifiers.md"], terms: ["regional", "market"] },
  { q: "budget allocation percentage by department", docs: ["budget-allocation.md"], terms: ["budget", "allocation"] },
  { q: "audit for missing estimate line items", docs: ["estimate-line-item-completeness-audit.md"], terms: ["line item"] },
  { q: "crew and equipment scope multiplier per shoot day", docs: ["crew-equipment-scope-multipliers.md"], terms: ["multiplier"] },
];

type Score = { recall: number; coverage: number };

async function scoreStrategy(
  db: PGlite,
  tableName: string,
  queryVecs: number[][],
  embedder: Embedder
): Promise<Score> {
  let recallSum = 0;
  let covSum = 0;
  for (let i = 0; i < QUERIES.length; i++) {
    const { docs, terms } = QUERIES[i];
    const rows = await retrieve(db, tableName, queryVecs[i], 5);
    const hitDocs = new Set(rows.map((r) => r.doc));
    recallSum += docs.some((d) => hitDocs.has(d)) ? 1 : 0;
    const blob = rows.map((r) => r.content).join(" ").toLowerCase();
    covSum += terms.filter((t) => blob.includes(t.toLowerCase())).length / terms.length;
  }
  return { recall: recallSum / QUERIES.length, coverage: covSum / QUERIES.length };
}

const avgTokens = (cs: Chunk[]) =>
  cs.length ? Math.round(cs.reduce((s, c) => s + c.tokenCount, 0) / cs.length) : 0;

// ── Main ──────────────────────────────────────────────────────────────────
async function main() {
  console.log(`\nChonkie chunking benchmark: Production Engine estimator RAG`);
  console.log(`Source: ${SRC}`);
  const docs = loadDocs();
  console.log(`Loaded ${docs.length} curated docs · chunkSize=${CHUNK_SIZE}\n`);

  const embedder = await makeEmbedder();
  console.log(`Embedder: ${embedder.name} (${embedder.dims}-d)\n`);

  // Build chunkers
  const recursive = await RecursiveChunker.create({ chunkSize: CHUNK_SIZE });
  const table = await TableChunker.create({ chunkSize: 8 });
  const semantic = await SemanticChunker.create({
    embeddings: embedder.embed,
    chunkSize: CHUNK_SIZE,
    threshold: 0.8,
  });

  console.log(`Chunking (recursive+table)...`);
  const rtChunks = await chunkRecursiveTable(docs, recursive, table);
  console.log(`  → ${rtChunks.length} chunks (avg ${avgTokens(rtChunks)} tok)`);

  console.log(`Chunking (semantic)...`);
  const semChunks = await chunkSemantic(docs, semantic);
  console.log(`  → ${semChunks.length} chunks (avg ${avgTokens(semChunks)} tok)\n`);

  // Vector store
  const db = await PGlite.create({ extensions: { vector } });
  await db.exec(`CREATE EXTENSION IF NOT EXISTS vector;`);
  console.log(`Embedding + loading chunks into pglite...`);
  await loadStrategy(db, "chunks_recursive_table", rtChunks, embedder);
  await loadStrategy(db, "chunks_semantic", semChunks, embedder);

  console.log(`Embedding ${QUERIES.length} queries + scoring retrieval...\n`);
  const queryVecs = await embedder.embed(QUERIES.map((x) => x.q));

  const rt = await scoreStrategy(db, "chunks_recursive_table", queryVecs, embedder);
  const sem = await scoreStrategy(db, "chunks_semantic", queryVecs, embedder);

  const fmtPct = (n: number) => `${(n * 100).toFixed(1)}%`;
  const composite = (s: Score) => (s.recall + s.coverage) / 2;

  console.log(`──────────────────────────────────────────────────────────────`);
  console.log(`RESULTS (k=5, ${QUERIES.length} queries)`);
  console.log(`──────────────────────────────────────────────────────────────`);
  console.log(`strategy            chunks  avgTok  recall@5  kwCov@5  composite`);
  const row = (name: string, cs: Chunk[], s: Score) =>
    `${name.padEnd(18)} ${String(cs.length).padStart(6)}  ${String(
      avgTokens(cs)
    ).padStart(6)}  ${fmtPct(s.recall).padStart(8)}  ${fmtPct(s.coverage).padStart(7)}  ${fmtPct(
      composite(s)
    ).padStart(9)}`;
  console.log(row("recursive+table", rtChunks, rt));
  console.log(row("semantic", semChunks, sem));
  console.log(`──────────────────────────────────────────────────────────────`);
  const winner = composite(rt) >= composite(sem) ? "recursive+table" : "semantic";
  console.log(`WINNER: ${winner}\n`);

  if (!process.env.OPENAI_API_KEY && !process.env.AI_GATEWAY_API_KEY) {
    console.log(
      `NOTE: ran on the local proxy embedder (no key). Production will re-embed\n` +
        `the winning strategy with text-embedding-3-small on the PE-owned DB.\n`
    );
  }
  await db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

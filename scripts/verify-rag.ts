/**
 * Direct proof that the runtime retrieval (lib/estimator-kb.ts) returns grounded
 * context from the ingested estimator_chunks. Run after the ingest.
 *
 * Run: set -a; . ./.env.local; set +a; npx tsx scripts/verify-rag.ts "<query>"
 */
import { getEstimatorContext } from "../lib/estimator-kb";

async function main() {
  const q =
    process.argv.slice(2).join(" ") ||
    "DFW gaffer day rate and ARRI Alexa camera rental plus color grade finishing for a 2-day national commercial";

  const ctx = await getEstimatorContext(q);
  console.log(`Query: ${q}\n`);
  console.log(`RAG context: ${ctx.length} chars retrieved`);
  console.log("─".repeat(64));
  console.log(ctx.slice(0, 1600));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * Route-level RAG smoke check for /api/estimates/ai.
 *
 * This proves the deployed estimator route can reach the Neon-backed
 * estimator_chunks table and build retrieval context. It intentionally stops
 * before model generation so the check stays bounded and cheap.
 *
 * Run:
 *   npm run smoke:rag
 *   ESTIMATES_AI_RAG_SMOKE_URL=https://production-engine.com/api/estimates/ai npm run smoke:rag
 */

const DEFAULT_URL = "http://localhost:3000/api/estimates/ai";
const DEFAULT_QUERY = [
  "DFW two-day commercial video estimate for an automotive shop.",
  "Include a DP, gaffer, small G&E package, ALEXA 35 camera package,",
  "sound mixer, producer pre-production, usage, color grade, and social cutdowns.",
].join(" ");

type SmokeResponse = {
  ok?: boolean;
  check?: string;
  code?: string;
  error?: string;
  connectionEnv?: string;
  chunks?: number;
  buckets?: number;
  contextChars?: number;
  topDocuments?: string[];
};

function getArgValue(name: string): string | null {
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  return null;
}

function getSmokeUrl(): string {
  return (
    getArgValue("--url") ||
    process.env.ESTIMATES_AI_RAG_SMOKE_URL ||
    process.env.RAG_SMOKE_URL ||
    DEFAULT_URL
  );
}

function getSmokeSecret(): string {
  return (
    getArgValue("--secret") ||
    process.env.ESTIMATES_AI_RAG_SMOKE_SECRET ||
    process.env.CRON_SECRET ||
    ""
  );
}

function getSmokeQuery(): string {
  return (
    getArgValue("--query") ||
    process.env.ESTIMATES_AI_RAG_SMOKE_QUERY ||
    DEFAULT_QUERY
  );
}

async function main() {
  const url = getSmokeUrl();
  const query = getSmokeQuery();
  const secret = getSmokeSecret();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-production-engine-rag-smoke": "1",
  };
  if (secret) headers["x-production-engine-rag-smoke-secret"] = secret;

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      mode: "quick",
      ragSmoke: true,
      messages: [
        {
          id: "rag-smoke-user-message",
          role: "user",
          parts: [{ type: "text", text: query }],
        },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });

  const raw = await response.text();
  let payload: SmokeResponse;
  try {
    payload = JSON.parse(raw) as SmokeResponse;
  } catch {
    throw new Error(
      `RAG smoke returned non-JSON HTTP ${response.status}: ${raw.slice(0, 500)}`
    );
  }

  if (!response.ok || payload.ok !== true) {
    const code = payload.code ? ` ${payload.code}` : "";
    const error = payload.error ? `: ${payload.error}` : "";
    throw new Error(`RAG smoke failed with HTTP ${response.status}${code}${error}`);
  }

  if (!payload.chunks || !payload.buckets || !payload.contextChars) {
    throw new Error(
      `RAG smoke returned an incomplete proof payload: ${JSON.stringify(payload)}`
    );
  }

  console.log("RAG smoke passed");
  console.log(`  url: ${url}`);
  console.log(`  connection env: ${payload.connectionEnv ?? "unknown"}`);
  console.log(`  chunks: ${payload.chunks}`);
  console.log(`  buckets: ${payload.buckets}`);
  console.log(`  context chars: ${payload.contextChars}`);
  if (payload.topDocuments?.length) {
    console.log(`  top documents: ${payload.topDocuments.join(", ")}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

import { getTenant } from "@/lib/tenant-context";
import { assertAiSpendAllowed, recordAiSpend, reserveAiSpend } from "@/lib/ai/spend-guard";
import { callCostMicroCents } from "@/lib/ai/model-pricing";
import { rateLimitGuardForKey } from "@/lib/rate-limit";
import { buildJevSearchRequest, JEV_SEARCH_MODEL, parseJevScores, prepareSearchCandidates, readSearchJson, sanitizeSearchText, SEARCH_MATCH_THRESHOLD, type SearchCandidate, type SearchScores } from "./jev-contract";

type SearchOptions = {
  env?: Record<string, string | undefined>;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  spendGate?: typeof assertAiSpendAllowed;
  meter?: typeof recordAiSpend;
  reserve?: typeof reserveAiSpend;
  rateGuard?: typeof rateLimitGuardForKey;
};

export async function scoreSearchCandidates(query: string, candidates: readonly SearchCandidate[], options: SearchOptions = {}): Promise<SearchScores> {
  const tenant = getTenant();
  const env = options.env ?? process.env;
  const key = env.TYPESAFE_API_KEY?.trim();
  const text = sanitizeSearchText(query);
  if (!tenant?.tenantId || !key || env.PE_JEV_SEARCH_ENABLED !== "true" || text.length < 2 || text.length > 300 || text.includes(key)) return {};
  const rows = prepareSearchCandidates(candidates, text);
  if (!rows.length) return {};
  try {
    const rate = await (options.rateGuard ?? rateLimitGuardForKey)(`jev-search:${tenant.tenantId}:${tenant.userId}`, { action: "jev-search", windowMs: 60_000, maxRequests: 20 });
    if (rate.blocked) return {};
    const scores: SearchScores = {};
    // Four bounded batches at most; sequential calls avoid a search fan-out.
    const deadline = AbortSignal.timeout(4500);
    const signal = options.signal ? AbortSignal.any([deadline, options.signal]) : deadline;
    for (let offset = 0; offset < rows.length; offset += 50) {
      if (signal.aborted) return {};
      const batch = rows.slice(offset, offset + 50);
      const body = JSON.stringify(buildJevSearchRequest(text, batch));
      if (Buffer.byteLength(body) > 64_000 || body.includes(key)) return {};
      const gate = await (options.spendGate ?? assertAiSpendAllowed)();
      // A credits workspace pays the worst case up front: every byte sent as a
      // token, and the most the 64 KB response read below can report.
      const reserved = await (options.reserve ?? reserveAiSpend)(gate, callCostMicroCents({ modelId: `typesafe/${JEV_SEARCH_MODEL}`, inputTokens: Buffer.byteLength(body), outputTokens: 64_000 }));
      let inputTokens = Math.ceil(Buffer.byteLength(body) / 2);
      // Reserve 32 tokens per typed answer until a response supplies evidence.
      let outputTokens = batch.length * 32;
      try {
        const response = await (options.fetcher ?? fetch)("https://api.typesafe.ai/v1/systemone", {
          method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body, signal, redirect: "error", cache: "no-store",
        });
        if (!response.ok) { await response.body?.cancel(); return {}; }
        const data = await readSearchJson(response, 64_000) as { usage?: { input_tokens?: number; output_tokens?: number } };
        outputTokens = Math.ceil(Buffer.byteLength(JSON.stringify(data)) / 2);
        const usage = data.usage;
        if (Number.isSafeInteger(usage?.input_tokens) && usage!.input_tokens! >= 0) inputTokens = usage!.input_tokens!;
        if (Number.isSafeInteger(usage?.output_tokens) && usage!.output_tokens! >= 0) outputTokens = usage!.output_tokens!;
        Object.assign(scores, parseJevScores(data, batch));
      } finally {
        // Failed calls are still metered. Missing usage uses byte estimates,
        // and a credits call settles against what it reserved.
        await (options.meter ?? recordAiSpend)(gate.bucket, { kind: "language", modelId: `typesafe/${JEV_SEARCH_MODEL}`, inputTokens, outputTokens }, reserved);
      }
    }
    return scores;
  } catch {
    // Search inputs/provider messages can contain private material. No raw logs.
    return {};
  }
}

/** Call with metadata fetched under the route's existing access/filter scope. */
export async function semanticSearchIds(query: string, candidates: readonly SearchCandidate[]): Promise<string[]> {
  const scores = await scoreSearchCandidates(query, candidates);
  return Object.keys(scores).filter(id => scores[id] >= SEARCH_MATCH_THRESHOLD).sort((a, b) => scores[b] - scores[a]);
}

export function jevSearchEnabled(): boolean {
  return process.env.PE_JEV_SEARCH_ENABLED === "true" && Boolean(process.env.TYPESAFE_API_KEY?.trim()) && Boolean(getTenant()?.tenantId);
}

// Three-path generations on complex briefs exceed 300s; fluid compute allows 800.
export const maxDuration = 800;

import {
  PUBLIC_ESTIMATOR_CLOSED_MESSAGE,
  creditExhaustionResponse,
  tenantStreamErrorMessage,
} from "@/lib/ai-stream-error";
import { convertToModelMessages } from "ai";
import type { UIMessage } from "ai";
import { getEstimatorContext } from "@/lib/estimator-kb";
import { ESTIMATOR_SYSTEM_PROMPT } from "@/lib/estimator-prompt";
import { respondWithEstimatorGeneration } from "@/lib/estimator-generate";
import { gateBriefWithJev, reviewEstimateScopeWithJev } from "@/lib/jev-core";
import { logError } from "@/lib/logger";
import { withPlatformAiScope } from "@/lib/platform-ai-scope";
import {
  marketingGlobalDailyCount,
  marketingRateLimitGuard,
} from "@/lib/marketing-rate-limit";

const RAG_SMOKE_HEADER = "x-production-engine-rag-smoke";
const RAG_SMOKE_SECRET_HEADER = "x-production-engine-rag-smoke-secret";
const RAG_SMOKE_NAME = "estimates-ai-rag-smoke";

type EstimateAiRequestBody = {
  mode?: unknown;
  messages?: unknown;
  ragSmoke?: unknown;
  smoke?: unknown;
  requireRag?: unknown;
};

function jsonResponse(payload: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function textResponse(text: string, status: number): Response {
  return new Response(text, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

function isRagSmokeRequest(request: Request, body: EstimateAiRequestBody): boolean {
  return (
    request.headers.get(RAG_SMOKE_HEADER) === "1" ||
    body.ragSmoke === true ||
    body.smoke === "rag" ||
    body.requireRag === true
  );
}

function getRagSmokeSecret(): string {
  return process.env.ESTIMATES_AI_RAG_SMOKE_SECRET || process.env.CRON_SECRET || "";
}

function getRequestSmokeSecret(request: Request): string {
  const explicit = request.headers.get(RAG_SMOKE_SECRET_HEADER);
  if (explicit) return explicit;

  const authorization = request.headers.get("authorization");
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? "";
}

/**
 * The platform operator holds the same secret as the RAG smoke lane. No
 * configured secret means no operator, never an open door.
 */
function isPlatformOperatorRequest(request: Request): boolean {
  const expectedSecret = getRagSmokeSecret();
  return expectedSecret !== "" && getRequestSmokeSecret(request) === expectedSecret;
}

function authorizeRagSmoke(request: Request): {
  failure: Response | null;
  includeDetails: boolean;
} {
  const expectedSecret = getRagSmokeSecret();
  if (!expectedSecret) {
    return { failure: null, includeDetails: process.env.VERCEL_ENV !== "production" };
  }

  if (getRequestSmokeSecret(request) !== expectedSecret) {
    return {
      failure: jsonResponse(
        {
          ok: false,
          check: RAG_SMOKE_NAME,
          code: "RAG_SMOKE_UNAUTHORIZED",
          error: "Invalid RAG smoke secret.",
        },
        401
      ),
      includeDetails: false,
    };
  }

  return { failure: null, includeDetails: true };
}

async function handleRagSmoke(request: Request, retrievalQuery: string): Promise<Response> {
  const smokeAuth = authorizeRagSmoke(request);
  if (smokeAuth.failure) return smokeAuth.failure;

  return jsonResponse(
    {
      ok: false,
      check: RAG_SMOKE_NAME,
      code: "RAG_BASELINE_DISABLED",
      error: "Tenant-runtime RAG is disabled until a curated Production Engine corpus is installed.",
      queryChars: retrievalQuery.length,
    },
    503,
  );
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { mode, messages } = body as { mode: string; messages: UIMessage[] };

    // Input validation
    if (!Array.isArray(messages) || messages.length === 0) {
      return new Response(
        JSON.stringify({ error: "Messages are required" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }
    if (mode !== "quick" && mode !== "guided") {
      return new Response(
        JSON.stringify({ error: "Mode must be 'quick' or 'guided'" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    // Concatenate ALL user messages for RAG retrieval (guided mode may have
    // the project description in an earlier message and just an answer in the latest)
    const userQuery = messages
      .filter((m) => m.role === "user")
      .flatMap((m) =>
        (m.parts ?? [])
          .filter((p): p is { type: "text"; text: string } => p.type === "text")
          .map((p) => p.text)
      )
      .join(" ");

    if (!userQuery.trim()) {
      return new Response(
        JSON.stringify({ error: "Please describe your project" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    // RAG smoke lane (npm run smoke:rag): retrieval-only proof payload,
    // stops before any model generation so the check stays bounded and cheap.
    if (isRagSmokeRequest(request, body as EstimateAiRequestBody)) {
      return handleRagSmoke(request, userQuery);
    }

    // No workspace pays for a call made here, so a visitor never runs a model
    // (lib/ai/spend-policy.ts). Refusing before the rate limits, retrieval and
    // the brief gate means a visitor costs nothing at all. Only the platform
    // operator may generate, and only inside PE_PLATFORM_AI_USD_CAP, which the
    // spend guard enforces at the model call.
    if (!isPlatformOperatorRequest(request)) {
      return textResponse(PUBLIC_ESTIMATOR_CLOSED_MESSAGE, 402);
    }

    return await withPlatformAiScope("public-estimator-operator", async () => {
      // Rate limits ride the shared ApiRateLimit ledger via the raw-pool
      // marketing helper: this stack must never import the scoped Prisma
      // client (see tests/platform/marketing-estimator-isolation.test.ts).
      const burstBlocked = await marketingRateLimitGuard(
        { action: "ai_estimate_public", windowMs: 15 * 60 * 1000, maxRequests: 10 },
        "Too many requests. Please try again later."
      );
      if (burstBlocked) return burstBlocked;

      const dailyBlocked = await marketingRateLimitGuard(
        { action: "estimator_daily", windowMs: 24 * 60 * 60 * 1000, maxRequests: 24 },
        "That is today's free limit. Come back tomorrow, or request a workspace to run unlimited estimates: production-engine.com/request-access"
      );
      if (dailyBlocked) return dailyBlocked;

      const globalLimit = Number(process.env.ESTIMATOR_DAILY_GLOBAL_LIMIT ?? 600);
      const globalCountToday = await marketingGlobalDailyCount("estimator_daily");
      if (globalCountToday >= globalLimit) {
        return textResponse(
          "The free estimator is cooling down for the day. Come back tomorrow.",
          429
        );
      }

      // Retrieve relevant KB context via RAG (degrade gracefully if unavailable)
      let ragContext = "";
      try {
        ragContext = await getEstimatorContext(userQuery);
      } catch (ragError) {
        logError({ route: "POST /api/estimates/ai (RAG)" }, ragError);
        // Continue without RAG, the system prompt has baseline rates
      }

      const model = process.env.ESTIMATOR_GENERATION_MODEL ?? "anthropic/claude-opus-4.7";

      return respondWithEstimatorGeneration({
        basePrompt: ESTIMATOR_SYSTEM_PROMPT,
        ragContext,
        messages: await convertToModelMessages(messages),
        mode,
        model,
        routeLabel: "POST /api/estimates/ai",
        sideEffectPolicy: "best_effort",
        // The public estimator has no tenant rate card to match against and no
        // producer to resolve a flagged line, so an unsourced line is disclosed
        // as an assumption rather than taking the whole estimate down. The
        // authenticated producer route deliberately keeps the default, "block".
        reviewSurface: "self_serve",
        gateBrief: (sourceText) => gateBriefWithJev(sourceText),
        reviewEstimate: reviewEstimateScopeWithJev,
        streamErrorMessage: tenantStreamErrorMessage,
        onError: (error) =>
          logError({ route: "POST /api/estimates/ai (parallel)" }, error),
      });
    });
  } catch (error) {
    logError({ route: "POST /api/estimates/ai" }, error);
    const paused = creditExhaustionResponse(error, "tenant");
    if (paused) return paused;
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}

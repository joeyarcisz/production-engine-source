import { gateBriefWithJev, reviewEstimateScopeWithJev } from "@/lib/ai/jev-scope-review";
import {
  creditExhaustionResponse,
  operatorStreamErrorMessage,
} from "@/lib/ai-stream-error";
import { withTenantRoute } from "@/lib/route-tenant";
// Three-path generations on complex briefs exceed 300s; fluid compute allows 800.
export const maxDuration = 800;

import { convertToModelMessages } from "ai";
import type { UIMessage } from "ai";
import { requireAdminUser } from "@/lib/admin-auth";
import { isPlatformOwner } from "@/lib/platform/access";
import {
  estimatorPrivateRetrievalForTenant,
  getEstimatorContext,
} from "@/lib/estimator-kb";
import { ESTIMATOR_SYSTEM_PROMPT } from "@/lib/estimator-prompt";
import { respondWithEstimatorGeneration } from "@/lib/estimator-generate";
import { logError } from "@/lib/logger";
import { createLlmTraceId, trackLlmGeneration } from "@/lib/server-analytics";

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof Response) return auth;
  const user = auth;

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

    // Retrieve relevant KB context via RAG (degrade gracefully if unavailable)
    let ragContext = "";
    try {
      ragContext = await getEstimatorContext(
        userQuery,
        12000,
        estimatorPrivateRetrievalForTenant(user.tenantId),
      );
    } catch (ragError) {
      logError({ route: "POST /api/estimates/ai (RAG)" }, ragError);
      // Continue without RAG, the system prompt has baseline rates
    }

    const model = process.env.ESTIMATOR_GENERATION_MODEL ?? "anthropic/claude-opus-4.7";
    const traceId = createLlmTraceId("admin-estimate-ai");
    const startedAt = Date.now();

    return await respondWithEstimatorGeneration({
      basePrompt: ESTIMATOR_SYSTEM_PROMPT,
      ragContext,
      messages: await convertToModelMessages(messages),
      mode,
      model,
      routeLabel: "POST /api/estimates/ai-panel",
      sideEffectPolicy: "best_effort",
      gateBrief: (sourceText) => gateBriefWithJev(sourceText),
      reviewEstimate: reviewEstimateScopeWithJev,
      streamErrorMessage: operatorStreamErrorMessage,
      priceCheckViewer: { showDollars: isPlatformOwner(user.id) },
      onEstimate: (_estimate, usage) => {
        trackLlmGeneration({
          distinctId: user.id,
          tenantId: user.tenantId,
          traceId,
          model,
          route: "POST /api/estimates/ai",
          feature: "admin_estimate_ai",
          surface: "admin",
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          latencyMs: Date.now() - startedAt,
          stream: true,
          extra: { mode, parallel: true },
        });
      },
      onError: (error) => {
        logError({ route: "POST /api/estimates/ai (stream)" }, error);
        trackLlmGeneration({
          distinctId: user.id,
          tenantId: user.tenantId,
          traceId,
          model,
          route: "POST /api/estimates/ai",
          feature: "admin_estimate_ai",
          surface: "admin",
          latencyMs: Date.now() - startedAt,
          stream: true,
          isError: true,
          error,
          extra: { mode, parallel: true },
        });
      },
    });
  } catch (error) {
    logError({ route: "POST /api/estimates/ai" }, error);
    const paused = creditExhaustionResponse(error, "operator");
    if (paused) return paused;
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

import { operatorStreamErrorMessage } from "@/lib/ai-stream-error";
import { withTenantRoute } from "@/lib/route-tenant";
export const maxDuration = 300;

import { streamText, convertToModelMessages } from "ai";
import type { UIMessage } from "ai";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { gateRequestWithJev } from "@/lib/ai/jev-scope-review";
import {
  buildScopeBriefContext,
  buildScopeBriefRagQuery,
} from "@/lib/scope-brief-context";
import {
  estimatorPrivateRetrievalForTenant,
  getEstimatorContext,
} from "@/lib/estimator-kb";
import { buildScopeEngineSystemPrompt } from "@/lib/scope-engine-prompt";
import { generateScopePacketTool, askScopeQuestionTool } from "@/lib/scope-engine-tools";
import { prisma } from "@/lib/prisma";
import { requireTenant, withTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { refuseIfBriefProjectClosed } from "@/lib/wrap-access";
import { buildScopeCorrectionBlock } from "@/lib/scope-engine-corrections";
import { buildScopeIntelligenceContext } from "@/lib/scope-intelligence-context";
import { buildScopeProductionRatesContext } from "@/lib/scope-production-rates-context";
import { createLlmTraceId, trackLlmGeneration } from "@/lib/server-analytics";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser();
  if (auth instanceof Response) return auth;
  const user = auth;

  const { id } = await params;

  // Before the try: its catch resets the brief to `draft`, a write.
  const closedRefusal = await refuseIfBriefProjectClosed(id, "regenerate its scope");
  if (closedRefusal) return closedRefusal;

  try {
    const brief = await prisma.brief.findFirst({
      where: { id, tenantId: user.tenantId },
    });
    if (!brief) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const recentCorrections = await prisma.brief.findMany({
      where: {
        tenantId: brief.tenantId,
        id: { not: id },
        scopeCorrectionNotes: { not: null },
      },
      orderBy: { scopeCorrectionAt: "desc" },
      take: 5,
      select: {
        title: true,
        scopeCorrectionNotes: true,
        scopeCorrectionAt: true,
      },
    });

    const correctionBlock = buildScopeCorrectionBlock({
      current: brief,
      recent: recentCorrections,
    });

    const body = await request.json();
    const { messages } = body as { messages: UIMessage[] };

    if (!Array.isArray(messages) || messages.length === 0) {
      return new Response(
        JSON.stringify({ error: "Messages are required" }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const gate = await gateRequestWithJev({
      purpose: "scope a video production from a client brief",
      request: brief.rawText.slice(0, 6000),
      checks: ["off_topic"],
    });
    if (!gate.proceed) {
      return NextResponse.json({ error: gate.message }, { status: 422 });
    }

    await prisma.brief.update({ where: { id }, data: { status: "analyzing" } });

    // Gather raw user text across messages for RAG retrieval. If the raw brief
    // text isn't in any user message yet, seed it so the estimator KB search
    // pulls relevant rate context.
    const userText = messages
      .filter((m) => m.role === "user")
      .flatMap((m) =>
        (m.parts ?? [])
          .filter((p): p is { type: "text"; text: string } => p.type === "text")
          .map((p) => p.text)
      )
      .join(" ");

    const seededUserText = [
      buildScopeBriefRagQuery(brief, userText),
      correctionBlock,
    ]
      .filter(Boolean)
      .join("\n\n");

    // Retrieve relevant KB context via RAG (degrade gracefully if unavailable).
    const [ragContext, scopeIntelligenceContext, productionRatesContext] = await Promise.all([
      getEstimatorContext(
        seededUserText,
        1400,
        estimatorPrivateRetrievalForTenant(brief.tenantId),
      ).catch((ragError) => {
        logError({ route: "POST /api/scope-engine/briefs/[id]/generate (RAG)" }, ragError);
        return "";
      }),
      buildScopeIntelligenceContext({
        query: seededUserText,
        profile: "scope_engine_missing_assumptions",
        maxChars: 3200,
        topK: 6,
        route: "POST /api/scope-engine/briefs/[id]/generate (scope-intelligence)",
      }),
      buildScopeProductionRatesContext({
        query: seededUserText,
        maxChars: 2600,
        includeRateMentions: false,
        topK: 5,
        route: "POST /api/scope-engine/briefs/[id]/generate (production-rates)",
      }),
    ]);

    // Always inject the original brief text into the system prompt. Without this
    // the model sees only whatever the client typed into the chat input (often
    // a short seed prompt like "generate the scope packet from the brief") and
    // has no access to brief.rawText, so it responds by asking the producer
    // to paste a brief, as if nothing had been submitted.
    const sourcePacket = buildScopeBriefContext({
    ...brief,
    // PE seam (C2): Brief rows store integer cents; the prompt-context
    // builder's budget params are whole dollars. Convert once here.
    budgetHint:
      brief.budgetHintCents != null ? Math.round(brief.budgetHintCents / 100) : null,
    budgetRangeMin:
      brief.budgetRangeMinCents != null
        ? Math.round(brief.budgetRangeMinCents / 100)
        : null,
    budgetRangeMax:
      brief.budgetRangeMaxCents != null
        ? Math.round(brief.budgetRangeMaxCents / 100)
        : null,
  });
    const briefBlock = [
      "",
      "",
      "INTAKE PACKET",
      sourcePacket,
      "Treat the intake packet above as the source of truth. Do NOT ask the producer to paste or re-send it. If a detail is missing, either make a reasonable assumption (and surface it in `assumptions`) or ask a single critical clarifying question via ask_scope_question.",
    ]
      .join("\n");

    // PE seam (C8): the donor prompts name GLM as the producing company;
    // multi-tenant prompts name THIS workspace.
    const tenantCompany =
      (await prisma.tenantConfig.findFirst({ select: { companyName: true } }))
        ?.companyName ?? "the production company";

    const systemPrompt =
      buildScopeEngineSystemPrompt(tenantCompany) +
      briefBlock +
      correctionBlock +
      "\n\nUse Scope Intelligence to decode client language, missing assumptions, scope risk, deliverable ambiguity, scope creep, red flags, and producer response posture. Use production-rates intelligence to catch modern content-capture, DAM/ecommerce/social/creator, vendor quote, usage, post-led, margin-risk, and client-safe estimate implications. Live brief facts still win over static retrieval." +
      (ragContext ? `\n\nRATE REFERENCE CONTEXT:\n${ragContext}` : "") +
      (scopeIntelligenceContext
        ? `\n\nSCOPE INTELLIGENCE KB:\n${scopeIntelligenceContext}`
        : "") +
      (productionRatesContext
        ? `\n\nPROJECT ENGINE PRODUCTION-RATES INTELLIGENCE:\n${productionRatesContext}`
        : "");

    const model = "anthropic/claude-sonnet-4.6";
    // streamText's callbacks fire while the response streams, which is after
    // this frame has returned. Capture the request's tenant context so the
    // status reset below still runs scoped rather than failing closed.
    const tenantCtx = requireTenant();
    const traceId = createLlmTraceId("scope-engine");
    const startedAt = Date.now();

    const result = streamText({
      model,
      system: systemPrompt,
      messages: await convertToModelMessages(messages),
      tools: {
        generate_scope_packet: generateScopePacketTool,
        ask_scope_question: askScopeQuestionTool,
      },
      onError: ({ error }) => {
        logError(
          { route: "POST /api/scope-engine/briefs/[id]/generate (stream)" },
          error,
        );
        // The `analyzing` stamp above is only cleared by the commit route or
        // the outer catch, and neither runs once the response has started
        // streaming. Without this the brief stays at `analyzing` and the
        // workspace never offers the run again. Fire and forget, inside the
        // captured tenant scope.
        void withTenant(tenantCtx, () =>
          prisma.brief.update({ where: { id }, data: { status: "draft" } }),
        ).catch((resetErr) =>
          logError(
            { route: "POST /api/scope-engine/briefs/[id]/generate (stream reset)" },
            resetErr,
          ),
        );
        trackLlmGeneration({
          distinctId: user.id,
          tenantId: user.tenantId,
          traceId,
          model,
          route: "POST /api/scope-engine/briefs/[id]/generate",
          feature: "scope_engine_generate",
          surface: "admin",
          briefId: id,
          latencyMs: Date.now() - startedAt,
          stream: true,
          isError: true,
          error,
        });
      },
      onFinish: ({ usage, steps }) => {
        trackLlmGeneration({
          distinctId: user.id,
          tenantId: user.tenantId,
          traceId,
          model,
          route: "POST /api/scope-engine/briefs/[id]/generate",
          feature: "scope_engine_generate",
          surface: "admin",
          briefId: id,
          inputTokens: usage?.inputTokens ?? undefined,
          outputTokens: usage?.outputTokens ?? undefined,
          latencyMs: Date.now() - startedAt,
          stream: true,
          toolCount: steps.reduce(
            (sum, step) => sum + (step.toolCalls?.length ?? 0),
            0,
          ),
          stepCount: steps.length,
        });
      },
    });

    return result.toUIMessageStreamResponse({ onError: operatorStreamErrorMessage });
  } catch (error) {
    logError({ route: "POST /api/scope-engine/briefs/[id]/generate" }, error);
    // If we set the brief to `analyzing` on entry and then errored out,
    // reset it back to `draft` so the row does not stay stuck in limbo.
    // The commit route will lift it to `ready` on a successful retry.
    try {
      await prisma.brief.update({
        where: { id },
        data: { status: "draft" },
      });
    } catch (resetErr) {
      logError(
        { route: "POST /api/scope-engine/briefs/[id]/generate (reset)" },
        resetErr,
      );
    }
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

import { generateText } from "ai";
import { gateRequestWithJev, JevGateRefusal } from "@/lib/ai/jev-scope-review";
import { withModelGatewayRetry } from "@/lib/model-gateway-retry";
import {
  buildScopeBriefContext,
  buildScopeBriefRagQuery,
} from "@/lib/scope-brief-context";
import {
  estimatorPrivateRetrievalForTenant,
  getEstimatorContext,
} from "@/lib/estimator-kb";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { buildScopeCorrectionBlock } from "@/lib/scope-engine-corrections";
import { buildScopeEngineSystemPrompt } from "@/lib/scope-engine-prompt";
import { generateFastScopePacketTool } from "@/lib/scope-engine-tools";
import { isScopePacketToolInput } from "@/lib/scope-engine-types";
import { persistScopePacket } from "@/lib/scope-engine-persistence";
import { buildScopeIntelligenceProductionDiagnostics } from "@/lib/scope-intelligence-production";
import { buildScopeIntelligenceContext } from "@/lib/scope-intelligence-context";
import { buildScopeProductionRatesContext } from "@/lib/scope-production-rates-context";

export const SCOPE_SEED_PROMPT =
  "Generate the scope packet from the brief above. Use the brief text verbatim, make reasonable assumptions, and do not ask a clarifying question. This request is coming from Build Estimate Draft, so produce the best workable packet now. Use scenario A for lean/fast, scenario B for the recommended base estimate, and scenario C for elevated scope.";

export async function generateAndPersistScopePacket(
  briefId: string,
  options: { status?: "ready" | "analyzing" } = {},
) {
  const brief = await prisma.brief.findFirst({ where: { id: briefId } });
  if (!brief) {
    const error = new Error("Brief not found");
    error.name = "BriefNotFoundError";
    throw error;
  }

  const gate = await gateRequestWithJev({
    purpose: "scope a video production from a client brief",
    request: brief.rawText.slice(0, 6000),
    checks: ["off_topic"],
  });
  if (!gate.proceed) throw new JevGateRefusal(gate.message, gate.reason);

  await prisma.brief.update({
    where: { id: briefId },
    data: { status: "analyzing" },
  });

  const recentCorrections = await prisma.brief.findMany({
    where: {
      tenantId: brief.tenantId,
      id: { not: briefId },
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
  const ragQuery = [buildScopeBriefRagQuery(brief, SCOPE_SEED_PROMPT), correctionBlock]
    .filter(Boolean)
    .join("\n\n");

  const [estimatorContext, scopeIntelligenceContext, productionRatesContext] = await Promise.all([
    getEstimatorContext(
      ragQuery,
      1400,
      estimatorPrivateRetrievalForTenant(brief.tenantId),
    ).catch((error) => {
      logError(
        { route: "scope-packet-generation:estimator-context" },
        error,
      );
      return "";
    }),
    buildScopeIntelligenceContext({
      query: ragQuery,
      profile: "scope_engine_missing_assumptions",
      maxChars: 3200,
      topK: 6,
      route: "scope-packet-generation:scope-intelligence-context",
    }),
    buildScopeProductionRatesContext({
      query: ragQuery,
      profile: "estimate_sanity_check",
      maxChars: 5200,
      includeRateMentions: true,
      topK: 10,
      route: "scope-packet-generation:production-rates-context",
    }),
  ]);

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
    "Treat the intake packet above as the source of truth. Do NOT ask the producer to paste or re-send it. If a detail is missing, make a reasonable assumption, surface it in `assumptions`, and continue.",
  ].join("\n");

  const intelligenceContext = [
    scopeIntelligenceContext
      ? `SCOPE INTELLIGENCE KB:\n${scopeIntelligenceContext}`
      : "",
    estimatorContext ? `RATE REFERENCE CONTEXT:\n${estimatorContext}` : "",
    productionRatesContext
      ? `PROJECT ENGINE PRODUCTION-RATES INTELLIGENCE:\n${productionRatesContext}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  // PE seam (C8): the donor prompts name GLM as the producing company;
  // multi-tenant prompts name THIS workspace.
  const tenantCompany =
    (await prisma.tenantConfig.findFirst({ select: { companyName: true } }))
      ?.companyName ?? "the production company";

  const systemPrompt =
    buildScopeEngineSystemPrompt(tenantCompany) +
    briefBlock +
    correctionBlock +
    "\n\nFAST SCOPE PACKET MODE: You must call generate_scope_packet. Do not call a clarifying-question tool. Produce a usable first-pass packet with explicit assumptions for missing facts. Keep the output compact: summary under 140 words, 6-8 assumptions, 5-7 exclusions, and 4-6 risks. Keep the classic packet fields complete and specific. Scenario A/B/C are financial estimating commitments, not just creative scope variants. Use Scope Intelligence to decode client language, missing assumptions, scope risk, deliverable ambiguity, scope creep, red flags, and producer response posture. Use production-rates intelligence and rate evidence to set each scenario's crew, shoot-day, post, usage, fee, insurance, contingency, and margin posture. Each scenario description must include a clear budget/rate posture and a realistic target dollar range when the brief budget or rate evidence supports one. Live brief facts still win over static retrieval." +
    (intelligenceContext ? `\n\n${intelligenceContext}` : "");

  const result = await withModelGatewayRetry(
    () =>
      generateText({
        model: "anthropic/claude-sonnet-4.6",
        system: systemPrompt,
        messages: [{ role: "user", content: SCOPE_SEED_PROMPT }],
        tools: { generate_scope_packet: generateFastScopePacketTool },
        toolChoice: "required",
        temperature: 0.25,
      }),
    { route: "scope-engine.packet" },
  );

  const toolCall = result.toolCalls.find(
    (call) => call.toolName === "generate_scope_packet",
  );
  if (!toolCall || !isScopePacketToolInput(toolCall.input)) {
    const error = new Error("Scope engine did not return a valid packet");
    error.name = "ScopePacketMissingError";
    throw error;
  }

  const packet = toolCall.input;
  const scopeIntelligence = buildScopeIntelligenceProductionDiagnostics(packet);
  const snapshot = await persistScopePacket({
    briefId,
    packet,
    model: "anthropic/claude-sonnet-4.6",
    scopeIntelligenceV2: scopeIntelligence.normalized,
    status: options.status,
  });

  return { snapshotId: snapshot.id, packet, scopeIntelligence };
}

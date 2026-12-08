import { reviewScopeWithJev, mergeScopeReviewWarnings } from "./ai/jev-scope-review";
import { generateText } from "ai";
import type { Prisma } from "@prisma/client";
import type { SessionUser } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { withModelGatewayRetry } from "@/lib/model-gateway-retry";
import { Events } from "@/lib/analytics-events";
import { PERCENT_RATE_TYPES } from "@/lib/catalog-constants";
import {
  recomputeEstimateTotalsAndSyncScenario,
  validatePercentUnitRate,
} from "@/lib/estimate-utils";
import { ESTIMATOR_SYSTEM_PROMPT } from "@/lib/estimator-prompt";
import {
  estimatorPrivateRetrievalForTenant,
  getEstimatorContext,
} from "@/lib/estimator-kb";
import { generateSingleEstimateTool } from "@/lib/estimator-tools";
import { generateEstimateNumberInTx } from "@/lib/estimate-number";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  buildScopeBriefContext,
  hasHardBudgetCeilingText,
} from "@/lib/scope-brief-context";
import {
  buildScenarioEstimateSanityCheck,
  formatDollar,
  type ScenarioDollarRange,
  type ScenarioEstimateSanityCheck,
} from "@/lib/scenario-estimate-sanity";
import {
  computeScenarioEstimateDraftTotal,
  normalizeScenarioEstimatePercentRates,
} from "@/lib/scenario-estimate-reconciliation";
import { finalizeEstimateIntegrity } from "@/lib/estimate-integrity";
import { resolveGlmEngagementPosture } from "@/lib/glm-engagement";
import { trackServerEvent } from "@/lib/server-analytics";
import type { EstimatorScopeHandoff } from "@/lib/scope-intelligence-v2";
import { buildEstimatorScopeHandoff } from "@/lib/scope-intelligence-v2";
import { buildGeneratedScopeIntelligenceEstimatorContext } from "@/lib/scope-intelligence-production";
import { buildScopeIntelligenceContext } from "@/lib/scope-intelligence-context";
import { buildScopeProductionRatesContext } from "@/lib/scope-production-rates-context";
import { buildScopeEstimateIdentity } from "@/lib/scope-estimate-handoff";

type GenerateTextArgs = Parameters<typeof generateText>[0];
type GenerateTextResult = Awaited<ReturnType<typeof generateText>>;

/**
 * The classifier and backoff this used to define privately now live in
 * lib/model-gateway-retry.ts, unchanged in behaviour, so the estimator and
 * every other awaited model call get the same protection this path always had.
 *
 * In lib/, not lib/ai/, and the distinction is enforced: the public marketing
 * estimator may not reach lib/ai/ anywhere in its import closure
 * (tests/platform/marketing-estimator-isolation.test.ts). This comment still
 * named the lib/ai/ path it was moved out of.
 */
function generateTextWithTransientRetry({
  args,
  route,
}: {
  args: GenerateTextArgs;
  route: string;
}): Promise<GenerateTextResult> {
  return withModelGatewayRetry(() => generateText(args), { route });
}

export interface ScenarioEstimateResult {
  estimateId: string;
  estimateNumber: string;
  /** Whole dollars (API/UI payload domain), not cents. */
  total: number;
  lineItemCount: number;
  scenarioTargetRange: ScenarioDollarRange | null;
  estimateSanityCheck: ScenarioEstimateSanityCheck;
}

/**
 * Parse a budget anchor (whole dollars) from raw brief text when the brief has
 * no structured budgetRangeMax. Keyword-gated; ignores floor-only figures
 * ("$X plus"). Mirrors the validated scope-estimator eval reconciliation anchor.
 */
function parseBudgetAnchorFromText(text: string): number | null {
  if (
    !/\b(budget|benchmark|guidance|realistic|spend|do not exceed|not exceed|\bcap\b)\b/i.test(
      text,
    )
  ) {
    return null;
  }
  const nums: number[] = [];
  for (const m of text.matchAll(/\$\s?([\d][\d,]{2,})/g)) {
    const v = Number(m[1].replace(/,/g, ""));
    if (v >= 1000) nums.push(v);
  }
  if (!nums.length) return null;
  const floorOnly =
    /(plus|or more|starting at|upwards|and up)\b/i.test(text) &&
    !/\bto \$|\brange\b|between|benchmark|guidance|not exceed|\bcap\b/i.test(text);
  if (floorOnly) return null;
  return Math.max(...nums);
}

export function alignEstimateWarningsToFinalTotal(
  warnings: string[],
  finalTotal: number,
): string[] {
  const finalTotalText = formatDollar(finalTotal);
  return warnings.map((warning) =>
    warning
      .replace(
        /\bestimate\s*\(\s*(?:~|approximately|about|around|roughly)?\s*\$[\d,]+(?:\.\d+)?\s*\)/gi,
        () => `estimate (server-computed total ${finalTotalText})`,
      )
      .replace(
        /\b(draft\s+estimate|estimate)\s+(?:totals?|totaled|comes\s+to|is|of)\s+(?:~|approximately|about|around|roughly)?\s*\$[\d,]+(?:\.\d+)?/gi,
        (_match, label: string) => `${label} total is ${finalTotalText}`,
      ),
  );
}

export async function generateEstimateForScenario({
  briefId,
  scenarioId,
  user,
  generatedScopeIntelligenceHandoff,
}: {
  briefId: string;
  scenarioId: string;
  user: SessionUser;
  generatedScopeIntelligenceHandoff?: EstimatorScopeHandoff | null;
}): Promise<ScenarioEstimateResult> {
  const scenario = await prisma.bidScenario.findFirst({
    where: { id: scenarioId },
    include: {
      brief: {
        include: {
          scopeSnapshots: {
            where: { supersededById: null },
            orderBy: { createdAt: "desc" },
            take: 1,
            include: {
              assumptions: { orderBy: { sortOrder: "asc" } },
              exclusions: { orderBy: { sortOrder: "asc" } },
              risks: true,
              deliverableMatrix: true,
            },
          },
        },
      },
    },
  });

  if (!scenario || scenario.briefId !== briefId) {
    const error = new Error("Scenario not found");
    error.name = "ScenarioNotFoundError";
    throw error;
  }

  // PE seam (C8): the donor prompt names its own company;
  // multi-tenant prompts name THIS workspace. glmEngagement stays as the
  // tool-schema FIELD name (API contract), prose is parameterized.
  const tenantConfig = await prisma.tenantConfig.findFirst({
    select: { companyName: true, homeMarket: true },
  });
  const tenantCompany = tenantConfig?.companyName ?? "the production company";
  const snap = scenario.brief.scopeSnapshots[0];
  if (!snap) {
    const error = new Error("No active scope snapshot. Generate a scope packet first.");
    error.name = "ScopeSnapshotMissingError";
    throw error;
  }

  const deliverableRows = snap.deliverableMatrix[0]?.rows as
    | Array<{
        platform?: string;
        runtime?: string;
        aspect?: string;
        language?: string;
      }>
    | null
    | undefined;

  const deliverableSummary = deliverableRows
    ? deliverableRows
        .map(
          (r) =>
            `- ${r.platform ?? "?"} | ${r.runtime ?? "?"} | ${r.aspect ?? "?"} | ${
              r.language ?? "?"
            }`,
        )
        .join("\n")
    : "No deliverable matrix";
  // Use the explicitly-passed handoff (the one-click Build Estimate Draft
  // path), otherwise rebuild it from the ScopeIntelligenceV2 packet persisted
  // on the active snapshot, so EVERY estimate path is grounded in scope
  // intelligence, not just the draft. Degrades to "" when no packet was
  // persisted (legacy briefs), so there is no regression.
  const resolvedScopeIntelligenceHandoff =
    generatedScopeIntelligenceHandoff ??
    (snap.scopeIntelligenceV2
      ? buildEstimatorScopeHandoff({
          title: scenario.brief.title,
          summary: snap.summary ?? undefined,
          market: snap.market ?? undefined,
          projectType: snap.projectType ?? undefined,
          shootDays: snap.shootDays ?? undefined,
          confidence: snap.confidence ?? undefined,
          assumptions: snap.assumptions.map((a) => ({ text: a.text })),
          exclusions: snap.exclusions.map((e) => ({ text: e.text })),
          risks: snap.risks.map((r) => ({ text: r.text })),
          scopeIntelligence: snap.scopeIntelligenceV2,
        })
      : null);
  const generatedScopeIntelligenceContext =
    buildGeneratedScopeIntelligenceEstimatorContext(
      resolvedScopeIntelligenceHandoff,
    );
  const rawBriefContext = buildScopeBriefContext({
    title: scenario.brief.title,
    rawText: scenario.brief.rawText,
    market: scenario.brief.market,
    projectType: scenario.brief.projectType,
    projectTypeHint: scenario.brief.projectTypeHint,
    intakeStage: scenario.brief.intakeStage,
    clientName: scenario.brief.clientName,
    agency: scenario.brief.agency,
    primaryContactName: scenario.brief.primaryContactName,
    primaryContactEmail: scenario.brief.primaryContactEmail,
    primaryContactPhone: scenario.brief.primaryContactPhone,
    proposalDueDate: scenario.brief.proposalDueDate,
    targetStartDate: scenario.brief.targetStartDate,
    targetEndDate: scenario.brief.targetEndDate,
    deliveryDeadline: scenario.brief.deliveryDeadline,
    scheduleFlexibility: scenario.brief.scheduleFlexibility,
    // PE seam (C2): the DB stores integer cents; the prompt domain is dollars.
    // Convert exactly once here, where the values leave the DB row.
    budgetHint:
      scenario.brief.budgetHintCents != null
        ? Math.round(scenario.brief.budgetHintCents / 100)
        : null,
    budgetKnown: scenario.brief.budgetKnown,
    budgetRangeMin:
      scenario.brief.budgetRangeMinCents != null
        ? Math.round(scenario.brief.budgetRangeMinCents / 100)
        : null,
    budgetRangeMax:
      scenario.brief.budgetRangeMaxCents != null
        ? Math.round(scenario.brief.budgetRangeMaxCents / 100)
        : null,
  });
  const producerCorrectionNotes = scenario.brief.scopeCorrectionNotes
    ? `PRODUCER CORRECTION NOTES:\n${scenario.brief.scopeCorrectionNotes}`
    : "";
  // Whole DOLLARS (cents/100): compared against dollar-domain totals and
  // printed into dollar-domain prompt/warning text below.
  const hardBudgetCap =
    scenario.brief.budgetRangeMaxCents != null &&
    hasHardBudgetCeilingText(
      [scenario.brief.rawText, scenario.description].filter(Boolean).join("\n"),
    )
      ? Math.round(scenario.brief.budgetRangeMaxCents / 100)
      : null;
  const budgetCapContract =
    hardBudgetCap != null
      ? `HARD BUDGET CAP: Do not generate a saved estimate above $${hardBudgetCap.toLocaleString("en-US")} unless the estimate explicitly flags the cap as impossible.`
      : "";
  const scenarioTargetRange: ScenarioDollarRange | null = null;
  const sourcePriorityContract = [
    "SOURCE PRIORITY CONTRACT:",
    "1. Producer correction notes and explicit raw client brief facts win.",
    "2. Active scope snapshot and scenario posture are working interpretations.",
    "3. Retrieval context may supply rates and comparable patterns, but must not add capture, crew, gear, safety, travel, usage, or budget scope that the raw brief or approved snapshot excludes.",
    "4. If shootDays is 0 or the source says no new production/new capture, do not add shoot crew, production gear, drone capture, location, catering, mileage, production insurance, or set production lines unless scenario notes explicitly request new capture.",
    "5. If the brief says event, conference, keynote, panel, session, or archive, preserve that context in the relevant producer, capture, edit, and deliverable line-item names; do not flatten event work into generic shoot-day or recap labels.",
    budgetCapContract,
    "OUTPUT DISCIPLINE: Keep line-item notes to one short sentence. Keep warnings to 8 or fewer and assumptions to 10 or fewer. Prefer 16-22 meaningful line items over a bloated estimate.",
  ].join("\n");

  // Workspace engagement contract. A major estimator failure mode is pricing
  // the tenant as the prime producer (full crew, insurance, fee, contingency)
  // when it is actually a hired vendor supplying only gear + an operator to
  // another production company. The scope assumptions/exclusions already carry
  // the tenant's role; this makes the estimator act on it and sets the
  // compatibility tool field glmEngagement.
  const glmEngagementContract = [
    `${tenantCompany.toUpperCase()} ENGAGEMENT (DECIDE BEFORE PRICING):`,
    `Decide whether ${tenantCompany} is the PRIME_PRODUCTION company on this job or a HIRED_VENDOR working under another producer, and set the glmEngagement field on generate_estimate accordingly. The scope assumptions and exclusions above already describe ${tenantCompany}'s role; read them first.`,
    `If ${tenantCompany} is a HIRED_VENDOR (engaged by another production company, the client's own production team, or a lead agency acting as producer, to supply only gear and/or an operator/DP): price ONLY ${tenantCompany}-supplied gear at ${tenantCompany}'s rental rate and ${tenantCompany}'s own labor. Do NOT add producer, coordinator, additional crew, gaffer, grip, lighting or grip packages ${tenantCompany} does not own, craft services, catering, expendables, media/data management, locations, permits, production insurance, contingency, or production fee. Those belong to the company that hired ${tenantCompany}. Do NOT invent gear ${tenantCompany} does not own and do NOT add a second camera. Do NOT pad with unsupported scope; a hired-vendor estimate is legitimately small (often three to eight lines).`,
    `If ${tenantCompany} is the PRIME_PRODUCTION company, build the estimate normally per the scenario posture.`,
  ].join("\n");

  const userDescription = [
    `Project: ${scenario.brief.title}`,
    `Scenario: ${scenario.label.toUpperCase()}: ${scenario.title}`,
    scenario.description ? `Scenario notes: ${scenario.description}` : "",
    "",
    sourcePriorityContract,
    "",
    glmEngagementContract,
    "",
    rawBriefContext,
    producerCorrectionNotes,
    "",
    `Market: ${snap.market ?? scenario.brief.market ?? tenantConfig?.homeMarket ?? "Market not specified"}`,
    `Project type: ${snap.projectType ?? "Commercial"}`,
    `Base scope shoot days: ${snap.shootDays ?? 1}`,
    "Scenario label contract: A = lean/fast, B = recommended base, C = elevated. If the scenario notes specify a different day count, crew posture, gear posture, or post posture than the base scope, the scenario notes win.",
    generatedScopeIntelligenceContext,
    "",
    "Scope summary:",
    snap.summary,
    "",
    "Assumptions:",
    ...snap.assumptions.map((a) => `- ${a.text}`),
    "",
    "Exclusions:",
    ...snap.exclusions.map((e) => `- ${e.text}`),
    "",
    "Deliverables:",
    deliverableSummary,
    "",
    "Generate a complete production estimate for this scenario. Use the scope assumptions, deliverables, and scenario posture as your inputs. Apply the estimator's post-led editorial judgment when there is no shoot or when the scope is primarily post. Include payroll burden, production fee, insurance, and contingency when the scope facts actually justify those lines. Call generate_estimate immediately with a full line-item breakdown.",
  ]
    .filter(Boolean)
    .join("\n");
  const ragQuery = [
    sourcePriorityContract,
    rawBriefContext,
    producerCorrectionNotes,
    scenario.description ? `Scenario notes: ${scenario.description}` : "",
    `Market: ${snap.market ?? scenario.brief.market ?? tenantConfig?.homeMarket ?? "Market not specified"}`,
    `Project type: ${snap.projectType ?? scenario.brief.projectType ?? scenario.brief.projectTypeHint ?? "Commercial"}`,
    `Approved/active scope shoot days: ${snap.shootDays ?? 1}`,
    "Scope summary:",
    snap.summary,
    "Assumptions:",
    ...snap.assumptions.map((a) => `- ${a.text}`),
    "Exclusions:",
    ...snap.exclusions.map((e) => `- ${e.text}`),
    "Deliverables:",
    deliverableSummary,
  ]
    .filter(Boolean)
    .join("\n");

  const [ragContext, scopeIntelligenceContext, productionRatesContext] = await Promise.all([
    getEstimatorContext(
      ragQuery,
      1800,
      estimatorPrivateRetrievalForTenant(scenario.brief.tenantId ?? user.tenantId),
    ).catch((ragError) => {
      logError(
        {
          route:
            "generateEstimateForScenario (scope-engine estimate draft RAG)",
        },
        ragError,
      );
      return "";
    }),
    buildScopeIntelligenceContext({
      query: ragQuery,
      profile: "estimator_risk_screen",
      maxChars: 3200,
      topK: 6,
      route: "generateEstimateForScenario (scope-intelligence context)",
    }),
    buildScopeProductionRatesContext({
      query: ragQuery,
      profile: "estimate_sanity_check",
      maxChars: 3200,
      topK: 6,
      route: "generateEstimateForScenario (production-rates context)",
    }),
  ]);

  const systemPrompt =
    ESTIMATOR_SYSTEM_PROMPT +
    "\n\nMODE: Scenario-direct. Generate immediately from the provided scope packet. You MUST call the generate_estimate tool. If a validated generated Scope Packet V2 handoff is provided, use it as non-approved scope intelligence context for scale, budget floor, shoot-day logic, complexity, required families, prohibited cuts, safety, post, usage/payment, and scenario strategy. Do not treat generated V2 as producer-approved truth. Use Scope Intelligence to catch client-language risk, missing assumptions, deliverable ambiguity, scope creep, rights/usage ambiguity, and producer response boundaries before pricing. Use Project Engine production-rates intelligence for modern content-capture, DAM/ecommerce/social/creator, vendor quote, usage, post-led, margin, fee, payroll, overage, and client-safe estimate posture. Live brief and active scope facts still win." +
    (ragContext ? `\n\nRATE REFERENCE CONTEXT:\n${ragContext}` : "") +
    (scopeIntelligenceContext
      ? `\n\nSCOPE INTELLIGENCE KB:\n${scopeIntelligenceContext}`
      : "") +
    (productionRatesContext
      ? `\n\nPROJECT ENGINE PRODUCTION-RATES INTELLIGENCE:\n${productionRatesContext}`
      : "");

  const result = await generateTextWithTransientRetry({
    route: "generateEstimateForScenario (initial estimate generation)",
    args: {
      model: "anthropic/claude-sonnet-4.6",
      system: systemPrompt,
      messages: [{ role: "user", content: userDescription }],
      tools: { generate_estimate: generateSingleEstimateTool },
      toolChoice: "required",
      temperature: 0.3,
    },
  });

  const toolCall = result.toolCalls.find((c) => c.toolName === "generate_estimate");
  if (!toolCall) {
    const error = new Error("Estimator did not return structured output");
    error.name = "EstimatorToolMissingError";
    throw error;
  }

  let estimateData = toolCall.input as {
    title: string;
    shootDays: number;
    projectType: string;
    market: string;
    confidence: "high" | "medium" | "low";
    glmEngagement?: {
      posture?: string;
      glmProvides?: string;
      reasoning?: string;
    };
    lineItems: Array<{
      name: string;
      // Mirrors the Zod enum in lib/estimator-tools.ts. Keep in sync.
      category:
        | "ABOVE_THE_LINE"
        | "PRE_PRO"
        | "CREW"
        | "LOCATION"
        | "TRAVEL"
        | "TALENT"
        | "MATERIALS"
        | "STUDIO"
        | "ART_DEPARTMENT"
        | "GEAR"
        | "VEHICLE"
        | "CATERING"
        | "SAFETY"
        | "EDITORIAL"
        | "VFX"
        | "AUDIO_POST"
        | "COLOR"
        | "GRAPHICS"
        | "MUSIC"
        | "RIGHTS"
        | "DATA_SERVICES"
        | "DELIVERABLES"
        | "PRODUCTION_FEE"
        | "INSURANCE"
        | "PAYROLL"
        | "POST";
      department: string;
      rateType:
        | "DAY"
        | "HOUR"
        | "FLAT"
        | "PER_MILE"
        | "PERCENT_OF_TOTAL"
        | "PERCENT_OF_BTL"
        | "PERCENT_OF_PAYROLL";
      unitRate: number;
      quantity: number;
      days: number;
      lineTotal: number;
      notes: string | null;
      baseRate?: number;
      markupPercent?: number;
      isOwnerLabor?: boolean;
    }>;
    warnings: string[];
    assumptions: string[];
  };

  const appendPercentRateNormalizationWarning = (lineNames: string[]): void => {
    if (!lineNames.length) return;
    const warning =
      "Estimator guardrail: normalized generated fractional percentage rates to whole-percent catalog values before final pricing.";
    if (!estimateData.warnings.includes(warning)) {
      estimateData.warnings = [...estimateData.warnings, warning];
    }
  };

  appendPercentRateNormalizationWarning(
    normalizeScenarioEstimatePercentRates(estimateData).normalizedLineNames,
  );

  for (let i = 0; i < estimateData.lineItems.length; i++) {
    const li = estimateData.lineItems[i];
    const percentRateError = validatePercentUnitRate(li.rateType, li.unitRate);
    if (percentRateError) {
      const error = new Error(`Generated estimate line ${i + 1}: ${percentRateError}`);
      error.name = "EstimatorPercentRateError";
      throw error;
    }
  }

  // Resolve the tenant's engagement posture from the model's declaration, the
  // producer correction notes, and a conservative read of the brief text.
  const engagement = resolveGlmEngagementPosture({
    modelPosture: estimateData.glmEngagement?.posture,
    correctionNotes: scenario.brief.scopeCorrectionNotes,
    briefText: [
      scenario.brief.rawText,
      scenario.description,
      snap.summary,
      ...snap.assumptions.map((a) => a.text),
      ...snap.exclusions.map((e) => e.text),
    ]
      .filter(Boolean)
      .join("\n"),
    companyName: tenantCompany,
  });

  // Budget reconciliation pass: if the draft total overshoots a stated client
  // budget or benchmark by more than 10%, ask the model to revise the line items
  // down before persisting. The brief's structured budgetRangeMax (whole dollars)
  // is the primary anchor; a benchmark stated in the raw brief text is the
  // fallback. This mirrors the scope-estimator eval reconciliation pass that took
  // the golden set from mean +34.6% over to +6.8% over (8/10 in range). The
  // existing hard-cap warning below remains as a backstop.
  const computeMemTotal = (items: typeof estimateData.lineItems): number => {
    return computeScenarioEstimateDraftTotal(items);
  };
  const applyRevisedEstimateData = (revised: typeof estimateData): boolean => {
    const normalization = normalizeScenarioEstimatePercentRates(revised);
    const revisedValid =
      Array.isArray(revised.lineItems) &&
      revised.lineItems.length > 0 &&
      revised.lineItems.every(
        (li) => !validatePercentUnitRate(li.rateType, li.unitRate),
      );
    if (!revisedValid) return false;

    estimateData = {
      ...estimateData,
      lineItems: revised.lineItems,
      warnings: revised.warnings,
      assumptions: revised.assumptions,
      title: revised.title,
      shootDays: revised.shootDays,
      projectType: revised.projectType,
      market: revised.market,
      confidence: revised.confidence,
    };
    appendPercentRateNormalizationWarning(normalization.normalizedLineNames);
    return true;
  };
  // Whole DOLLARS (cents/100): compared against the dollar-domain draft total.
  const clientBudgetReconcileAnchor =
    scenario.brief.budgetKnown &&
    scenario.brief.budgetRangeMaxCents != null
      ? Math.round(scenario.brief.budgetRangeMaxCents / 100)
      : null;
  const reconcileAnchorHigh =
    clientBudgetReconcileAnchor ??
    parseBudgetAnchorFromText(
      [scenario.brief.rawText, scenario.description].filter(Boolean).join("\n"),
    );
  if (reconcileAnchorHigh != null) {
    const draftTotal = computeMemTotal(estimateData.lineItems);
    if (draftTotal > reconcileAnchorHigh * 1.1) {
      try {
        const reviseResult = await generateTextWithTransientRetry({
          route: "generateEstimateForScenario (budget reconciliation)",
          args: {
            model: "anthropic/claude-sonnet-4.6",
            system: systemPrompt,
            messages: [
              {
                role: "user",
                content:
                  userDescription +
                  `\n\nREVISION REQUIRED: your draft estimate totals $${draftTotal.toLocaleString("en-US")}, but the client's stated budget/benchmark is $${reconcileAnchorHigh.toLocaleString("en-US")}. Revise the line items so the recommended total lands at or within 10% of $${reconcileAnchorHigh.toLocaleString("en-US")}. Reduce producer/creative/crew day counts to track the shoot, collapse or drop non-essential lines, price cutdowns and aspect-ratio versions as derivatives, and apply exactly one production fee. Keep every genuinely required safety, compliance, and approval line. Call generate_estimate again with the revised full breakdown.`,
              },
            ],
            tools: { generate_estimate: generateSingleEstimateTool },
            toolChoice: "required",
            temperature: 0.3,
          },
        });
        const reviseCall = reviseResult.toolCalls.find(
          (c) => c.toolName === "generate_estimate",
        );
        if (reviseCall) {
          applyRevisedEstimateData(reviseCall.input as typeof estimateData);
        }
      } catch (reconcileErr) {
        logError(
          { route: "generateEstimateForScenario (budget reconciliation)" },
          reconcileErr,
        );
      }
    }
  }

  const authoritativeGuardrailSourceText = [
    scenario.brief.title,
    scenario.brief.rawText,
    scenario.brief.scopeCorrectionNotes
      ? `Producer correction notes: ${scenario.brief.scopeCorrectionNotes}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  const workingGuardrailSourceText = [
    authoritativeGuardrailSourceText,
    scenario.title,
    scenario.description,
    snap.summary,
    ...snap.assumptions.map((a) => a.text),
    ...snap.exclusions.map((e) => e.text),
    deliverableSummary,
  ]
    .filter(Boolean)
    .join("\n");
  // Surface the workspace's engagement posture so the producer can catch a
  // misread. When the workspace is a hired vendor, spell out that excluded
  // overhead belongs to the hiring production company.
  if (engagement.posture === "hired_vendor") {
    const vendorWarning =
      `${tenantCompany} is engaged as a HIRED VENDOR on this job: this estimate prices only ${tenantCompany}-supplied gear and labor. Producer, additional crew, craft, expendables, media management, production insurance, production fee, and contingency belong to the hiring production company. Confirm ${tenantCompany}'s role before sending.`;
    if (!estimateData.warnings.includes(vendorWarning)) {
      estimateData.warnings = [...estimateData.warnings, vendorWarning];
    }
  } else if (engagement.heuristicHiredVendor) {
    const vendorHintWarning =
      `This brief reads like a hired-vendor engagement (${tenantCompany} supplying gear or an operator under another producer), so the estimate was not padded with unsupported scope. Confirm whether ${tenantCompany} is producing the job or only supplying gear and labor.`;
    if (!estimateData.warnings.includes(vendorHintWarning)) {
      estimateData.warnings = [...estimateData.warnings, vendorHintWarning];
    }
  }

  const finalizedEstimate = finalizeEstimateIntegrity({
    estimate: estimateData,
    authoritativeSourceText: authoritativeGuardrailSourceText,
    workingSourceText: workingGuardrailSourceText,
    routeLabel: "generateEstimateForScenario",
    scenarioLabel: scenario.label,
    glmEngagementPosture: engagement.posture,
  });
  estimateData = finalizedEstimate;
  const estimateGuardrails =
    finalizedEstimate.integrity.guardrails[scenario.label];

  // Percent lines (PERCENT_OF_TOTAL etc.) get lineTotal=0 at create time;
  // the post-create recompute below resolves them against the final non-
  // percent base. Trusting the model's computed lineTotal for percent lines
  // is what produced the contingency-and-fee drift before Phase C.
  const isPercentLine = (rt: string): boolean =>
    (PERCENT_RATE_TYPES as string[]).includes(rt);

  const scopeReview = await reviewScopeWithJev({
    sourceText: authoritativeGuardrailSourceText,
    candidate: {
      proposedLineItems: estimateData.lineItems.map(item => ({ name: item.name, notes: item.notes })),
      assumptions: estimateData.assumptions,
    },
  });
  estimateData.warnings = mergeScopeReviewWarnings(estimateData.warnings, scopeReview);

  const notes = {
    source: "scope_engine_bridge",
    scenarioLabel: scenario.label,
    glmEngagement: {
      posture: engagement.posture,
      source: engagement.source,
      heuristicHiredVendor: engagement.heuristicHiredVendor,
      glmProvides: estimateData.glmEngagement?.glmProvides ?? null,
      reasoning: estimateData.glmEngagement?.reasoning ?? null,
    },
    projectType: estimateData.projectType,
    market: estimateData.market,
    confidence: estimateData.confidence,
    estimateGuardrails,
    integrity: finalizedEstimate.integrity,
    warnings: estimateData.warnings,
    assumptions: estimateData.assumptions,
  };

  let estimateSanityCheck = buildScenarioEstimateSanityCheck({
    scenarioLabel: scenario.label,
    targetRange: scenarioTargetRange,
    total: 0,
  });
  const estimate = await prisma.$transaction(async (tx) => {
    const estimateNumber = await generateEstimateNumberInTx(tx, user.tenantId);
    const created = await tx.estimate.create({
      data: {
        tenantId: user.tenantId,
        // PE spine: estimates inherit the brief's client, link the brief, and
        // carry the rest of the brief's identity with the money. This create
        // used to stop at the client and the brief, so an estimate generated
        // from a brief opened with no contact, no opportunity, no project and
        // no dates, all of which the producer had already entered one row
        // away. lib/scope-estimate-handoff.ts owns what travels.
        ...buildScopeEstimateIdentity(scenario.briefId, scenario.brief),
        estimateNumber,
        title: `${scenario.brief.title}: Scenario ${scenario.label.toUpperCase()}`,
        status: "DRAFT",
        shootDays: estimateData.shootDays,
        totalCents: 0,
        notes: JSON.stringify(notes),
        lineItems: {
          create: estimateData.lineItems.map((li, idx) => ({
            tenantId: user.tenantId,
            name: li.name,
            category: li.category,
            department: li.department,
            rateType: li.rateType,
            // PE seam (C2): the model payload is dollars (donor convention);
            // integer cents at the boundary. Percent lines carry BASIS
            // POINTS in unitRateCents (donor stored the raw percent).
            unitRateCents: isPercentLine(li.rateType)
              ? Math.round(li.unitRate * 100)
              : Math.round(li.unitRate * 100),
            quantity: li.quantity,
            days: li.days,
            lineTotalCents: isPercentLine(li.rateType) ? 0 : Math.round(li.lineTotal * 100),
            notes: li.notes ?? null,
            baseRateCents: li.baseRate != null ? Math.round(li.baseRate * 100) : null,
            markupBps: li.markupPercent != null ? Math.round(li.markupPercent * 100) : null,
            isOwnerLabor: li.isOwnerLabor ?? false,
            sortOrder: idx,
          })) satisfies Prisma.EstimateLineItemCreateManyEstimateInput[],
        },
      },
    });

    await tx.bidScenario.update({
      where: { id: scenarioId },
      data: { estimateId: created.id },
    });

    // Multi-pass recompute resolves percent lines against the non-percent
    // base, writes Estimate.totalCents, and syncs BidScenario.totalCents.
    const computedTotal = await recomputeEstimateTotalsAndSyncScenario(tx, created.id);
    // recompute returns integer CENTS; the sanity check, cap warning, and
    // warning text all live in the dollar domain.
    const computedTotalDollars = computedTotal / 100;
    estimateSanityCheck = buildScenarioEstimateSanityCheck({
      scenarioLabel: scenario.label,
      targetRange: scenarioTargetRange,
      total: computedTotalDollars,
    });
    const finalWarnings = [...notes.warnings];
    if (hardBudgetCap != null && computedTotalDollars > hardBudgetCap) {
      const capWarning = `Generated total $${computedTotalDollars.toLocaleString("en-US")} exceeds hard budget cap $${hardBudgetCap.toLocaleString("en-US")}. Producer review required before sending.`;
      finalWarnings.push(capWarning);
    }
    if (estimateSanityCheck.reviewRequired) {
      finalWarnings.push(estimateSanityCheck.message);
    }
    const alignedFinalWarnings = alignEstimateWarningsToFinalTotal(
      finalWarnings,
      computedTotalDollars,
    );
    await tx.estimate.update({
      where: { id: created.id },
      data: {
        notes: JSON.stringify({
          ...notes,
          warnings: alignedFinalWarnings,
          estimateSanityCheck,
        }),
      },
    });

    return created;
  });

  const finalTotalCents = (
    await prisma.estimate.findFirstOrThrow({
      where: { id: estimate.id },
      select: { totalCents: true },
    })
  ).totalCents;
  // Whole DOLLARS: ScenarioEstimateResult.total and activity metadata are
  // dollar-domain (matches the estimate-draft reuse path's totalCents/100).
  const finalTotal = finalTotalCents / 100;

  try {
    await logActivity({
      type: "created",
      description: `Generated estimate ${estimate.estimateNumber} for Scenario ${scenario.label.toUpperCase()} (${scenario.brief.title})`,
      metadata: {
        action: "scope_bid_estimate_generated",
        briefId,
        scenarioId,
        estimateId: estimate.id,
        total: finalTotal,
      },
    });
  } catch (actErr) {
    logError(
      {
        route:
          "generateEstimateForScenario (scope-engine estimate draft activity)",
      },
      actErr,
    );
  }

  trackServerEvent(
    Events.ESTIMATE_GENERATED,
    { distinctId: user.id, tenantId: user.tenantId },
    {
      estimateId: estimate.id,
      briefId,
      estimateLineItemCount: estimateData.lineItems.length,
      estimateTotalCents: finalTotalCents,
      scenarioCount: 1,
    },
  );

  return {
    estimateId: estimate.id,
    estimateNumber: estimate.estimateNumber ?? "",
    total: finalTotal,
    lineItemCount: estimateData.lineItems.length,
    scenarioTargetRange,
    estimateSanityCheck,
  };
}

/**
 * The intake → scope pipeline (Phase 5 wire): staged bytes become a persisted,
 * provenance-tracked scope read.
 *
 *   stage → Magika manifest → extract (append-only run) → parse brief →
 *   Brief row (consumes staging, one-time) → estimate generation →
 *   server-computed Low/Base/High + confidence → ScopeSnapshot (READY)
 *
 * Honesty rules wired in:
 *  - NUMBERS FIRST: a terrible-but-extractable brief still yields low/base/high
 *    + confidence + soft assumptions; open questions are recorded, never a
 *    blocker (CE:17/CE:47).
 *  - Bad extraction (quarantine, unreadable, schema-exhausted) degrades to a
 *    MANUAL_REVIEW snapshot with the receipts, never silent success, and
 *    never fabricated numbers.
 *  - Every LLM call runs the model-call contract (named schema + validation +
 *    retry/repair + diagnostics, C3); generators are injectable so the whole
 *    pipeline is testable without a live gateway.
 *  - The scope packet's money is SERVER-computed integer cents (scenario totals
 *    from lib/line-item, bands from lib/intake/scope-read), model arithmetic
 *    never becomes financial truth (C2).
 *  - Regeneration appends version N+1 and supersedes the prior snapshot.
 */
import { generateObject } from "ai";
import { gateRequestWithJev } from "../ai/jev-scope-review";
import { prisma } from "../prisma";
import { requireTenant } from "../tenant-context";
import { createEstimateFromGeneration } from "../estimates";
import { ensureUnassignedClient } from "../crm";
import { buildTenantEstimatorSystemPrompt } from "../estimator-context";
import { getEstimatorContext } from "../estimator-kb";
import { getDefaultRateCard } from "../rate-cards";
import { singleEstimateInputSchema, type SingleEstimateInput } from "../estimator-tools";
import { logError } from "../logger";
import { AI_CAPACITY_PAUSED_MESSAGE, isCreditBalanceError } from "../ai-stream-error";
import {
  runStructuredModelCall,
  ModelCallError,
  type ModelCallDiagnostics,
  type StructuredGenerator,
} from "../ai/model-call";
import { parsedBriefSchema, scopePacketSchema, type ParsedBrief, type ScopePacket } from "./schemas";
import { extractContent, type AiDocumentReader, type ExtractionOutcome } from "./extract";
import {
  loadStagingBytes,
  manifestFromStaging,
  recordExtractionRun,
  consumeStaging,
  appendScopeSnapshot,
  getLatestScopeSnapshot,
} from "./persistence";
import { scopeBands, computeConfidence, type RateSourceQuality } from "./scope-read";
import type { IntakeProgressEvent, IntakeProgressListener } from "./progress";

const PIPELINE_MODEL = "anthropic/claude-sonnet-4.6";

/**
 * "The model ran and the brief was thin" and "the model never ran" used to
 * collapse into the same sparse-brief degrade, so a zero-credit intake shipped
 * a 200 with copy claiming the brief had been analyzed. These two helpers keep
 * the two apart. Persistence still fails OPEN (nothing here throws or blocks);
 * only the TEXT changes, so the record says what actually happened.
 */
function isAiUnavailable(error: unknown, diagnostics: ModelCallDiagnostics | null): boolean {
  // runStructuredModelCall swallows each attempt's throw into
  // diagnostics.validationErrors and folds only the LAST one into the
  // ModelCallError message, so both surfaces feed the one shared classifier.
  if (isCreditBalanceError(error)) return true;
  return (diagnostics?.validationErrors ?? []).some((line) => isCreditBalanceError(line));
}

/**
 * Producer-facing copy for the AI-never-ran case. lib/intake is reached by
 * TENANT routes (app/api/app/intake/*), so this wraps the tenant-safe message
 * (no vendor, no balance) rather than the operator one.
 */
const AI_UNAVAILABLE_ASSUMPTION =
  `The AI did not run on this brief. ${AI_CAPACITY_PAUSED_MESSAGE} ` +
  "Regenerate this read once AI is back.";

/**
 * The AI document reader (lib/intake/extract.ts) also swallows an unavailable
 * model into a MANUAL_REVIEW outcome, and its warning blames schema validation,
 * which reads as "your file was bad". It keeps the model-call receipt on the
 * outcome, so classify from that here rather than duplicating the classifier
 * or changing the extractor's own contract. `reason` deliberately stays
 * "extraction" so regenerateScope still RE-EXTRACTS the staged bytes instead
 * of pricing the placeholder body.
 */
function extractionHonesty(outcome: ExtractionOutcome): {
  aiUnavailable: boolean;
  warnings: string[];
  extractorWarnings?: string[];
} {
  if (!isAiUnavailable(null, outcome.diagnostics)) {
    return { aiUnavailable: false, warnings: outcome.warnings };
  }
  return {
    aiUnavailable: true,
    warnings: [AI_UNAVAILABLE_ASSUMPTION],
    // Kept, not shown: the extractor's own lines are receipts, not producer copy.
    extractorWarnings: outcome.warnings,
  };
}

/** Injectable model-call generators (tests run the pipeline gateway-free). */
export interface PipelineModelOverrides {
  aiRead?: AiDocumentReader;
  parseBriefGenerate?: StructuredGenerator;
  estimateGenerate?: StructuredGenerator;
  onProgress?: IntakeProgressListener;
}

/**
 * Report one progress event. A listener fault (thrown error inside the
 * caller's callback) must never fail intake, so it is swallowed here rather
 * than left to propagate into the pipeline's own control flow.
 */
function report(overrides: PipelineModelOverrides, event: IntakeProgressEvent): void {
  if (!overrides.onProgress) return;
  try {
    overrides.onProgress(event);
  } catch {
    // Swallowed on purpose: a listener fault must never fail intake.
  }
}

export interface IntakeScopeResult {
  briefId: string;
  snapshotId: string;
  snapshotVersion: number;
  status: "READY" | "MANUAL_REVIEW";
  /** Canonical route for this scope read (C5): UIs navigate to THIS. */
  href: string;
}

export function scopeReadHref(briefId: string): string {
  return `/app/estimator/scope/${briefId}`;
}

/** Model call #2: raw intake text → structured ParsedBrief (degradable). */
async function parseBrief(
  text: string,
  fallbackTitle: string,
  generate?: StructuredGenerator
): Promise<{
  parsed: ParsedBrief;
  parsedOk: boolean;
  aiUnavailable: boolean;
  diagnostics: ModelCallDiagnostics | null;
}> {
  try {
    const { data, diagnostics } = await runStructuredModelCall({
      name: "intake.parsed-brief",
      schema: parsedBriefSchema,
      model: PIPELINE_MODEL,
      system:
        "You turn raw production-brief text into a structured brief for an estimator. " +
        "Budget values are INTEGER CENTS (e.g. $40,000 → 4000000). Never invent a budget the text does not name. " +
        "openQuestions are things worth asking later; the estimate is NOT blocked on them.",
      prompt: `Parse this intake text into the structured brief:\n\n${text.slice(0, 24000)}`,
      generate,
    });
    return { parsed: data, parsedOk: true, aiUnavailable: false, diagnostics };
  } catch (error) {
    const diagnostics = error instanceof ModelCallError ? error.diagnostics : null;
    const aiUnavailable = isAiUnavailable(error, diagnostics);
    // Degrade, don't block: a sparse brief still gets numbers (CE:17). But say
    // WHICH degrade this was: an AI-unavailable run never read the brief, so
    // it must not carry copy implying the brief was analyzed and found thin.
    return {
      parsed: parsedBriefSchema.parse({
        title: fallbackTitle,
        summary: text.slice(0, 280),
        completeness: "sparse",
        softAssumptions: [
          aiUnavailable
            ? AI_UNAVAILABLE_ASSUMPTION
            : "Brief could not be parsed into structure; estimate is based on the raw text.",
        ],
      }),
      parsedOk: false,
      aiUnavailable,
      diagnostics,
    };
  }
}

/** Model call #3: brief text → generated estimate payload (contract-validated). */
async function generateEstimatePayload(
  briefText: string,
  generate?: StructuredGenerator
): Promise<{
  generated: SingleEstimateInput | null;
  aiUnavailable: boolean;
  diagnostics: ModelCallDiagnostics | null;
  rateSourceQuality: RateSourceQuality;
}> {
  const tenantPrompt = await buildTenantEstimatorSystemPrompt();
  let ragContext = "";
  try {
    ragContext = await getEstimatorContext(briefText.slice(0, 4000));
  } catch (ragError) {
    logError({ route: "intake pipeline (RAG)" }, ragError);
  }
  const rateCard = await getDefaultRateCard().catch(() => null);
  const rateSourceQuality: RateSourceQuality =
    rateCard && rateCard.entries.length > 0 ? "curated" : ragContext ? "baseline" : "assumption";

  const system =
    tenantPrompt +
    "\n\nMODE: Quick. Generate immediately from the brief below; do not ask questions." +
    (ragContext ? `\n\nRATE REFERENCE CONTEXT:\n${ragContext}` : "");

  try {
    const { data, diagnostics } = await runStructuredModelCall({
      name: "intake.estimate-generation",
      schema: singleEstimateInputSchema,
      model: PIPELINE_MODEL,
      system,
      prompt: `Build the estimate for this brief:\n\n${briefText.slice(0, 24000)}`,
      generate:
        generate ??
        (async ({ model, system: sys, prompt, repairNote }) => {
          const { object } = await generateObject({
            model,
            schema: singleEstimateInputSchema,
            system: sys,
            prompt: repairNote ? `${prompt}\n\n${repairNote}` : prompt,
            temperature: 0.3,
          });
          return { object };
        }),
    });
    return { generated: data, aiUnavailable: false, diagnostics, rateSourceQuality };
  } catch (error) {
    const diagnostics = error instanceof ModelCallError ? error.diagnostics : null;
    return {
      generated: null,
      aiUnavailable: isAiUnavailable(error, diagnostics),
      diagnostics,
      rateSourceQuality,
    };
  }
}

function briefTitleFor(staging: { filename: string | null }, text: string | null): string {
  const firstLine = text?.split("\n").map((l) => l.trim()).find(Boolean);
  return (firstLine?.slice(0, 90) || staging.filename || "Intake brief").trim();
}

/**
 * A short human label for the "detected" progress event. Uploads get the
 * Magika-detected MIME (falling back to its label); an inline paste has no
 * file to detect, so it gets a plain, honest fallback instead of a synthetic
 * MIME type.
 */
function detectedLabelFor(staging: { filename: string | null }, manifest: { mime: string; label: string }): string {
  if (!staging.filename) return "Pasted text";
  return manifest.mime || manifest.label || "Uploaded file";
}

/**
 * Run the full staged-intake → scope-read pipeline for one staging row.
 * Always persists SOMETHING routable: a READY snapshot with numbers, or a
 * MANUAL_REVIEW snapshot with the failure receipts.
 */
export async function runIntakeToScope(
  stagingId: string,
  overrides: PipelineModelOverrides = {}
): Promise<IntakeScopeResult> {
  const { tenantId } = requireTenant();

  const staging = await prisma.intakeStaging.findFirst({ where: { id: stagingId } });
  if (!staging) throw new Error(`Intake staging ${stagingId} not found in this workspace`);
  if (staging.consumedByBriefId) {
    // Idempotent re-entry: the staging already became a brief. Report the
    // brief's REAL latest snapshot (never a fabricated READY); if a past crash
    // stranded the brief with no snapshot, self-heal through regeneration.
    const latest = await getLatestScopeSnapshot(staging.consumedByBriefId);
    if (latest) {
      return {
        briefId: staging.consumedByBriefId,
        snapshotId: latest.id,
        snapshotVersion: latest.version,
        status: latest.status === "READY" ? "READY" : "MANUAL_REVIEW",
        href: scopeReadHref(staging.consumedByBriefId),
      };
    }
    return regenerateScope(staging.consumedByBriefId, overrides);
  }

  report(overrides, { kind: "stage", stage: "staged" });

  report(overrides, { kind: "stage", stage: "detecting" });
  const manifest = manifestFromStaging(staging);
  const bytes = await loadStagingBytes(staging);
  const source = staging.filename ? "UPLOAD" : "INTAKE";
  report(overrides, { kind: "detected", label: detectedLabelFor(staging, manifest) });

  // Extract (append-only run): quarantine short-circuits inside extractContent.
  report(overrides, { kind: "stage", stage: "extracting" });
  const extracted: ExtractionOutcome = bytes
    ? await extractContent({ bytes, manifest, filename: staging.filename, aiRead: overrides.aiRead })
    : {
        status: "MANUAL_REVIEW",
        converter: "none",
        converterVersion: "none@v1",
        text: null,
        warnings: ["Staged bytes could not be loaded from the blob store."],
        diagnostics: null,
      };
  // JEV reads the extracted text before any model structures it. Content it
  // is confident has nothing to do with a production goes down the same
  // honest manual-review path as an unreadable file: no model call, and the
  // extraction run records why.
  let outcome = extracted;
  if (extracted.status === "SUCCEEDED" && extracted.text) {
    const gate = await gateRequestWithJev({
      purpose: "read a video production brief, script, or client document",
      request: extracted.text.slice(0, 6000),
      checks: ["off_topic"],
    });
    if (!gate.proceed) {
      outcome = { ...extracted, status: "MANUAL_REVIEW", warnings: [gate.message, ...extracted.warnings] };
    }
  }
  if (outcome.status === "SUCCEEDED" && outcome.text) {
    report(overrides, { kind: "extracted", chars: outcome.text.length, converter: outcome.converter });
  } else {
    report(overrides, { kind: "degraded", reason: outcome.warnings[0] ?? "Extraction did not produce trustworthy text." });
  }
  const run = await recordExtractionRun({ stagingId: staging.id, manifest, outcome });

  const { id: clientId } = await ensureUnassignedClient();

  if (outcome.status !== "SUCCEEDED" || !outcome.text) {
    // Honest degrade: a brief + a MANUAL_REVIEW snapshot with receipts.
    const rawText = staging.inlineText ?? null;
    const brief = await prisma.brief.create({
      data: {
        tenantId,
        clientId,
        title: briefTitleFor(staging, rawText),
        rawText: rawText ?? `[${staging.filename ?? "content"} held for manual review, no trustworthy text extracted]`,
        source,
      },
    });
    await consumeStaging({ stagingId: staging.id, briefId: brief.id });
    report(overrides, { kind: "stage", stage: "saving" });
    const snapshot = await appendScopeSnapshot({
      briefId: brief.id,
      status: "MANUAL_REVIEW",
      payload: {
        reason: "extraction",
        ...extractionHonesty(outcome),
        diagnostics: outcome.diagnostics,
        manifest,
      },
      extractionRunId: run.id,
    });
    return {
      briefId: brief.id,
      snapshotId: snapshot.id,
      snapshotVersion: snapshot.version,
      status: "MANUAL_REVIEW",
      href: scopeReadHref(brief.id),
    };
  }

  // Parse (degradable, never blocks the numbers).
  report(overrides, { kind: "stage", stage: "parsing" });
  const {
    parsed,
    parsedOk,
    aiUnavailable: parseAiUnavailable,
    diagnostics: parseDiagnostics,
  } = await parseBrief(
    outcome.text,
    briefTitleFor(staging, outcome.text),
    overrides.parseBriefGenerate
  );
  report(overrides, {
    kind: "parsed",
    title: parsed.title,
    projectType: parsed.projectType,
    shootDays: parsed.shootDays,
    deliverables: parsed.deliverables.slice(0, 5),
    budgetHintDollars: parsed.budgetHintCents != null ? parsed.budgetHintCents / 100 : null,
    completeness: parsed.completeness,
  });

  const brief = await prisma.brief.create({
    data: {
      tenantId,
      clientId,
      title: parsed.title,
      rawText: outcome.text,
      source,
      budgetHintCents: parsed.budgetHintCents,
      budgetRangeMinCents: parsed.budgetRangeMinCents,
      budgetRangeMaxCents: parsed.budgetRangeMaxCents,
    },
  });
  await consumeStaging({ stagingId: staging.id, briefId: brief.id });

  const snapshot = await generateAndSnapshot({
    briefId: brief.id,
    briefText: outcome.text,
    parsed,
    parsedOk,
    parseAiUnavailable,
    parseDiagnostics,
    extractionRunId: run.id,
    source,
    estimateGenerate: overrides.estimateGenerate,
    overrides,
  });

  return {
    briefId: brief.id,
    snapshotId: snapshot.id,
    snapshotVersion: snapshot.version,
    status: snapshot.status as "READY" | "MANUAL_REVIEW",
    href: scopeReadHref(brief.id),
  };
}

/** Shared by first-run and regeneration: generate, band, snapshot. */
async function generateAndSnapshot(args: {
  briefId: string;
  briefText: string;
  parsed: ParsedBrief;
  parsedOk: boolean;
  parseAiUnavailable: boolean;
  parseDiagnostics: ModelCallDiagnostics | null;
  extractionRunId: string | null;
  source: "CHAT" | "UPLOAD" | "INTAKE";
  estimateGenerate?: StructuredGenerator;
  overrides?: PipelineModelOverrides;
}) {
  report(args.overrides ?? {}, { kind: "stage", stage: "pricing" });
  const { generated, aiUnavailable: generationAiUnavailable, diagnostics, rateSourceQuality } =
    await generateEstimatePayload(args.briefText, args.estimateGenerate);

  // At zero credits BOTH model calls are rejected, so either flag means the AI
  // never ran on this brief. The snapshot payload is Json, so this signal needs
  // no column and no migration.
  const aiUnavailable = generationAiUnavailable || args.parseAiUnavailable;

  if (!generated) {
    // Generation exhausted its repairs, no fabricated numbers. A record still
    // persists (fail-open), but its own text names the real cause instead of
    // reading like the model considered the brief and gave up.
    return appendScopeSnapshot({
      briefId: args.briefId,
      status: "MANUAL_REVIEW",
      payload: {
        // `reason` stays the MECHANICAL cause (regenerateScope routes on it);
        // `aiUnavailable` is the separate honesty signal every surface reads.
        reason: "generation",
        aiUnavailable,
        warnings: aiUnavailable
          ? [AI_UNAVAILABLE_ASSUMPTION]
          : ["Estimate generation failed schema validation after retries."],
        diagnostics,
        parseDiagnostics: args.parseDiagnostics,
      },
      extractionRunId: args.extractionRunId,
    });
  }

  // Persist the estimate: server recomputes every total in integer cents.
  const estimate = await createEstimateFromGeneration({
    briefId: args.briefId,
    title: generated.title,
    scenarios: [{
      key: "A",
      name: "Estimate",
      generated: {
        ...generated,
        integritySourceText: args.briefText,
      },
    }],
  });
  const totalCents = estimate.scenarios[0]?.totalCents ?? 0;
  report(args.overrides ?? {}, {
    kind: "priced",
    lineItemCount: generated.lineItems.length,
    baseDollars: totalCents / 100,
    topLines: [...generated.lineItems]
      .sort((a, b) => b.lineTotal - a.lineTotal)
      .slice(0, 6)
      .map((item) => ({ name: item.name, lineTotal: item.lineTotal })),
  });

  if (estimate.integrity.status === "review_required") {
    return appendScopeSnapshot({
      briefId: args.briefId,
      status: "MANUAL_REVIEW",
      payload: {
        reason: "estimate-integrity",
        aiUnavailable,
        warnings: [
          "The generated estimate has unresolved integrity findings and requires producer review.",
          ...estimate.integrity.diagnostics.flatMap(
            (diagnostic) => diagnostic.blockingReasons,
          ),
        ],
        diagnostics,
        parseDiagnostics: args.parseDiagnostics,
        estimateId: estimate.id,
        estimateIntegrity: estimate.integrity,
      },
      extractionRunId: args.extractionRunId,
      estimateId: estimate.id,
    });
  }

  const confidence = computeConfidence({
    extractionOk: true,
    completeness: args.parsed.completeness,
    hasBudgetAnchor:
      args.parsed.budgetHintCents != null ||
      args.parsed.budgetRangeMinCents != null ||
      args.parsed.budgetRangeMaxCents != null,
    openQuestionCount: args.parsed.openQuestions.length,
    rateSourceQuality,
  });

  // Validate the packet against its named schema BEFORE persisting (C3).
  // safeParse: a degenerate-but-schema-valid generation (e.g. a discount line
  // driving the total negative) must FAIL CLOSED into manual review: the
  // brief always ends up with a routable snapshot, never a stranded throw
  // after the estimate row and staging consumption already happened.
  const bands = totalCents >= 0 ? scopeBands(totalCents) : { lowCents: -1, baseCents: -1, highCents: -1 };
  const packetResult = scopePacketSchema.safeParse({
    lowCents: bands.lowCents,
    baseCents: bands.baseCents,
    highCents: bands.highCents,
    confidence,
    softAssumptions: [...args.parsed.softAssumptions, ...generated.assumptions],
    exclusions: [],
    risks: generated.warnings,
    deliverables: args.parsed.deliverables,
    rationale:
      `Base is the server-computed total of the generated scenario (${generated.lineItems.length} line items, ` +
      `rates: ${rateSourceQuality}); Low/Base/High are directional bands until Phase 6 generates full A/B/C paths.`,
    provenance: {
      estimateId: estimate.id,
      extractionRunId: args.extractionRunId,
      source: args.source,
    },
  });

  if (!packetResult.success) {
    return appendScopeSnapshot({
      briefId: args.briefId,
      status: "MANUAL_REVIEW",
      payload: {
        reason: "scope-packet",
        aiUnavailable,
        warnings: [
          `The generated estimate produced an invalid scope packet (server total ${totalCents} cents); held for manual review.`,
          ...packetResult.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
        ],
        diagnostics,
        parseDiagnostics: args.parseDiagnostics,
        estimateId: estimate.id,
      },
      extractionRunId: args.extractionRunId,
      estimateId: estimate.id,
    });
  }
  const packet: ScopePacket = packetResult.data;

  report(args.overrides ?? {}, { kind: "stage", stage: "saving" });
  return appendScopeSnapshot({
    briefId: args.briefId,
    status: "READY",
    payload: {
      packet,
      openQuestions: args.parsed.openQuestions,
      parsedOk: args.parsedOk,
      // A READY read whose parse never ran is the dangerous case: the numbers
      // render exactly like an AI-derived read. parsed.softAssumptions already
      // carries the honest line; this flag lets the surface lead with it.
      aiUnavailable,
      generationDiagnostics: diagnostics,
      parseDiagnostics: args.parseDiagnostics,
    },
    extractionRunId: args.extractionRunId,
    estimateId: estimate.id,
  });
}

/**
 * Regenerate the scope read for a brief: appends version N+1 (READY on
 * success, MANUAL_REVIEW with receipts on failure) and supersedes the prior
 * snapshot. The prior version stays in history with a stale marker
 * (status SUPERSEDED + supersededById).
 *
 * Extraction-degraded briefs are NOT regenerated from their placeholder body
 * (that would fabricate numbers for content nobody ever read): the staged
 * bytes are RE-EXTRACTED (a new append-only run); only a now-successful
 * extraction proceeds to numbers, otherwise a fresh MANUAL_REVIEW receipt is
 * appended and the read stays honest.
 */
export async function regenerateScope(
  briefId: string,
  overrides: PipelineModelOverrides = {}
): Promise<IntakeScopeResult> {
  requireTenant();
  const brief = await prisma.brief.findFirst({ where: { id: briefId } });
  if (!brief) throw new Error(`Brief ${briefId} not found in this workspace`);

  let briefText = brief.rawText;
  let extractionRunId: string | null = null;

  const latest = await getLatestScopeSnapshot(brief.id);
  const latestReason = (latest?.payload as { reason?: string } | null)?.reason;
  const extractionDegraded = latest?.status === "MANUAL_REVIEW" && latestReason === "extraction";

  if (extractionDegraded) {
    const staging = await prisma.intakeStaging.findFirst({ where: { consumedByBriefId: brief.id } });
    const bytes = staging ? await loadStagingBytes(staging) : null;
    if (!staging || !bytes) {
      const snapshot = await appendScopeSnapshot({
        briefId: brief.id,
        status: "MANUAL_REVIEW",
        payload: {
          reason: "extraction",
          warnings: ["No staged source is available to re-read; upload or paste the brief again."],
        },
      });
      return {
        briefId: brief.id,
        snapshotId: snapshot.id,
        snapshotVersion: snapshot.version,
        status: "MANUAL_REVIEW",
        href: scopeReadHref(brief.id),
      };
    }

    const manifest = manifestFromStaging(staging);
    const outcome = await extractContent({
      bytes,
      manifest,
      filename: staging.filename,
      aiRead: overrides.aiRead,
    });
    const run = await recordExtractionRun({ stagingId: staging.id, manifest, outcome });

    if (outcome.status !== "SUCCEEDED" || !outcome.text) {
      const snapshot = await appendScopeSnapshot({
        briefId: brief.id,
        status: "MANUAL_REVIEW",
        payload: {
          reason: "extraction",
          ...extractionHonesty(outcome),
          diagnostics: outcome.diagnostics,
          manifest,
        },
        extractionRunId: run.id,
      });
      return {
        briefId: brief.id,
        snapshotId: snapshot.id,
        snapshotVersion: snapshot.version,
        status: "MANUAL_REVIEW",
        href: scopeReadHref(brief.id),
      };
    }

    // Extraction now succeeded: the real text replaces the placeholder body.
    await prisma.brief.updateMany({ where: { id: brief.id }, data: { rawText: outcome.text } });
    briefText = outcome.text;
    extractionRunId = run.id;
  }

  const { parsed, parsedOk, aiUnavailable: parseAiUnavailable, diagnostics } = await parseBrief(
    briefText,
    brief.title,
    overrides.parseBriefGenerate
  );

  const snapshot = await generateAndSnapshot({
    briefId: brief.id,
    briefText,
    parsed,
    parsedOk,
    parseAiUnavailable,
    parseDiagnostics: diagnostics,
    extractionRunId,
    source: brief.source as "CHAT" | "UPLOAD" | "INTAKE",
    estimateGenerate: overrides.estimateGenerate,
  });

  return {
    briefId: brief.id,
    snapshotId: snapshot.id,
    snapshotVersion: snapshot.version,
    status: snapshot.status as "READY" | "MANUAL_REVIEW",
    href: scopeReadHref(brief.id),
  };
}

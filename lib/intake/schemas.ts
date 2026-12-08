/**
 * The named intake/scope schemas (Phase 5 model-call contract, C3).
 *
 *  - intakeExtractionResultSchema: validates the AI document-read call that
 *    turns unreadable/binary uploads into estimator-relevant text.
 *  - parsedBriefSchema: validates the structured brief parsed from raw intake
 *    text (numbers-first inputs: budget anchors, deliverables, completeness).
 *  - scopePacketSchema: validates the ASSEMBLED scope read before it is
 *    persisted to ScopeSnapshot.payload. Its low/base/high are SERVER-computed
 *    (never model money); the narrative is model/deterministic-derived.
 *
 * Money on these boundaries is integer cents (C2). The scope packet is the one
 * that carries dollars, and it is validated to be monotone (low ≤ base ≤ high)
 * so a malformed read fails closed instead of persisting nonsense.
 */
import { z } from "zod";

/** Result of reading a document's bytes into estimator-relevant text. */
export const intakeExtractionResultSchema = z.object({
  /** Clean plain text extracted from the document (may be long). */
  text: z.string(),
  /** The model's own judgment that the document was legible enough to trust. */
  readable: z.boolean(),
  /** Anything the reader wants to warn the estimator about. */
  warnings: z.array(z.string()).default([]),
});
export type IntakeExtractionResult = z.infer<typeof intakeExtractionResultSchema>;

/**
 * Integer cents bounded to Postgres INT4 (the Brief budget columns are Int):
 * an unbounded model value above 2^31-1 would pass zod and then blow up
 * prisma.create AFTER side effects. ~$21.4M is far beyond any V1 estimate.
 */
const nonNegIntCents = z.number().int().nonnegative().max(2_147_483_647);

/** Structured brief parsed from raw intake text. */
export const parsedBriefSchema = z.object({
  title: z.string().min(1),
  summary: z.string(),
  clientName: z.string().nullable().default(null),
  projectType: z.string().nullable().default(null),
  market: z.string().nullable().default(null),
  /** May be fractional for half-day scopes; null when the brief is silent. */
  shootDays: z.number().nonnegative().nullable().default(null),
  deliverables: z.array(z.string()).default([]),
  /** Budget anchors in integer cents (C2); null when the brief names none. */
  budgetHintCents: nonNegIntCents.nullable().default(null),
  budgetRangeMinCents: nonNegIntCents.nullable().default(null),
  budgetRangeMaxCents: nonNegIntCents.nullable().default(null),
  /** Assumptions the estimate should carry when the brief is thin. */
  softAssumptions: z.array(z.string()).default([]),
  /** Questions worth asking LATER, never a blocker for the first numbers. */
  openQuestions: z.array(z.string()).default([]),
  /** Drives the confidence signal; a terrible brief is "sparse", not a failure. */
  completeness: z.enum(["sparse", "partial", "rich"]),
});
export type ParsedBrief = z.infer<typeof parsedBriefSchema>;

/** One named confidence input, surfaced in the "why these numbers" receipt. */
export const confidenceSignalSchema = z.object({
  key: z.string(),
  detail: z.string(),
});

/** The confidence read: a real percentage plus a readiness grade. */
export const scopeConfidenceSchema = z.object({
  percent: z.number().int().min(0).max(100),
  grade: z.enum(["A", "B", "C", "D"]),
  signals: z.array(confidenceSignalSchema).default([]),
});
export type ScopeConfidence = z.infer<typeof scopeConfidenceSchema>;

/** The numbers-first scope read persisted to ScopeSnapshot.payload. */
export const scopePacketSchema = z
  .object({
    /** Server-computed integer cents (C2), never raw model money. */
    lowCents: nonNegIntCents,
    baseCents: nonNegIntCents,
    highCents: nonNegIntCents,
    confidence: scopeConfidenceSchema,
    softAssumptions: z.array(z.string()).default([]),
    exclusions: z.array(z.string()).default([]),
    risks: z.array(z.string()).default([]),
    deliverables: z.array(z.string()).default([]),
    /** The "why these numbers exist" one-liner for the receipt. */
    rationale: z.string(),
    /** Provenance so a reader can trace where the numbers came from. */
    provenance: z
      .object({
        estimateId: z.string().nullable().default(null),
        extractionRunId: z.string().nullable().default(null),
        source: z.enum(["CHAT", "UPLOAD", "INTAKE"]),
      })
      .optional(),
  })
  .refine((p) => p.lowCents <= p.baseCents && p.baseCents <= p.highCents, {
    message: "scope packet requires lowCents ≤ baseCents ≤ highCents",
  });
export type ScopePacket = z.infer<typeof scopePacketSchema>;

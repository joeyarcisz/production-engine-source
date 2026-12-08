import crypto from "node:crypto";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { parse as parseCsvSync } from "csv-parse/sync";
import { XMLParser } from "fast-xml-parser";
import sharp from "sharp";
import { generateObject } from "ai";
import { z } from "zod";
import { parsedBriefSchema, type ParsedBrief } from "@/lib/parse-brief";
import { AI_CAPACITY_PAUSED_MESSAGE, isCreditBalanceError } from "@/lib/ai-stream-error";
import { gateRequestWithJev } from "@/lib/ai/jev-scope-review";

export const INTAKE_DOCUMENT_SCHEMA_VERSION = "intake-document-extraction-v1";

/**
 * The extraction loop catches every model error and returns the deterministic
 * fallback, so AI-unavailable used to reach the producer as "nothing was
 * reliable enough to auto-fill", a claim about their documents, not about us.
 * This summary rides the existing `summary` field (no schema change), and it
 * contains the phrase `isCreditsExhaustedMessage` matches, so the client can
 * render it verbatim. Tenant-safe wording: this page sits in the tenant shell,
 * so it names no vendor and no balance.
 */
export const INTAKE_DOCUMENT_AI_UNAVAILABLE_SUMMARY =
  `AI did not read these documents. ${AI_CAPACITY_PAUSED_MESSAGE} ` +
  "Your files are attached and nothing you typed was lost. Extract again once AI is back.";
export const INTAKE_DOCUMENT_MODEL = "anthropic/claude-sonnet-4.6";
export const INTAKE_DOCUMENT_MAX_FILE_SIZE = 50 * 1024 * 1024;
export const INTAKE_DOCUMENT_STAGING_TTL_HOURS = 24;

const INTAKE_FIELDS = [
  "title",
  "rawText",
  "clientName",
  "agency",
  "primaryContactName",
  "primaryContactEmail",
  "primaryContactPhone",
  "projectType",
  "intakeStage",
  "proposalDueDate",
  "targetStartDate",
  "targetEndDate",
  "deliveryDeadline",
  "scheduleFlexibility",
  "budgetRangeMin",
  "budgetRangeMax",
] as const;

const PROJECT_TYPES = [
  "commercial",
  "brand_film",
  "social_campaign",
  "event",
  "interview_doc",
  "product_launch",
  "corporate_internal",
  "spec",
  "other",
] as const;

const INTAKE_STAGES = ["lead", "bid_request", "hold", "internal", "awarded"] as const;
const SCHEDULE_FLEX = ["fixed", "semi_flexible", "flexible"] as const;

export type IntakeField = (typeof INTAKE_FIELDS)[number];

export const intakeFieldDraftSchema = z.object({
  field: z.enum(INTAKE_FIELDS),
  value: z.union([z.string(), z.number(), z.boolean()]).nullable(),
  confidence: z.number().min(0).max(1),
  sourceDocumentId: z.string().nullable(),
  sourceFilename: z.string().nullable(),
  quote: z.string().nullable(),
  reason: z.string().max(300).nullable().optional(),
  applyMode: z.enum(["apply_to_empty", "requires_review", "manual_only"]),
});

export const intakeConflictSchema = z.object({
  field: z.string(),
  message: z.string(),
  sourceDocumentIds: z.array(z.string()),
});

export const intakeExtractionOutputSchema = z.object({
  summary: z.string().max(1200),
  fieldDrafts: z.array(intakeFieldDraftSchema).max(40),
  parsedBrief: parsedBriefSchema,
  conflicts: z.array(intakeConflictSchema).max(20),
});

export type IntakeFieldDraft = z.infer<typeof intakeFieldDraftSchema>;
export type IntakeConflict = z.infer<typeof intakeConflictSchema>;
export type IntakeExtractionOutput = z.infer<typeof intakeExtractionOutputSchema>;

export interface ToolObservationRecord {
  action: string;
  tool: string;
  expectedObservation: string;
  actualObservation: string;
  stateUpdate: string;
  nextAction: string;
  stopOrContinue: "stop" | "continue";
}

export interface ExtractedDocumentSection {
  title: string;
  content: string;
  start?: number;
  end?: number;
}

export interface ExtractedDocumentTable {
  title: string;
  rows: string[][];
}

export interface ExtractedDocumentArtifact {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sourceHash: string;
  text: string;
  tables: ExtractedDocumentTable[];
  sections: ExtractedDocumentSection[];
  qualityWarnings: string[];
  extractionStatus: "extracted" | "manual_review" | "failed";
  metadata: Record<string, unknown>;
  observations: ToolObservationRecord[];
}

export interface IntakeCurrentFields {
  title?: string;
  rawText?: string;
  clientName?: string;
  agency?: string;
  primaryContactName?: string;
  primaryContactEmail?: string;
  primaryContactPhone?: string;
  projectType?: string;
  intakeStage?: string;
  proposalDueDate?: string;
  targetStartDate?: string;
  targetEndDate?: string;
  deliveryDeadline?: string;
  scheduleFlexibility?: string;
  budgetRangeMin?: string | number;
  budgetRangeMax?: string | number;
}

/**
 * The one model call this module makes. Injectable so the two-pass repair loop
 * can be driven from recorded fixtures without reaching a paid endpoint
 * (tests/platform/intake-extraction-partials.test.ts). Production callers omit
 * it and get generateObject.
 */
export type IntakeExtractionGenerator = (args: {
  prompt: string;
}) => Promise<{
  object: IntakeExtractionOutput;
  usage?: { inputTokens?: number | null; outputTokens?: number | null };
}>;

export interface RunDocumentExtractionOptions {
  documents: ExtractedDocumentArtifact[];
  currentFields: IntakeCurrentFields;
  generate?: IntakeExtractionGenerator;
}

export interface RunDocumentExtractionResult {
  output: IntakeExtractionOutput;
  validationErrors: string[];
  failedAttempts: { attemptNumber: number; error: string }[];
  usedModel: boolean;
  /** True when the model never ran (AI paused), not when it ran and was thin. */
  aiUnavailable: boolean;
  tokensIn: number | null;
  tokensOut: number | null;
  latencyMs: number;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  textNodeName: "#text",
  trimValues: true,
});

export function sanitizeIntakeFilename(value: string): string {
  const clean = value.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return clean || "intake-document";
}

export function hashBuffer(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function expiresAtForIntakeStaging(now = new Date()): Date {
  return new Date(now.getTime() + INTAKE_DOCUMENT_STAGING_TTL_HOURS * 60 * 60 * 1000);
}

export async function extractDocumentArtifact({
  id,
  filename,
  mimeType,
  sizeBytes,
  buffer,
}: {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  buffer: Buffer;
}): Promise<ExtractedDocumentArtifact> {
  const sourceHash = hashBuffer(buffer);
  const extension = filename.toLowerCase().split(".").pop() ?? "";
  const warnings: string[] = [];
  const tables: ExtractedDocumentTable[] = [];
  const sections: ExtractedDocumentSection[] = [];
  const observations: ToolObservationRecord[] = [];

  function observation(actual: string, stateUpdate: string, stopOrContinue: "stop" | "continue" = "stop") {
    observations.push({
      action: `Extract ${filename}`,
      tool: extractorLabel(mimeType, extension),
      expectedObservation: "Readable production intake signals, tables, contacts, dates, budget clues, or a manual-review reason.",
      actualObservation: actual,
      stateUpdate,
      nextAction: stopOrContinue === "continue" ? "Map extracted content to intake fields." : "Stage the original file for producer review.",
      stopOrContinue,
    });
  }

  try {
    let text = "";
    if (mimeType.includes("csv") || extension === "csv") {
      const csv = buffer.toString("utf8");
      const rows = parseCsvSync(csv, { relax_column_count: true, skip_empty_lines: true }) as string[][];
      tables.push({ title: filename, rows: rows.slice(0, 200).map((row) => row.map((cell) => String(cell ?? ""))) });
      text = tableRowsToText(filename, rows);
      observation(`${rows.length} CSV rows extracted.`, "CSV rows are available as table text.", "continue");
    } else if (isTextLike(mimeType, extension)) {
      text = buffer.toString("utf8");
      observation(`${text.length} characters extracted from text file.`, "Text is available for schema extraction.", "continue");
    } else if (isXlsx(mimeType, extension)) {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
      const sheetTexts: string[] = [];
      workbook.worksheets.forEach((sheet) => {
        const rows: string[][] = [];
        sheet.eachRow({ includeEmpty: false }, (row) => {
          const values = Array.isArray(row.values) ? row.values.slice(1) : [];
          const cells = values.map((value) => cellToText(value));
          if (cells.some(Boolean)) rows.push(cells);
        });
        if (rows.length) {
          tables.push({ title: sheet.name, rows: rows.slice(0, 200) });
          sheetTexts.push(tableRowsToText(sheet.name, rows));
        }
      });
      text = sheetTexts.join("\n\n").trim();
      observation(`${workbook.worksheets.length} XLSX sheet(s), ${tables.reduce((n, t) => n + t.rows.length, 0)} row(s) extracted.`, "Spreadsheet text and table rows are available for schema extraction.", text ? "continue" : "stop");
    } else if (isDocx(mimeType, extension)) {
      const zip = await JSZip.loadAsync(buffer);
      const names = Object.keys(zip.files).filter((name) =>
        /^word\/(document|header\d*|footer\d*)\.xml$/i.test(name),
      );
      const parts = await Promise.all(names.map(async (name) => extractOfficeXmlText(await zip.file(name)?.async("string"))));
      text = parts.filter(Boolean).join("\n\n").trim();
      sections.push({ title: filename, content: text });
      observation(`${text.length} characters extracted from DOCX XML.`, "Document text is available for schema extraction.", text ? "continue" : "stop");
    } else if (isPptx(mimeType, extension)) {
      const zip = await JSZip.loadAsync(buffer);
      const names = Object.keys(zip.files)
        .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
        .sort((a, b) => numericSuffix(a) - numericSuffix(b));
      const slideTexts = await Promise.all(
        names.map(async (name, index) => ({
          title: `Slide ${index + 1}`,
          content: extractOfficeXmlText(await zip.file(name)?.async("string")),
        })),
      );
      for (const slide of slideTexts) {
        if (slide.content) sections.push(slide);
      }
      text = slideTexts.map((slide) => `${slide.title}\n${slide.content}`).join("\n\n").trim();
      observation(`${sections.length} slide(s) extracted from PPTX XML.`, "Slide text is available for schema extraction.", text ? "continue" : "stop");
    } else if (isPdf(mimeType, extension)) {
      text = extractReadablePdfStrings(buffer);
      if (text.length < 80) {
        warnings.push("PDF text layer was not readable without the optional document extractor.");
      } else {
        warnings.push("PDF text was extracted with a lightweight text-layer pass; review against the source before relying on it.");
      }
      sections.push({ title: filename, content: text });
      observation(`${text.length} readable PDF characters extracted.`, text.length >= 80 ? "PDF text is available with review warning." : "PDF is staged for manual review.", text.length >= 80 ? "continue" : "stop");
    } else if (isImage(mimeType, extension)) {
      const metadata = await sharp(buffer).metadata().catch(() => null);
      warnings.push("Image OCR is not enabled in v1. The file is attached for manual review.");
      observation(
        metadata ? `Image metadata: ${metadata.width ?? "unknown"}x${metadata.height ?? "unknown"} ${metadata.format ?? "unknown"}.` : "Image metadata unavailable.",
        "Image is staged for manual review.",
      );
      return {
        id,
        filename,
        mimeType,
        sizeBytes,
        sourceHash,
        text: "",
        tables,
        sections,
        qualityWarnings: warnings,
        extractionStatus: "manual_review",
        metadata: metadata ? { width: metadata.width, height: metadata.height, format: metadata.format } : {},
        observations,
      };
    } else {
      warnings.push("Unsupported file format for v1 text extraction. The original file is attached for manual review.");
      observation("No extractor matched this file type.", "File is staged for manual review.");
    }

    const cleanText = cleanExtractedText(text);
    if (!cleanText && warnings.length === 0) {
      warnings.push("No readable text found in this file.");
    }
    return {
      id,
      filename,
      mimeType,
      sizeBytes,
      sourceHash,
      text: cleanText,
      tables,
      sections,
      qualityWarnings: warnings,
      extractionStatus: cleanText ? "extracted" : "manual_review",
      metadata: { extension },
      observations,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown extraction error";
    warnings.push(message);
    observation(message, "Extraction failed; file is still staged for manual review.");
    return {
      id,
      filename,
      mimeType,
      sizeBytes,
      sourceHash,
      text: "",
      tables,
      sections,
      qualityWarnings: warnings,
      extractionStatus: "failed",
      metadata: { extension },
      observations,
    };
  }
}

export function buildStitchedRawText(documents: ExtractedDocumentArtifact[]): string {
  const blocks = documents.map((doc) => {
    const body = doc.text
      ? doc.text.slice(0, 12000)
      : `[No readable text extracted. Review the attached ${doc.mimeType || "file"} manually.]`;
    const warnings = doc.qualityWarnings.length ? `\nWarnings:\n${doc.qualityWarnings.map((w) => `- ${w}`).join("\n")}` : "";
    return `Source file: ${doc.filename}\nDocument ID: ${doc.id}\n${body}${warnings}`;
  });
  return blocks.join("\n\n---\n\n").slice(0, 50000);
}

export function buildFallbackExtractionOutput(documents: ExtractedDocumentArtifact[]): IntakeExtractionOutput {
  const rawText = buildStitchedRawText(documents);
  const source = documents.find((doc) => doc.text) ?? documents[0] ?? null;
  const fieldDrafts: IntakeFieldDraft[] = source?.text
    ? [
        {
          field: "rawText",
          value: rawText,
          confidence: 0.9,
          sourceDocumentId: source.id,
          sourceFilename: source.filename,
          quote: source.text.slice(0, 220),
          reason: "Readable source text stitched from uploaded intake documents.",
          applyMode: "apply_to_empty",
        },
      ]
    : [];

  return {
    summary: source?.text
      ? "Readable document text is ready to review and apply to the raw brief."
      : "Documents were staged, but no reliable text was extracted.",
    fieldDrafts,
    parsedBrief: emptyParsedBrief(),
    conflicts: [],
  };
}

/**
 * Which of two rejected passes is worth keeping.
 *
 * More usable drafts wins; on a tie, fewer validation errors wins. rawText is
 * excluded from the count because the fallback always supplies it, so it says
 * nothing about what the model actually found.
 */
export function chooseBestPartialExtraction<
  T extends { output: IntakeExtractionOutput; validationErrors: string[] },
>(current: T | null, candidate: T): T {
  if (!current) return candidate;
  const usefulDraftCount = (value: IntakeExtractionOutput) =>
    value.fieldDrafts.filter((draft) => draft.field !== "rawText").length;
  const candidateCount = usefulDraftCount(candidate.output);
  const currentCount = usefulDraftCount(current.output);
  if (candidateCount > currentCount) return candidate;
  if (
    candidateCount === currentCount &&
    candidate.validationErrors.length < current.validationErrors.length
  ) {
    return candidate;
  }
  return current;
}

export async function runDocumentIntakeExtraction({
  documents,
  currentFields,
  generate,
}: RunDocumentExtractionOptions): Promise<RunDocumentExtractionResult> {
  const readable = documents.filter((doc) => doc.text.trim().length >= 30);
  const fallback = buildFallbackExtractionOutput(documents);
  if (readable.length === 0) {
    return {
      output: fallback,
      validationErrors: ["No document had enough readable text for AI field extraction."],
      failedAttempts: [],
      usedModel: false,
      aiUnavailable: false,
      tokensIn: null,
      tokensOut: null,
      latencyMs: 0,
    };
  }

  const start = Date.now();

  const gate = await gateRequestWithJev({
    purpose: "read an uploaded production intake document (brief, script, budget, or client document) and extract fields from it",
    request: buildStitchedRawText(readable).slice(0, 6000),
    checks: ["off_topic"],
  });
  if (!gate.proceed) {
    return {
      output: fallback,
      validationErrors: [gate.message],
      failedAttempts: [],
      usedModel: false,
      aiUnavailable: false,
      tokensIn: null,
      tokensOut: null,
      latencyMs: Date.now() - start,
    };
  }

  const userMessage = buildExtractionPrompt(readable, currentFields);
  const failedAttempts: { attemptNumber: number; error: string }[] = [];
  let prompt = userMessage;

  const callModel: IntakeExtractionGenerator =
    generate ??
    (async ({ prompt: attemptPrompt }) =>
      generateObject({
        model: INTAKE_DOCUMENT_MODEL,
        schemaName: "ProjectEngineIntakeDocumentExtraction",
        schemaDescription:
          "Extract reviewable Project Engine intake field suggestions with source quotes from uploaded production documents.",
        schema: intakeExtractionOutputSchema,
        system: SYSTEM_PROMPT,
        prompt: attemptPrompt,
        temperature: 0.1,
        experimental_repairText: async ({ text }) => text,
      }));

  // Pass one often extracts good, well-sourced fields and trips validation on
  // one of them. The old loop returned pass two whatever it contained, so a
  // repair that threw (or came back worse) discarded everything pass one found
  // and the review panel had nothing to apply. Keep the best rejected pass.
  type PartialExtractionCandidate = {
    output: IntakeExtractionOutput;
    validationErrors: string[];
    tokensIn: number | null;
    tokensOut: number | null;
  };
  let bestPartial: PartialExtractionCandidate | null = null;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const result = await callModel({ prompt });
      const output = normalizeOutputForCurrentFields(
        {
          ...result.object,
          fieldDrafts: mergeRawTextDraft(fallback.fieldDrafts[0], result.object.fieldDrafts),
        },
        currentFields,
      );
      const validationErrors = validateDraftEvidence(output, readable);
      const filteredOutput = filterInvalidDrafts(output, validationErrors);
      if (validationErrors.length === 0) {
        return {
          output: filteredOutput,
          validationErrors,
          failedAttempts,
          usedModel: true,
          aiUnavailable: false,
          tokensIn: result.usage?.inputTokens ?? null,
          tokensOut: result.usage?.outputTokens ?? null,
          latencyMs: Date.now() - start,
        };
      }
      bestPartial = chooseBestPartialExtraction(bestPartial, {
        output: filteredOutput,
        validationErrors,
        tokensIn: result.usage?.inputTokens ?? null,
        tokensOut: result.usage?.outputTokens ?? null,
      });
      if (attempt === 2 && bestPartial) {
        return {
          ...bestPartial,
          failedAttempts,
          usedModel: true,
          aiUnavailable: false,
          latencyMs: Date.now() - start,
        };
      }
      failedAttempts.push({ attemptNumber: attempt, error: validationErrors.join("; ") });
      prompt = `${userMessage}\n\nValidation errors from the previous attempt:\n${validationErrors.map((error) => `- ${error}`).join("\n")}\n\nReturn a corrected object. Use exact quotes copied from the supplied source documents.`;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown model extraction error";
      failedAttempts.push({ attemptNumber: attempt, error: message });
      const retained = bestPartial;
      // The model never ran, so a retry buys the same rejection and the
      // fallback must not read like the documents were analyzed. Still returns
      // (never throws): the staged files and the run receipt are unaffected.
      // A partial from an earlier pass is kept if there is one: that pass DID
      // read the documents, so `aiUnavailable` would be a lie about it.
      if (isCreditBalanceError(error)) {
        if (retained) {
          return {
            ...retained,
            validationErrors: [...retained.validationErrors, message],
            failedAttempts,
            usedModel: true,
            aiUnavailable: false,
            latencyMs: Date.now() - start,
          };
        }
        return {
          output: { ...fallback, summary: INTAKE_DOCUMENT_AI_UNAVAILABLE_SUMMARY },
          validationErrors: [INTAKE_DOCUMENT_AI_UNAVAILABLE_SUMMARY],
          failedAttempts,
          usedModel: false,
          aiUnavailable: true,
          tokensIn: null,
          tokensOut: null,
          latencyMs: Date.now() - start,
        };
      }
      if (attempt === 2) {
        if (retained) {
          // A repair that threw must not erase what pass one already found.
          return {
            ...retained,
            validationErrors: [...retained.validationErrors, message],
            failedAttempts,
            usedModel: true,
            aiUnavailable: false,
            latencyMs: Date.now() - start,
          };
        }
        return {
          output: fallback,
          validationErrors: [message],
          failedAttempts,
          usedModel: true,
          aiUnavailable: false,
          tokensIn: null,
          tokensOut: null,
          latencyMs: Date.now() - start,
        };
      }
    }
  }

  return {
    output: fallback,
    validationErrors: ["Extraction ended without a valid model result."],
    failedAttempts,
    usedModel: failedAttempts.length > 0,
    aiUnavailable: false,
    tokensIn: null,
    tokensOut: null,
    latencyMs: Date.now() - start,
  };
}

export function validateDraftEvidence(
  output: IntakeExtractionOutput,
  documents: Pick<ExtractedDocumentArtifact, "id" | "filename" | "text">[],
): string[] {
  const errors: string[] = [];
  for (const draft of output.fieldDrafts) {
    if (draft.field === "rawText" && draft.value) continue;
    if (draft.value === null || draft.value === "") continue;
    if (!draft.sourceDocumentId || !draft.quote) {
      errors.push(`${draft.field} is missing source provenance.`);
      continue;
    }
    const doc = documents.find((item) => item.id === draft.sourceDocumentId);
    if (!doc) {
      errors.push(`${draft.field} cites an unknown source document.`);
      continue;
    }
    if (!quoteExists(doc.text, draft.quote)) {
      errors.push(`${draft.field} quote was not found in ${doc.filename}.`);
    }
    if ((draft.field === "budgetRangeMin" || draft.field === "budgetRangeMax") && typeof draft.value === "number") {
      const normalizedNumber = String(draft.value).replace(/\.0+$/, "");
      const numericQuote = draft.quote.replace(/[$,\s]/g, "");
      if (!numericQuote.includes(normalizedNumber)) {
        errors.push(`${draft.field} numeric value must be present in its source quote.`);
      }
    }
  }
  return errors;
}

function normalizeOutputForCurrentFields(
  output: IntakeExtractionOutput,
  currentFields: IntakeCurrentFields,
): IntakeExtractionOutput {
  const seen = new Set<string>();
  const drafts = output.fieldDrafts
    .filter((draft) => draft.value !== null && draft.value !== "")
    .filter((draft) => {
      const key = `${draft.field}:${String(draft.value)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((draft) => {
      const current = currentFields[draft.field as keyof IntakeCurrentFields];
      const currentHasValue = current !== undefined && current !== null && String(current).trim() !== "";
      return {
        ...draft,
        applyMode: currentHasValue && draft.field !== "rawText" ? "requires_review" as const : draft.applyMode,
      };
    });
  return { ...output, fieldDrafts: drafts };
}

function filterInvalidDrafts(output: IntakeExtractionOutput, validationErrors: string[]): IntakeExtractionOutput {
  if (validationErrors.length === 0) return output;
  const invalidFields = new Set(
    validationErrors
      .map((error) => INTAKE_FIELDS.find((field) => error.startsWith(`${field} `)))
      .filter((field): field is IntakeField => Boolean(field)),
  );
  return {
    ...output,
    fieldDrafts: output.fieldDrafts.map((draft) =>
      invalidFields.has(draft.field)
        ? { ...draft, confidence: Math.min(draft.confidence, 0.49), applyMode: "manual_only" }
        : draft,
    ),
  };
}

function mergeRawTextDraft(rawDraft: IntakeFieldDraft | undefined, drafts: IntakeFieldDraft[]): IntakeFieldDraft[] {
  if (!rawDraft) return drafts;
  const withoutRaw = drafts.filter((draft) => draft.field !== "rawText");
  return [rawDraft, ...withoutRaw];
}

function buildExtractionPrompt(
  documents: ExtractedDocumentArtifact[],
  currentFields: IntakeCurrentFields,
): string {
  const docs = documents
    .map((doc) => {
      const lines = doc.text.split(/\n/).slice(0, 400);
      return [
        `<document id="${doc.id}" filename="${doc.filename}">`,
        lines.join("\n").slice(0, 14000),
        "</document>",
      ].join("\n");
    })
    .join("\n\n");

  return [
    "Current New Intake fields. Do not overwrite non-empty fields; mark those suggestions requires_review.",
    JSON.stringify(currentFields, null, 2),
    "",
    "Uploaded source documents:",
    docs,
    "",
    "Return reviewable field suggestions. Every suggested field except rawText must cite an exact quote copied from a source document.",
  ].join("\n");
}

const SYSTEM_PROMPT = `You are Production Engine's intake document extractor.

Return only structured data that can be reviewed by a producer. This is extraction, not autonomous action.

Rules:
- Be conservative. If a date is vague, leave the date field out and add an unknown.
- Budget numeric fields require an explicit dollar quote in the source text.
- Use exact source quotes. Do not paraphrase quotes.
- Keep low-confidence or conflicting values as requires_review.
- Do not invent title, client, dates, budget, locations, crew, gear, deliverables, or risks.
- Preserve production gaps as unknowns or risks.`;

function emptyParsedBrief(): ParsedBrief {
  return {
    client: "",
    agency: "",
    contacts: [],
    dates: {
      shoot_start: null,
      shoot_end: null,
      delivery: null,
      proposal_due: null,
    },
    deliverables: [],
    locations: [],
    crew: [],
    equipment: [],
    budget_clues: "",
    budget_range_min: null,
    budget_range_max: null,
    project_type: null,
    schedule_flexibility: null,
    unknowns: [],
    risks: [],
    recommended_next_steps: [],
  };
}

function isTextLike(mimeType: string, extension: string) {
  return (
    mimeType.startsWith("text/") ||
    ["txt", "md", "markdown", "json", "rtf"].includes(extension)
  );
}

function isXlsx(mimeType: string, extension: string) {
  return extension === "xlsx" || mimeType.includes("spreadsheetml");
}

function isDocx(mimeType: string, extension: string) {
  return extension === "docx" || mimeType.includes("wordprocessingml");
}

function isPptx(mimeType: string, extension: string) {
  return extension === "pptx" || mimeType.includes("presentationml");
}

function isPdf(mimeType: string, extension: string) {
  return extension === "pdf" || mimeType === "application/pdf";
}

function isImage(mimeType: string, extension: string) {
  return mimeType.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "gif", "heic", "heif", "tif", "tiff"].includes(extension);
}

function extractorLabel(mimeType: string, extension: string) {
  if (isXlsx(mimeType, extension)) return "exceljs";
  if (isDocx(mimeType, extension) || isPptx(mimeType, extension)) return "office-xml";
  if (isPdf(mimeType, extension)) return "pdf-text-layer-lite";
  if (isImage(mimeType, extension)) return "sharp-metadata";
  if (mimeType.includes("csv") || extension === "csv") return "csv-parse";
  if (isTextLike(mimeType, extension)) return "utf8-text";
  return "manual-review";
}

function cellToText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    const rich = value as { text?: string; result?: unknown; hyperlink?: string };
    return String(rich.text ?? rich.result ?? rich.hyperlink ?? "");
  }
  return String(value);
}

function tableRowsToText(title: string, rows: unknown[][]): string {
  const body = rows
    .slice(0, 250)
    .map((row) => row.map((cell) => String(cell ?? "").trim()).filter(Boolean).join(" | "))
    .filter(Boolean)
    .join("\n");
  return `${title}\n${body}`.trim();
}

function extractOfficeXmlText(xml: string | undefined): string {
  if (!xml) return "";
  try {
    xmlParser.parse(xml);
  } catch {
    // Parsing is a sanity check only; regex extraction below is more tolerant
    // of namespace differences across Office documents.
  }
  const matches = [...xml.matchAll(/<(?:w:t|a:t)[^>]*>([\s\S]*?)<\/(?:w:t|a:t)>/g)];
  const text = matches.map((match) => decodeXml(match[1])).join(" ");
  return cleanExtractedText(text);
}

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'");
}

function extractReadablePdfStrings(buffer: Buffer): string {
  const raw = buffer.toString("latin1");
  const literalStrings = [...raw.matchAll(/\((?:\\.|[^\\)]){4,}\)/g)]
    .map((match) => match[0].slice(1, -1).replace(/\\([\\()])/g, "$1"))
    .filter((value) => /[A-Za-z0-9]/.test(value));
  const asciiRuns = raw.match(/[A-Za-z0-9][A-Za-z0-9 $.,:;@/#&()\-[\]\n\r]{8,}/g) ?? [];
  return cleanExtractedText([...literalStrings, ...asciiRuns].join("\n")).slice(0, 20000);
}

function cleanExtractedText(value: string): string {
  return value
    .replace(/\r/g, "\n")
    .replace(/\t/g, " ")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function numericSuffix(value: string): number {
  const match = value.match(/(\d+)(?!.*\d)/);
  return match ? Number(match[1]) : 0;
}

function quoteExists(text: string, quote: string): boolean {
  const normalizedText = normalizeEvidenceText(text);
  const normalizedQuote = normalizeEvidenceText(quote);
  return normalizedQuote.length > 0 && normalizedText.includes(normalizedQuote);
}

function normalizeEvidenceText(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

export function coerceProjectType(value: unknown): (typeof PROJECT_TYPES)[number] | undefined {
  return typeof value === "string" && (PROJECT_TYPES as readonly string[]).includes(value)
    ? (value as (typeof PROJECT_TYPES)[number])
    : undefined;
}

export function coerceIntakeStage(value: unknown): (typeof INTAKE_STAGES)[number] | undefined {
  return typeof value === "string" && (INTAKE_STAGES as readonly string[]).includes(value)
    ? (value as (typeof INTAKE_STAGES)[number])
    : undefined;
}

export function coerceScheduleFlexibility(value: unknown): (typeof SCHEDULE_FLEX)[number] | undefined {
  return typeof value === "string" && (SCHEDULE_FLEX as readonly string[]).includes(value)
    ? (value as (typeof SCHEDULE_FLEX)[number])
    : undefined;
}

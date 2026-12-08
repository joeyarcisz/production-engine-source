/**
 * Extraction orchestrator (Phase 5 wire). Turns staged bytes into text,
 * HONESTLY: the Magika manifest routes first (detect-before-extract: a
 * QUARANTINE never touches an extractor), converters are named + versioned for
 * provenance, and every failure degrades to MANUAL_REVIEW instead of
 * counterfeiting success. The one LLM call here (reading PDFs/images) goes
 * through the model-call contract (named schema + validation + retry/repair +
 * diagnostics, C3); its generator is injectable so the whole orchestrator is
 * unit-testable without a live gateway.
 */
import { generateObject } from "ai";
import { readOfficeXml } from "../document-intake";
import { runStructuredModelCall, ModelCallError, type ModelCallDiagnostics } from "../ai/model-call";
import { intakeExtractionResultSchema, type IntakeExtractionResult } from "./schemas";
import { binaryNoiseRatio, type MagikaManifest } from "./content-detector";

const AI_READ_MODEL = "anthropic/claude-sonnet-4.6";
const EXTRACTED_TEXT_MAX_CHARS = 200_000;

/** Converter names + versions, pinned provenance on every extraction run. */
export const CONVERTER_VERSIONS = {
  none: "none@v1",
  direct_text: "direct_text@v1",
  office_xml: "office_xml@v1",
  ai_document_read: "ai_document_read@v1",
} as const;
export type ConverterName = keyof typeof CONVERTER_VERSIONS;

export interface ExtractionOutcome {
  status: "SUCCEEDED" | "MANUAL_REVIEW" | "FAILED";
  converter: ConverterName;
  converterVersion: string;
  /** Extracted text on success; null when nothing trustworthy came out. */
  text: string | null;
  warnings: string[];
  /** Model-call receipt when the AI reader ran (success OR failure). */
  diagnostics: ModelCallDiagnostics | null;
}

/** Injectable AI document reader (the default wraps generateObject). */
export type AiDocumentReader = (args: {
  bytes: Uint8Array;
  filename: string;
  mediaType: string;
}) => Promise<{ data: IntakeExtractionResult; diagnostics: ModelCallDiagnostics }>;

const TEXT_LABELS = new Set(["txt", "markdown", "csv", "json", "xml", "html"]);
const AI_READ_LABELS = new Set(["pdf", "png", "jpeg", "gif"]);
const OFFICE_EXTS = new Set(["docx", "pptx", "xlsx"]);
/** Compressed containers that must never fall into a plain text decode. */
const BINARY_CONTAINER_LABELS = new Set(["zip"]);

function extensionFor(filename: string): string {
  const match = filename.toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] ?? "";
}

function clampText(text: string, warnings: string[]): string {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\u0000/g, "").trim();
  if (normalized.length <= EXTRACTED_TEXT_MAX_CHARS) return normalized;
  warnings.push(
    `Extracted text exceeded ${EXTRACTED_TEXT_MAX_CHARS.toLocaleString()} characters and was truncated (head + tail kept).`
  );
  const head = Math.floor(EXTRACTED_TEXT_MAX_CHARS * 0.75);
  return (
    normalized.slice(0, head) +
    "\n\n[document truncated for model context]\n\n" +
    normalized.slice(-(EXTRACTED_TEXT_MAX_CHARS - head))
  );
}

const AI_READ_SYSTEM = [
  "You read client-supplied production documents for a production estimator.",
  "Extract every estimating-relevant detail from the file: dates, markets, locations, schedule, deliverables, formats, usage, talent, crew, gear, post, travel, budget mentions, constraints, and risks.",
  "Do not estimate price. Do not summarize away concrete details.",
  "If any part is unreadable, mark it [unreadable] and keep going.",
  "Set readable=false ONLY when the document as a whole cannot be trusted as production-brief input.",
].join(" ");

/** Default AI reader: generateObject + the named schema through the contract. */
export const defaultAiDocumentReader: AiDocumentReader = async ({ bytes, filename, mediaType }) => {
  const buffer = Buffer.from(bytes);
  const isImage = mediaType.startsWith("image/");
  return runStructuredModelCall({
    name: "intake.extraction-result",
    schema: intakeExtractionResultSchema,
    model: AI_READ_MODEL,
    prompt: `Read the uploaded document (${filename}) end to end and extract the estimating-relevant brief.`,
    generate: async ({ model, prompt, repairNote }) => {
      const { object } = await generateObject({
        model,
        schema: intakeExtractionResultSchema,
        system: AI_READ_SYSTEM,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: repairNote ? `${prompt}\n\n${repairNote}` : prompt },
              isImage
                ? { type: "image", image: buffer, mediaType }
                : { type: "file", data: buffer, filename, mediaType },
            ],
          },
        ],
        temperature: 0,
      });
      return { object };
    },
  });
};

function manualReview(
  converter: ConverterName,
  warnings: string[],
  diagnostics: ModelCallDiagnostics | null = null,
  text: string | null = null
): ExtractionOutcome {
  return {
    status: "MANUAL_REVIEW",
    converter,
    converterVersion: CONVERTER_VERSIONS[converter],
    text,
    warnings,
    diagnostics,
  };
}

/**
 * Extract text from staged bytes, routed by the Magika manifest.
 * QUARANTINE never reaches a converter; unreadable/failed extraction degrades
 * to MANUAL_REVIEW (honest), never a silent empty success.
 */
export async function extractContent(args: {
  bytes: Uint8Array;
  manifest: MagikaManifest;
  filename?: string | null;
  aiRead?: AiDocumentReader;
}): Promise<ExtractionOutcome> {
  const { bytes, manifest } = args;
  const filename = args.filename ?? "uploaded-content";

  // Detect-before-extract: a quarantined artifact is NEVER extracted.
  if (manifest.route === "QUARANTINE") {
    return manualReview("none", [
      `Content quarantined by byte-level detection (label "${manifest.label}", confidence ${manifest.score}). Held for manual review.`,
    ]);
  }

  const warnings: string[] = [];

  if (TEXT_LABELS.has(manifest.label)) {
    const decoded = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    const text = clampText(decoded, warnings);
    if (!text) {
      return manualReview("direct_text", [...warnings, "Decoded text was empty; held for manual review."]);
    }
    return {
      status: "SUCCEEDED",
      converter: "direct_text",
      converterVersion: CONVERTER_VERSIONS.direct_text,
      text,
      warnings,
      diagnostics: null,
    };
  }

  if (manifest.label === "zip" && OFFICE_EXTS.has(extensionFor(filename))) {
    try {
      const officeText = await readOfficeXml(Buffer.from(bytes), extensionFor(filename));
      const text = clampText(officeText, warnings);
      if (!text) {
        return manualReview("office_xml", [
          ...warnings,
          "No readable Office XML text was found; held for manual review.",
        ]);
      }
      return {
        status: "SUCCEEDED",
        converter: "office_xml",
        converterVersion: CONVERTER_VERSIONS.office_xml,
        text,
        warnings,
        diagnostics: null,
      };
    } catch (error) {
      return manualReview("office_xml", [
        ...warnings,
        `Office document could not be read (${error instanceof Error ? error.message : String(error)}); held for manual review.`,
      ]);
    }
  }

  if (AI_READ_LABELS.has(manifest.label)) {
    const aiRead = args.aiRead ?? defaultAiDocumentReader;
    try {
      const { data, diagnostics } = await aiRead({ bytes, filename, mediaType: manifest.mime });
      if (!data.readable) {
        // Clamp FIRST: clampText may append a truncation warning, and the
        // warnings array below must include it (argument evaluation order).
        const keptText = data.text ? clampText(data.text, warnings) : null;
        return manualReview(
          "ai_document_read",
          [...warnings, ...data.warnings, "The document reader judged this file unreadable; held for manual review."],
          diagnostics,
          keptText
        );
      }
      const text = clampText(data.text, warnings);
      if (!text) {
        return manualReview(
          "ai_document_read",
          [...warnings, ...data.warnings, "The document reader returned no text; held for manual review."],
          diagnostics
        );
      }
      return {
        status: "SUCCEEDED",
        converter: "ai_document_read",
        converterVersion: CONVERTER_VERSIONS.ai_document_read,
        text,
        warnings: [...warnings, ...data.warnings],
        diagnostics,
      };
    } catch (error) {
      if (error instanceof ModelCallError) {
        // Contract exhausted its repairs: degrade honestly, keep the receipt.
        return manualReview(
          "ai_document_read",
          [...warnings, "Document read failed schema validation after retries; held for manual review."],
          error.diagnostics
        );
      }
      return manualReview("ai_document_read", [
        ...warnings,
        `Document read failed (${error instanceof Error ? error.message : String(error)}); held for manual review.`,
      ]);
    }
  }

  // Known binary containers with no matching converter (a plain zip that is
  // not an Office document) are NEVER text-decoded: a lossy decode of
  // compressed bytes would flow mojibake into estimation as "success".
  if (BINARY_CONTAINER_LABELS.has(manifest.label)) {
    return manualReview("none", [
      ...warnings,
      `No converter available for container "${manifest.label}"; held for manual review.`,
    ]);
  }

  // EXTRACT-routed unknown label: a plain text decode is allowed only when
  // the decoded bytes actually look like text, else hold for review.
  const decoded = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const text = clampText(decoded, warnings);
  if (text && manifest.score >= 0.5 && binaryNoiseRatio(bytes) <= 0.1) {
    return {
      status: "SUCCEEDED",
      converter: "direct_text",
      converterVersion: CONVERTER_VERSIONS.direct_text,
      text,
      warnings: [...warnings, `No dedicated converter for label "${manifest.label}"; used a plain text decode.`],
      diagnostics: null,
    };
  }
  return manualReview("none", [
    ...warnings,
    `No converter available for label "${manifest.label}"; held for manual review.`,
  ]);
}

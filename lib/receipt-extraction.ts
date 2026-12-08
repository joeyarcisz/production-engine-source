/**
 * Receipt AI extraction (receipt capture).
 *
 * A producer snaps or uploads a receipt and this turns it into a draft
 * expense: vendor, total, date, a short description, and a budget-line
 * suggestion drawn from the project's own budget lines, never invented. The
 * model call goes through the repo's structured-output contract
 * (lib/ai/model-call.ts: named schema, validation, bounded repair,
 * diagnostics), the same pattern lib/intake/extract.ts uses to read a
 * document's bytes. The generator is injectable so extraction is unit
 * testable without a live gateway.
 *
 * Money is integer cents (C2): the model may see a receipt printed in
 * dollars, but totalCents on the wire and in the schema is always cents, and
 * clampReceiptDraft below re-derives it defensively in case the model hands
 * back a dollar figure anyway.
 */
import { generateObject } from "ai";
import { z } from "zod";
import { runStructuredModelCall, type ModelCallDiagnostics } from "@/lib/ai/model-call";

export const RECEIPT_EXTRACTION_MODEL = "anthropic/claude-sonnet-4.6";

/** A budget line the model is allowed to suggest, and nothing else. */
export interface ReceiptBudgetLineOption {
  id: string;
  category: string;
  description: string;
}

/** Cents bounded to Postgres INT4, the same ceiling lib/intake/schemas.ts uses. */
const nonNegIntCents = z.number().int().nonnegative().max(2_147_483_647);

/**
 * The raw model schema. suggestedBudgetLineItemId is a bare string here (the
 * model does not know the allow-list at the type level); extractReceipt
 * clamps it to one of the ids it was actually given, or null.
 */
const rawReceiptExtractionSchema = z.object({
  vendorName: z.string().trim().min(1).max(200).nullable(),
  /** Integer cents. The model is instructed to convert from a printed dollar total. */
  totalCents: nonNegIntCents.nullable(),
  /** ISO date (YYYY-MM-DD) the receipt was incurred on, or null if illegible. */
  date: z.string().trim().nullable(),
  /** A short human description of the purchase, e.g. "Parking, day 3 unit base". */
  description: z.string().trim().max(500).nullable(),
  suggestedBudgetLineItemId: z.string().trim().min(1).nullable(),
  /** The model's own confidence in this read, 0 (illegible) to 1 (certain). */
  confidence: z.number().min(0).max(1),
});
export type RawReceiptExtraction = z.infer<typeof rawReceiptExtractionSchema>;

/** The clamped, trustworthy result extractReceipt returns. */
export const receiptDraftSchema = z.object({
  vendorName: z.string().nullable(),
  totalCents: nonNegIntCents.nullable(),
  date: z.string().nullable(),
  description: z.string().nullable(),
  suggestedBudgetLineItemId: z.string().nullable(),
  confidence: z.number().min(0).max(1),
});
export type ReceiptDraft = z.infer<typeof receiptDraftSchema>;

/** Injectable structured generator, matching lib/ai/model-call.ts's shape. */
export type ReceiptExtractionGenerator = Parameters<
  typeof runStructuredModelCall<RawReceiptExtraction>
>[0]["generate"];

const RECEIPT_SYSTEM = [
  "You read a photographed or scanned purchase receipt for a video production's expense tracking.",
  "Extract the vendor name, the TOTAL amount in integer CENTS (convert from whatever currency figure is printed, e.g. $84.50 -> 8450), the date of purchase as YYYY-MM-DD, and a short (under 10 words) description of what was bought.",
  "You will also be given a list of this project's budget lines (id, category, description). If the purchase clearly belongs to one of them, return its id as suggestedBudgetLineItemId. If none fits, or you are not sure, return null. NEVER invent an id that was not given to you.",
  "Set confidence low (under 0.5) when the receipt is blurry, partially cut off, or any field is a guess. Any field you cannot read at all is null, not a guess.",
].join(" ");

function budgetLinesPrompt(budgetLines: ReceiptBudgetLineOption[]): string {
  if (budgetLines.length === 0) {
    return "This project has no budget lines yet, so suggestedBudgetLineItemId must be null.";
  }
  const rows = budgetLines
    .map((line) => `- ${line.id}: ${line.category} (${line.description})`)
    .join("\n");
  return `This project's budget lines (pick one id, or null):\n${rows}`;
}

/** Clamp a raw model result to what the caller can actually trust. */
export function clampReceiptDraft(
  raw: RawReceiptExtraction,
  budgetLines: ReceiptBudgetLineOption[],
): ReceiptDraft {
  const allowedIds = new Set(budgetLines.map((line) => line.id));
  const suggestedBudgetLineItemId =
    raw.suggestedBudgetLineItemId && allowedIds.has(raw.suggestedBudgetLineItemId)
      ? raw.suggestedBudgetLineItemId
      : null;
  const date =
    raw.date && /^\d{4}-\d{2}-\d{2}$/.test(raw.date.trim()) ? raw.date.trim() : null;
  return {
    vendorName: raw.vendorName?.trim() || null,
    totalCents:
      raw.totalCents !== null && Number.isFinite(raw.totalCents) && raw.totalCents >= 0
        ? Math.round(raw.totalCents)
        : null,
    date,
    description: raw.description?.trim() || null,
    suggestedBudgetLineItemId,
    confidence: Math.min(1, Math.max(0, raw.confidence)),
  };
}

const defaultGenerate = (
  bytes: Uint8Array,
  filename: string,
  mediaType: string,
): ReceiptExtractionGenerator => {
  const buffer = Buffer.from(bytes);
  const isImage = mediaType.startsWith("image/");
  return async ({ model, system, prompt, repairNote }) => {
    const { object } = await generateObject({
      model,
      schema: rawReceiptExtractionSchema,
      system,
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
  };
};

/**
 * Read a receipt image/PDF and return a draft expense clamped to this
 * project's real budget lines. Throws ModelCallError (from
 * runStructuredModelCall) when every attempt, including repairs, fails; the
 * caller degrades to a manual, empty draft rather than swallowing the error.
 */
export async function extractReceipt(args: {
  bytes: Uint8Array;
  filename: string;
  mediaType: string;
  budgetLines: ReceiptBudgetLineOption[];
  model?: string;
  generate?: ReceiptExtractionGenerator;
}): Promise<{ draft: ReceiptDraft; raw: RawReceiptExtraction; diagnostics: ModelCallDiagnostics }> {
  const model = args.model ?? RECEIPT_EXTRACTION_MODEL;
  const generate =
    args.generate ?? defaultGenerate(args.bytes, args.filename, args.mediaType);
  const { data, diagnostics } = await runStructuredModelCall({
    name: "receipt.extraction-result",
    schema: rawReceiptExtractionSchema,
    model,
    system: RECEIPT_SYSTEM,
    prompt: `Read the uploaded receipt (${args.filename}) and extract its fields.\n\n${budgetLinesPrompt(args.budgetLines)}`,
    generate,
  });
  return { draft: clampReceiptDraft(data, args.budgetLines), raw: data, diagnostics };
}

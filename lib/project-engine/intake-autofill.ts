/**
 * Autofill rules for the Project Engine drop-to-estimate intake.
 *
 * The intake page runs upload, extract, create, parse, and estimate as one
 * automatic chain, so nothing renders between extraction and the POST body.
 * React state writes are async, which means the chain cannot set field state
 * and read it back in the same pass; it resolves the payload through these
 * pure functions instead and hands the result straight to the request.
 *
 * Keeping the rules here also puts them under the repo's node-environment
 * vitest setup, which matters most for the money fields.
 */
import {
  PROJECT_TYPE_OPTIONS,
  INTAKE_STAGE_OPTIONS,
  SCHEDULE_FLEXIBILITY_OPTIONS,
} from "@/lib/intake-types";
import { toAdminDateInputValue } from "@/lib/admin-date-input";
import { parseMoney } from "@/lib/money-input";

export const INTAKE_AUTOFILL_FIELDS = [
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

export type IntakeAutofillField = (typeof INTAKE_AUTOFILL_FIELDS)[number];

export type IntakeApplyMode =
  | "apply_to_empty"
  | "requires_review"
  | "manual_only";

export interface IntakeExtractedDraft {
  field: IntakeAutofillField;
  value: string | number | boolean | null;
  confidence: number;
  sourceDocumentId?: string | null;
  sourceFilename?: string | null;
  quote?: string | null;
  reason?: string | null;
  applyMode: IntakeApplyMode;
}

export type IntakeFieldValues = Record<IntakeAutofillField, string>;

export type IntakeSkipReason =
  | "empty_value"
  | "manual_only"
  | "field_already_set"
  | "unrecognized_option"
  | "unreadable_date"
  | "unreadable_amount"
  | "money_needs_confirmation";

export interface IntakeSkippedDraft {
  field: IntakeAutofillField;
  reason: IntakeSkipReason;
  value: string;
}

export interface IntakeAutofillResult {
  fields: IntakeFieldValues;
  applied: IntakeAutofillField[];
  skipped: IntakeSkippedDraft[];
}

/** Minimum length the briefs API accepts for `rawText`. */
export const MIN_BRIEF_TEXT_LENGTH = 10;

/** Maximum length the briefs API accepts for `title`. */
export const MAX_BRIEF_TITLE_LENGTH = 200;

const MONEY_FIELDS = new Set<IntakeAutofillField>([
  "budgetRangeMin",
  "budgetRangeMax",
]);

const DATE_FIELDS = new Set<IntakeAutofillField>([
  "proposalDueDate",
  "targetStartDate",
  "targetEndDate",
  "deliveryDeadline",
]);

const OPTION_VALUES: Partial<Record<IntakeAutofillField, ReadonlySet<string>>> =
  {
    projectType: new Set(PROJECT_TYPE_OPTIONS.map((option) => option.value)),
    intakeStage: new Set(INTAKE_STAGE_OPTIONS.map((option) => option.value)),
    scheduleFlexibility: new Set(
      SCHEDULE_FLEXIBILITY_OPTIONS.map((option) => option.value),
    ),
  };

export function emptyIntakeFields(): IntakeFieldValues {
  return INTAKE_AUTOFILL_FIELDS.reduce((fields, field) => {
    fields[field] = "";
    return fields;
  }, {} as IntakeFieldValues);
}

function draftText(value: IntakeExtractedDraft["value"]): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

/**
 * Apply extracted drafts onto the current field values.
 *
 * Three rules carry the weight:
 *  - A field the producer already filled is never overwritten. `rawText` is
 *    the exception: document text is appended to pasted text so neither side
 *    is lost.
 *  - `manual_only` drafts are dropped. The extractor sets that mode when a
 *    draft failed source-quote validation, so its value is not evidenced.
 *  - Budget amounts apply only at `apply_to_empty`. Every other mode means
 *    low confidence or two source documents that disagree, and a wrong number
 *    here silently drives the whole estimate. Leaving it blank is the same
 *    state as a producer who never typed a budget, which the estimate already
 *    handles.
 */
export function applyExtractedDrafts(
  current: IntakeFieldValues,
  drafts: IntakeExtractedDraft[],
): IntakeAutofillResult {
  const fields: IntakeFieldValues = { ...current };
  const applied: IntakeAutofillField[] = [];
  const skipped: IntakeSkippedDraft[] = [];

  for (const draft of drafts) {
    const text = draftText(draft.value);

    if (!text) {
      skipped.push({ field: draft.field, reason: "empty_value", value: text });
      continue;
    }
    if (draft.applyMode === "manual_only") {
      skipped.push({ field: draft.field, reason: "manual_only", value: text });
      continue;
    }
    if (
      MONEY_FIELDS.has(draft.field) &&
      draft.applyMode !== "apply_to_empty"
    ) {
      skipped.push({
        field: draft.field,
        reason: "money_needs_confirmation",
        value: text,
      });
      continue;
    }

    const existing = fields[draft.field].trim();

    if (draft.field === "rawText") {
      fields.rawText = existing ? `${existing}\n\n---\n\n${text}` : text;
      applied.push("rawText");
      continue;
    }

    if (existing) {
      skipped.push({
        field: draft.field,
        reason: "field_already_set",
        value: text,
      });
      continue;
    }

    const options = OPTION_VALUES[draft.field];
    if (options) {
      if (!options.has(text)) {
        skipped.push({
          field: draft.field,
          reason: "unrecognized_option",
          value: text,
        });
        continue;
      }
      fields[draft.field] = text;
      applied.push(draft.field);
      continue;
    }

    if (DATE_FIELDS.has(draft.field)) {
      const date = toAdminDateInputValue(text);
      if (!date) {
        skipped.push({
          field: draft.field,
          reason: "unreadable_date",
          value: text,
        });
        continue;
      }
      fields[draft.field] = date;
      applied.push(draft.field);
      continue;
    }

    if (MONEY_FIELDS.has(draft.field)) {
      const amount = parseMoney(text.replace(/[$,\s]/g, ""));
      if (amount === null || amount < 0) {
        skipped.push({
          field: draft.field,
          reason: "unreadable_amount",
          value: text,
        });
        continue;
      }
      fields[draft.field] = String(amount);
      applied.push(draft.field);
      continue;
    }

    fields[draft.field] = text;
    applied.push(draft.field);
  }

  return { fields, applied, skipped };
}

/** Turn `acme-brand_film brief.PDF` into `Acme brand film brief`. */
export function humanizeFilename(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? filename;
  const stem = base.replace(/\.[a-z0-9]{1,8}$/i, "");
  const words = stem
    .replace(/[-_.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!words) return "";
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(
    0,
    MAX_BRIEF_TITLE_LENGTH,
  );
}

/** Longest title taken from the opening line of a pasted brief. */
const TITLE_SNIPPET_LENGTH = 80;

/**
 * The opening line of the brief, for a paste with no file to name it after.
 * Lines the document stitcher writes are skipped: on the file path a filename
 * always wins anyway, but a stitched header would make a terrible title.
 */
export function briefTextTitle(rawText: string): string {
  const line = rawText
    .split(/\r?\n/)
    .map((entry) => entry.replace(/\s+/g, " ").trim())
    .find(
      (entry) =>
        entry.length > 0 &&
        !entry.startsWith("Source file:") &&
        !entry.startsWith("Document ID:"),
    );
  if (!line) return "";
  if (line.length <= TITLE_SNIPPET_LENGTH) return line;

  const cut = line.slice(0, TITLE_SNIPPET_LENGTH);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 20 ? cut.slice(0, lastSpace) : cut).trim();
}

/**
 * The briefs API requires a title, and the producer is never asked for one in
 * the drop flow. `parseBriefIntake` fills empty scalar columns afterwards but
 * never touches the title, so whatever is chosen here is what the brief keeps.
 */
export function deriveIntakeTitle({
  fields,
  filenames,
}: {
  fields: IntakeFieldValues;
  filenames: string[];
}): string {
  const candidates = [
    fields.title.trim(),
    fields.clientName.trim(),
    ...filenames.map(humanizeFilename),
    briefTextTitle(fields.rawText),
  ];
  const chosen = candidates.find((candidate) => candidate.length > 0);
  return (chosen ?? "Untitled intake").slice(0, MAX_BRIEF_TITLE_LENGTH);
}

/**
 * True when the intake carries real source text rather than a placeholder
 * written because nothing was readable. Gates the parse and estimate steps:
 * running them on a placeholder burns two model calls to describe an empty
 * brief back to the producer.
 */
export function hasReadableBriefText(fields: IntakeFieldValues): boolean {
  return fields.rawText.trim().length >= MIN_BRIEF_TEXT_LENGTH;
}

/**
 * The stored brief text. When a file was dropped but nothing readable came
 * out (a photo of a whiteboard that would not transcribe, say), record that
 * plainly instead of failing the create. The files stay attached to the brief,
 * so the producer can open it and read them.
 */
export function deriveIntakeRawText({
  fields,
  filenames,
}: {
  fields: IntakeFieldValues;
  filenames: string[];
}): string {
  const text = fields.rawText.trim();
  if (text.length >= MIN_BRIEF_TEXT_LENGTH) return text;
  if (filenames.length === 0) return text;

  const notice = `No readable text was extracted from: ${filenames.join(", ")}. The files are attached to this intake for manual review.`;
  return text ? `${text}\n\n${notice}` : notice;
}

export interface BriefPayloadInput {
  fields: IntakeFieldValues;
  filenames: string[];
  contactPersonId?: string | null;
  stagedDocumentIds?: string[];
  extractionRunId?: string | null;
}

/**
 * Build the exact `POST /api/scope-engine/briefs` body.
 *
 * `budgetRangeMin` / `budgetRangeMax` are `Float?` dollars-with-cents on
 * Brief, so `parseMoney` output goes across unscaled. There is no cents
 * conversion at this boundary.
 */
export function buildBriefPayload({
  fields,
  filenames,
  contactPersonId,
  stagedDocumentIds = [],
  extractionRunId,
}: BriefPayloadInput): Record<string, unknown> {
  const budgetRangeMin = parseMoney(fields.budgetRangeMin);
  const budgetRangeMax = parseMoney(fields.budgetRangeMax);

  const payload: Record<string, unknown> = {
    title: deriveIntakeTitle({ fields, filenames }),
    rawText: deriveIntakeRawText({ fields, filenames }),
    // No market: the server files the brief under the workspace's home
    // market. This body once carried one fixed market for every workspace.
    projectType: fields.projectType || undefined,
    clientName: fields.clientName.trim() || undefined,
    agency: fields.agency.trim() || undefined,
    primaryContactName: fields.primaryContactName.trim() || undefined,
    primaryContactEmail: fields.primaryContactEmail.trim() || undefined,
    primaryContactPhone: fields.primaryContactPhone.trim() || undefined,
    contactPersonId: contactPersonId || undefined,
    intakeStage: fields.intakeStage || undefined,
    proposalDueDate: fields.proposalDueDate || undefined,
    targetStartDate: fields.targetStartDate || undefined,
    targetEndDate: fields.targetEndDate || undefined,
    deliveryDeadline: fields.deliveryDeadline || undefined,
    scheduleFlexibility: fields.scheduleFlexibility || undefined,
    budgetKnown: budgetRangeMin !== null || budgetRangeMax !== null,
    budgetRangeMin: budgetRangeMin ?? undefined,
    budgetRangeMax: budgetRangeMax ?? undefined,
  };

  if (stagedDocumentIds.length > 0) {
    payload.stagedDocumentIds = stagedDocumentIds;
  }
  if (extractionRunId) {
    payload.extractionRunId = extractionRunId;
  }

  return payload;
}

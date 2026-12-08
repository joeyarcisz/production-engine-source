/**
 * Reviewable document-to-bid field mapping.
 *
 * The Admin intake knows more fields than the bid-only entry form. This
 * adapter deliberately limits document drafts to fields a producer can review
 * and save with a bid. It is a safety boundary: extracted budget, agency, and
 * project-classification values cannot silently become bid data here.
 */
import {
  applyExtractedDrafts,
  emptyIntakeFields,
  type IntakeExtractedDraft,
  type IntakeFieldValues,
} from "@/lib/project-engine/intake-autofill";

export interface ProductBidIntakeFields {
  title: string;
  clientName: string;
  contactName: string;
  contactEmail: string;
  targetStartDate: string;
  targetEndDate: string;
  notes: string;
}

export type ProductBidIntakeField = keyof ProductBidIntakeFields;

export interface ProductBidIntakeAutofillResult {
  fields: ProductBidIntakeFields;
  applied: ProductBidIntakeField[];
}

/** One 50K extracted document plus up to 50K of producer context. */
export const MAX_PRODUCT_BID_NOTES_LENGTH = 100_000;

const PRODUCT_FIELD_MAP: Record<
  ProductBidIntakeField,
  keyof IntakeFieldValues
> = {
  title: "title",
  clientName: "clientName",
  contactName: "primaryContactName",
  contactEmail: "primaryContactEmail",
  targetStartDate: "targetStartDate",
  targetEndDate: "targetEndDate",
  notes: "rawText",
};

const INPUT_FIELD_BY_EXTRACTED_FIELD = new Map(
  Object.entries(PRODUCT_FIELD_MAP).map(([input, extracted]) => [
    extracted,
    input as ProductBidIntakeField,
  ]),
);

const PRODUCT_FIELD_MAX_LENGTH: Partial<Record<ProductBidIntakeField, number>> = {
  title: 200,
  clientName: 200,
  contactName: 200,
  contactEmail: 320,
  notes: MAX_PRODUCT_BID_NOTES_LENGTH,
};

export function emptyProductBidIntakeFields(): ProductBidIntakeFields {
  return {
    title: "",
    clientName: "",
    contactName: "",
    contactEmail: "",
    targetStartDate: "",
    targetEndDate: "",
    notes: "",
  };
}

function asAdminIntakeFields(
  fields: ProductBidIntakeFields,
): IntakeFieldValues {
  const intake = emptyIntakeFields();
  for (const [input, extracted] of Object.entries(PRODUCT_FIELD_MAP) as Array<
    [ProductBidIntakeField, keyof IntakeFieldValues]
  >) {
    intake[extracted] = fields[input];
  }
  return intake;
}

function asProductBidIntakeFields(
  fields: IntakeFieldValues,
): ProductBidIntakeFields {
  return (Object.entries(PRODUCT_FIELD_MAP) as Array<
    [ProductBidIntakeField, keyof IntakeFieldValues]
  >).reduce((result, [input, extracted]) => {
    result[input] = fields[extracted];
    return result;
  }, emptyProductBidIntakeFields());
}

function boundedProductDrafts(
  current: ProductBidIntakeFields,
  drafts: IntakeExtractedDraft[],
) {
  return drafts.flatMap((draft) => {
    const input = INPUT_FIELD_BY_EXTRACTED_FIELD.get(draft.field);
    if (draft.applyMode !== "apply_to_empty" || !input) return [];
    if (typeof draft.value !== "string") return [draft];

    const maxLength = PRODUCT_FIELD_MAX_LENGTH[input];
    if (!maxLength) return [draft];

    if (input !== "notes") {
      return [{ ...draft, value: draft.value.slice(0, maxLength) }];
    }

    // The shared helper appends source text to producer notes. Reserve room
    // for both the user's text and its separator before we apply the draft.
    const separatorLength = current.notes.trim().length > 0 ? 7 : 0;
    const remaining =
      MAX_PRODUCT_BID_NOTES_LENGTH - current.notes.length - separatorLength;
    if (remaining <= 0) return [];
    return [{ ...draft, value: draft.value.slice(0, remaining) }];
  });
}

/**
 * Apply only unambiguous, source-backed drafts to compatible bid inputs.
 *
 * The shared helper already preserves populated user fields and normalizes
 * dates. Product intake narrows it one step further: a `requires_review`
 * draft never changes a visible bid field, even if it is text rather than
 * money. The producer can read the source warning and enter a value manually.
 */
export function applyProductBidIntakeDrafts(
  current: ProductBidIntakeFields,
  drafts: IntakeExtractedDraft[],
): ProductBidIntakeAutofillResult {
  const safeDrafts = boundedProductDrafts(current, drafts);
  const applied = applyExtractedDrafts(asAdminIntakeFields(current), safeDrafts);

  return {
    fields: asProductBidIntakeFields(applied.fields),
    applied: applied.applied.flatMap((field) => {
      const input = INPUT_FIELD_BY_EXTRACTED_FIELD.get(field);
      return input ? [input] : [];
    }),
  };
}


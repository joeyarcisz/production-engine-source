/**
 * Which template fields the SIGNER owns, and whether they were filled.
 *
 * Ported from the donor's public signing page
 * (gearedlikeamachine app/d/[token]/page.tsx:131-141), which validates exactly
 * `field.required && !field.prefilledByAdmin` over the visible fields.
 *
 * Why this exists: the admin creator deliberately renders only
 * `prefilledByAdmin` fields (components/documents/FormRenderer.tsx:
 * `if (isAdmin && !field.prefilledByAdmin) return null;`). Every field in the
 * default template set is `prefilledByAdmin: false`, so all of them belong to
 * the signer. The clone rendered the public page as a read-only value grid and
 * never collected them, so a signed NDA read "Receiving party: Not provided".
 *
 * Both the signer form and the sign API use this, so the client cannot be the
 * only thing standing between an empty document and the audit record.
 */
import type { FieldDefinition, FieldSchema } from "@/lib/document-types";
import { isDocumentFieldVisible } from "@/lib/document-field-visibility";

export function isSignerOwnedField(field: FieldDefinition): boolean {
  return !field.prefilledByAdmin;
}

function hasValue(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "boolean") return true;
  return String(value).trim() !== "";
}

/** Donor parity: an address must carry a real street/city/state/zip. */
function hasAddressValue(value: unknown): boolean {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const parsed = JSON.parse(value) as Record<string, string | undefined>;
    return Boolean(
      parsed.street?.trim() &&
        parsed.city?.trim() &&
        parsed.state?.trim() &&
        parsed.zip?.trim(),
    );
  } catch {
    return value.trim().length > 0;
  }
}

/** The fields a signer is shown and expected to complete. */
export function signerFields(fieldSchema: FieldSchema): FieldDefinition[] {
  return fieldSchema.sections.flatMap((section) =>
    section.fields.filter(isSignerOwnedField),
  );
}

/**
 * Keep only the submitted keys this template gives the signer.
 *
 * The sign route merged the request body's form data wholesale, so a public
 * token holder could write any key into a document: one the producer filled
 * in, or one the template never declared. Nothing was exploitable, because
 * every seeded field is signer-owned and no route lets a tenant author a
 * template with prefilledByAdmin fields, but that is a fact about today's
 * template set rather than a property of the endpoint.
 *
 * A template that declares no fields gives the signer nothing to fill, so
 * this returns nothing and only the signature is recorded.
 */
export function acceptSignerFields(
  fieldSchema: FieldSchema,
  submitted: Record<string, unknown>,
): Record<string, unknown> {
  const writable = new Set(
    (Array.isArray(fieldSchema.sections) ? signerFields(fieldSchema) : []).map(
      (field) => field.name,
    ),
  );
  return Object.fromEntries(
    Object.entries(submitted).filter(([key]) => writable.has(key)),
  );
}

/** A date range is stored as "start|end"; an untouched picker writes "|". */
function hasDateRangeValue(value: unknown): boolean {
  if (typeof value !== "string") return hasValue(value);
  return value.split("|").some((part) => part.trim() !== "");
}

function requiredFieldErrors(
  fieldSchema: FieldSchema,
  formData: Record<string, unknown>,
  owns: (field: FieldDefinition) => boolean,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const section of fieldSchema.sections) {
    for (const field of section.fields) {
      if (!isDocumentFieldVisible(field, formData)) continue;
      if (!field.required || !owns(field)) continue;
      const value = formData[field.name];
      const filled =
        field.type === "address"
          ? hasAddressValue(value)
          : field.type === "dateRange"
            ? hasDateRangeValue(value)
            : hasValue(value);
      if (!filled) errors[field.name] = `${field.label} is required`;
    }
  }
  return errors;
}

/**
 * Field name -> error message for every required signer field left empty.
 * Empty object means the submission is complete.
 */
export function signerRequiredFieldErrors(
  fieldSchema: FieldSchema,
  formData: Record<string, unknown>,
): Record<string, string> {
  return requiredFieldErrors(fieldSchema, formData, isSignerOwnedField);
}

/**
 * Field name -> error message for every required PRODUCER field left empty.
 *
 * The signer sees these read-only, marked required. POST /api/documents
 * validates a starter-library slug against the library schema, and the crew
 * deal memo's library entry requires only employingEntity, crewLegalName and
 * role, while the template row the signer reads requires rate and work dates
 * from the producer. A memo created with only the first three was shared,
 * signed, and booked the crew line on "Rate: Not provided".
 *
 * Share refuses while any of these are blank, because only the producer can
 * fill them. The sign route refuses too: a document shared before this rule,
 * or edited after sharing, must not be signable with the terms missing.
 */
export function producerRequiredFieldErrors(
  fieldSchema: FieldSchema,
  formData: Record<string, unknown>,
): Record<string, string> {
  if (!Array.isArray(fieldSchema?.sections)) return {};
  return requiredFieldErrors(fieldSchema, formData, (field) => !isSignerOwnedField(field));
}

/** "Rate", "Rate and Work dates", "Rate, Work dates and Terms". */
export function producerMissingFieldList(
  fieldSchema: FieldSchema,
  missing: Record<string, string>,
): string {
  const labels = fieldSchema.sections
    .flatMap((section) => section.fields)
    .filter((field) => field.name in missing)
    .map((field) => field.label);
  if (labels.length <= 1) return labels.join("");
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

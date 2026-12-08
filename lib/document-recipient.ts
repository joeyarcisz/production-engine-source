/**
 * Finding the recipient a document already names.
 *
 * `Document.recipientEmail` is the column the share path reads, and several
 * creation paths never populate it: templates keep the address in their own
 * formData key instead (`crewEmail` on a crew memo, `crewMemberEmail` on a crew
 * invoice, `clientEmail` on client-facing documents). A document made that way
 * cannot be shared. planDocumentShare answers "Add a recipient email before
 * sharing this document", which is the one instruction the producer cannot act
 * on, because the address is right there on the form in front of them.
 *
 * This reads the address out of the body rather than making the producer retype
 * it into a second field. It is a fallback and nothing more: the column still
 * wins wherever it is set, so a deliberately corrected recipient is never
 * overridden by a stale value left in the form.
 */

/**
 * Template keys that hold an address, most specific first.
 *
 * Order decides ties. A document carrying both `crewMemberEmail` and a generic
 * `recipientEmail` in its body is a crew invoice, and the crew member is who it
 * is for.
 */
const FORM_DATA_EMAIL_KEYS = [
  "crewEmail",
  "crewMemberEmail",
  "clientEmail",
  "customerEmail",
  "recipientEmail",
] as const;

/**
 * The first address in `formData`, or null.
 *
 * The `@` check is deliberately shallow. This is not validating an address, it
 * is deciding whether a field holds one at all: a template key carrying "TBD"
 * or an empty string must not be handed to the mailer as a recipient, and
 * anything that does look like an address is left to the send path to reject
 * properly. Non-object input returns null rather than throwing, because
 * `formData` is JSON from the database and legacy rows are not all shaped the
 * same.
 */
export function resolveRecipientEmailFromFormData(
  formData: unknown,
): string | null {
  if (!formData || typeof formData !== "object" || Array.isArray(formData)) {
    return null;
  }
  const record = formData as Record<string, unknown>;
  for (const key of FORM_DATA_EMAIL_KEYS) {
    const value = record[key];
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (trimmed.includes("@")) return trimmed;
  }
  return null;
}

/**
 * The address to share to: the column if it is set, otherwise whatever the
 * body names. One helper so the share path and anything else that needs a
 * recipient cannot disagree about precedence.
 */
export function resolveDocumentRecipientEmail(document: {
  recipientEmail: string | null;
  formData: unknown;
}): string | null {
  const column = document.recipientEmail?.trim();
  if (column) return column;
  return resolveRecipientEmailFromFormData(document.formData);
}

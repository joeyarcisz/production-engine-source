/**
 * The two ways a workspace can pay a crew member through QuickBooks Bill Pay.
 *
 * PaymentMethod in the schema carries nine values, because a producer marking
 * an invoice paid after the fact can record whatever actually happened --
 * Zelle, a wire, cash. These two are the only ones a crew member is offered
 * when they submit an invoice, because they are the only ones the workspace
 * can execute from a bill.
 */
export const QUICKBOOKS_CREW_PAYMENT_METHOD_OPTIONS = [
  { label: "Bank transfer", value: "ACH" },
  { label: "Mailed check", value: "CHECK" },
] as const;

export type QuickBooksCrewPaymentMethod =
  (typeof QUICKBOOKS_CREW_PAYMENT_METHOD_OPTIONS)[number]["value"];

export function isQuickBooksCrewPaymentMethod(
  value: unknown,
): value is QuickBooksCrewPaymentMethod {
  return value === "ACH" || value === "CHECK";
}

/**
 * A crew member's free-text payout answer, in the shape CrewInvoice.paymentDetails
 * stores: an object under a known key, bounded in length.
 *
 * The document's own formData keeps the prose either way. This is the copy the
 * invoice row carries, because the invoice list, the QuickBooks bill and the
 * producer marking a payment all read CrewInvoice, not the document blob.
 * Returns null for anything that is not text a person actually typed, so an
 * empty answer does not overwrite details a producer entered by hand.
 */
export function crewPaymentDetailsFromAnswer(
  value: unknown,
): { notes: string } | null {
  if (typeof value !== "string") return null;
  const notes = value.trim();
  return notes ? { notes: notes.slice(0, 2_000) } : null;
}

/**
 * What a producer reads in the invoice list. Falls back to the raw enum value
 * so a method recorded by hand after payment (WIRE, ZELLE, CARD) still
 * renders as itself rather than disappearing behind a placeholder.
 */
export function quickBooksCrewPaymentMethodLabel(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  return (
    QUICKBOOKS_CREW_PAYMENT_METHOD_OPTIONS.find(
      (option) => option.value === value,
    )?.label ?? value
  );
}

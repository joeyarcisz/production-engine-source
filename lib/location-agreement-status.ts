/**
 * The one vocabulary for a location agreement's status.
 *
 * Readiness counts SIGNED and nothing else
 * (lib/production-intelligence/location-agreement.ts). The status route used
 * to accept any string at all, so a caller could store "Signed for real" and
 * the producer would see it on the card while the shoot gate stayed shut with
 * no explanation. The route validates against this list, and the Locations tab
 * builds its dropdown from the same three values.
 */
export const AGREEMENT_STATUSES = ["DRAFT", "SENT", "SIGNED"] as const;

export type AgreementStatus = (typeof AGREEMENT_STATUSES)[number];

/**
 * Label and chip colour for each status. The Record is exhaustive, so adding a
 * status above is a type error here until it has a label. Lives here, not in
 * the Locations tab, so a server page can read it without importing a client
 * component.
 */
export const AGREEMENT_STATUS_DISPLAY: Record<AgreementStatus, { label: string; color: string }> = {
  DRAFT: { label: "Draft", color: "#4a5560" },
  SENT: { label: "Sent", color: "#2f6b7a" },
  SIGNED: { label: "Signed", color: "#3b654d" },
};

/** What an upload starts as. A dropped file is not a signed release. */
export const DEFAULT_AGREEMENT_STATUS: AgreementStatus = "DRAFT";

/** Case is not the caller's problem. Uppercase it, then ask. */
export function isAgreementStatus(value: string): value is AgreementStatus {
  return (AGREEMENT_STATUSES as readonly string[]).includes(value);
}

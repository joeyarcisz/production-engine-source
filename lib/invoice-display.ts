// Client-safe display helpers for client invoices.
//
// A client invoice IS a Document whose template slug is "client-invoice".
// This module carries the pieces both the cross-project Money Invoices home
// and the per-project Invoices page render, so status, money formatting, and
// pill styling stay identical across both surfaces. No prisma / server-only
// imports here, so it is safe to import from a "use client" component.

export type InvoiceDisplayStatus =
  | "draft"
  | "sent"
  | "viewed"
  | "overdue"
  | "paid"
  | "cancelled"
  | "void";

/** ClientInvoice adds a derived partial state without changing Document status. */
export type ClientInvoiceDisplayStatus =
  | InvoiceDisplayStatus
  | "partially_paid";

/**
 * QuickBooks drift on a mirrored invoice, present only when the nightly
 * reconcile has an OPEN alert for it. GLM never rewrites the stored document to
 * match QB (per Joey 2026-07-07: surface QB, do not adopt it), so the row still
 * shows GLM's authored total as the amount; this carries the QB-side numbers so
 * the UI can show the real billed figure alongside and flag a manual reconcile.
 */
export interface InvoiceQbDrift {
  /**
   * QuickBooks TotalAmt in integer cents, from an open `total_amt` alert.
   * null when only the line count drifted (QB total still agrees with GLM).
   */
  qbTotalCents: number | null;
  /** True when QB's revenue-line count differs from GLM's stored line items. */
  lineCountDrift: boolean;
}

export interface InvoiceListRow {
  /** Document id (the canonical client-invoice entity). */
  id: string;
  /** Public document token, used to open the invoice document. */
  token: string;
  status: InvoiceDisplayStatus;
  /** Invoice number from formData, or null when not yet set. */
  invoiceNumber: string | null;
  /** Client / recipient display name, or null. */
  clientName: string | null;
  projectId: string | null;
  projectTitle: string | null;
  /** Invoice total in integer cents (converted from the dollar formData). */
  totalCents: number;
  /** Open QuickBooks drift for this invoice, or null when GLM and QB agree. */
  qbDrift: InvoiceQbDrift | null;
  /** Due date as a yyyy-mm-dd string, or null. */
  dueDateIso: string | null;
  /** Created-at ISO timestamp. */
  createdAtIso: string;
}

// Pills mirror the contacts role-pill treatment (StageTag): a thin outline,
// mostly monochrome, with the TEXT color carrying the single semantic accent.
// Inside .money-paper / .admin-paper, text-green resolves to the deep forest
// green (#3b654d) and text-red to the muted brick (#7e2f2f) automatically, so
// nothing here ever renders a bright or neon green.
export const INVOICE_STATUS_META: Record<
  ClientInvoiceDisplayStatus,
  { label: string; pillClass: string }
> = {
  draft: { label: "Draft", pillClass: "border-card-border text-muted" },
  sent: { label: "Sent", pillClass: "border-card-border text-steel" },
  viewed: { label: "Viewed", pillClass: "border-card-border text-steel" },
  overdue: { label: "Overdue", pillClass: "border-card-border text-red-400" },
  partially_paid: {
    label: "Partially paid",
    pillClass: "border-card-border text-steel",
  },
  paid: { label: "Paid", pillClass: "border-card-border text-green-400" },
  cancelled: { label: "Cancelled", pillClass: "border-card-border text-muted" },
  void: { label: "Void", pillClass: "border-card-border text-muted" },
};

/**
 * Derive the producer-facing invoice status from the underlying Document
 * state. "Paid" is sourced from a non-voided paid-stage revenue ledger row
 * (the same signal the project money cards collect into receivedRevenue), so
 * the list and the money cards never disagree. "Overdue" is a sent invoice
 * past its due date that is not yet paid.
 */
export function deriveInvoiceDisplayStatus(input: {
  documentStatus: string;
  isPaid: boolean;
  dueDateIso: string | null;
  now?: Date;
}): InvoiceDisplayStatus {
  if (input.isPaid) return "paid";
  if (input.documentStatus === "CANCELLED" || input.documentStatus === "EXPIRED") {
    return "cancelled";
  }
  if (input.documentStatus === "DRAFT") return "draft";

  const isSentLike = ["SENT", "VIEWED", "COMPLETED"].includes(
    input.documentStatus,
  );
  if (isSentLike && input.dueDateIso) {
    const today = todayIso(input.now ?? new Date());
    // yyyy-mm-dd strings compare lexicographically the same as by date.
    if (input.dueDateIso < today) return "overdue";
  }
  if (input.documentStatus === "VIEWED") return "viewed";
  return "sent";
}

/** Today as yyyy-mm-dd in the producer's current wall-clock timezone. */
function todayIso(now: Date): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Format integer cents as a USD string, e.g. 162000 -> "$1,620.00". */
export function formatInvoiceCents(cents: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

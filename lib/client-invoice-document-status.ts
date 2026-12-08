import { prisma } from "@/lib/prisma";
import { deriveInvoiceDisplayStatus, type InvoiceDisplayStatus } from "@/lib/invoice-display";

/**
 * Where each client-invoice document stands, for a whole list at once.
 *
 * The documents list renders an invoice badge and an Overdue tile from
 * `invoiceDisplayStatus`, and the route never sent one, so every invoice wore
 * the generic document status instead: an invoice a client had already paid
 * read "Emailed", and one a month past its due date read "Ready".
 *
 * Paid comes from the revenue ledger, the same non-voided paid-stage row the
 * project money cards collect, so the badge and the money cards cannot
 * disagree. Overdue comes from the invoice's own due date, which is the only
 * date a client invoice carries: these documents do not set `expiresAt`, so an
 * expiry-based check can never see one.
 */

type InvoiceDocument = {
  id: string;
  status: string;
  formData: unknown;
  template: { slug: string };
};

/** The ledger rows a client invoice document writes are keyed by this. */
function ledgerSourceId(documentId: string): string {
  return `document:${documentId}`;
}

/** `formData.dueDate` as yyyy-mm-dd, or null when the producer left it blank. */
export function invoiceDueDateIso(formData: unknown): string | null {
  if (!formData || typeof formData !== "object" || Array.isArray(formData)) return null;
  const value = (formData as Record<string, unknown>).dueDate;
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

export async function loadInvoiceDisplayStatuses(
  documents: InvoiceDocument[],
  now = new Date(),
): Promise<Map<string, InvoiceDisplayStatus>> {
  const invoices = documents.filter((document) => document.template.slug === "client-invoice");
  const byId = new Map<string, InvoiceDisplayStatus>();
  if (invoices.length === 0) return byId;

  const paidRows = await prisma.revenueLedgerEntry.findMany({
    where: {
      sourceType: "manual",
      sourceId: { in: invoices.map((invoice) => ledgerSourceId(invoice.id)) },
      lifecycleStage: "paid",
      voidedAt: null,
    },
    select: { sourceId: true },
  });
  const paid = new Set(paidRows.map((row) => row.sourceId));

  for (const invoice of invoices) {
    byId.set(
      invoice.id,
      deriveInvoiceDisplayStatus({
        documentStatus: invoice.status,
        isPaid: paid.has(ledgerSourceId(invoice.id)),
        dueDateIso: invoiceDueDateIso(invoice.formData),
        now,
      }),
    );
  }
  return byId;
}

import { prisma } from "@/lib/prisma";

/**
 * Where a client invoice document stands, read from the revenue ledger.
 *
 * The ledger is the money source of truth, not the document row, so this is
 * derived every time rather than stored. Both the document read and the
 * mark-sent/paid action answer from here, so the panel a producer opens and
 * the panel they get back after clicking cannot disagree.
 */
export interface ClientInvoiceLedgerStatus {
  issued: boolean;
  issuedAt: Date | null;
  paid: boolean;
  paidAt: Date | null;
  invoicedCents: number;
  paidCents: number;
}

/** The ledger rows a client invoice document writes are keyed by this. */
export function clientInvoiceLedgerSourceId(documentId: string): string {
  return `document:${documentId}`;
}

export async function getClientInvoiceLedgerStatus(
  documentId: string,
): Promise<ClientInvoiceLedgerStatus> {
  const rows = await prisma.revenueLedgerEntry.findMany({
    where: {
      sourceType: "manual",
      sourceId: clientInvoiceLedgerSourceId(documentId),
      voidedAt: null,
    },
    select: { lifecycleStage: true, amountCents: true, occurredAt: true, paidAt: true },
  });
  const invoiced = rows.find((row) => row.lifecycleStage === "invoiced");
  const paid = rows.find((row) => row.lifecycleStage === "paid");
  return {
    issued: Boolean(invoiced),
    issuedAt: invoiced?.occurredAt ?? null,
    paid: Boolean(paid),
    paidAt: paid?.paidAt ?? paid?.occurredAt ?? null,
    invoicedCents: invoiced?.amountCents ?? 0,
    paidCents: paid?.amountCents ?? 0,
  };
}

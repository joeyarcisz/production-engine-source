import type { Prisma } from "@prisma/client";
import type { prisma } from "@/lib/prisma";
import { takeAdvisoryTransactionLock } from "@/lib/sequence-number";

export interface InvoiceLineInput {
  description: string;
  quantity: number;
  unitAmountCents: number;
  taxable?: boolean;
}

export function recomputeInvoiceTotals(
  rawItems: InvoiceLineInput[],
  salesTaxBps = 0,
) {
  if (
    !Number.isSafeInteger(salesTaxBps) ||
    salesTaxBps < 0 ||
    salesTaxBps > 10_000
  ) {
    throw new Error("salesTaxBps must be an integer from 0 through 10000");
  }
  const items = rawItems.map((item, sortOrder) => {
    if (!item.description.trim()) throw new Error("Invoice lines need a description");
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      throw new Error("Invoice line quantity must be positive");
    }
    if (!Number.isSafeInteger(item.unitAmountCents)) {
      throw new Error("Invoice line unitAmountCents must be an integer");
    }
    return {
      description: item.description.trim(),
      quantity: item.quantity,
      unitAmountCents: item.unitAmountCents,
      amountCents: Math.round(item.quantity * item.unitAmountCents),
      taxable: item.taxable ?? false,
      sortOrder,
    };
  });
  const subtotalCents = items.reduce((sum, item) => sum + item.amountCents, 0);
  const taxableSubtotalCents = items
    .filter((item) => item.taxable)
    .reduce((sum, item) => sum + item.amountCents, 0);
  const taxCents = Math.round((taxableSubtotalCents * salesTaxBps) / 10_000);
  return {
    items,
    subtotalCents,
    taxableSubtotalCents,
    salesTaxBps,
    taxCents,
    totalCents: subtotalCents + taxCents,
  };
}

/**
 * Deliberately NOT highestAllocatedSequenceNumber (lib/sequence-number.ts).
 *
 * Not because this reader is broken. It is already anchored (`^prefix-(\d+)$`),
 * already takes a numeric maximum rather than a lexical one, and `\d+` means it
 * has no NaN path: the three drifts the shared reader exists to prevent are
 * all absent here. What differs is cosmetic by comparison: it matches the
 * prefix case-insensitively, and it pads to six itself instead of leaving the
 * padding to the caller.
 *
 * The case-insensitivity is inert in practice, not a hazard the shared reader
 * would fix. generateClientInvoiceNumberInTx below feeds this function rows it
 * already filtered with Prisma `startsWith`, which is case-sensitive on
 * Postgres, so a row whose prefix differs only in case never reaches the regex
 * either way.
 *
 * So no defect drives unifying the two readers, and this change is scoped to
 * the advisory lock. Rewriting how a money document picks its next number is a
 * separate change that should carry its own proof.
 */
export function nextInvoiceNumber(prefix: string, existing: string[]): string {
  const safePrefix = prefix.trim().replace(/[^A-Za-z0-9-]/g, "").replace(/-+$/, "") || "INV";
  const pattern = new RegExp(`^${safePrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d+)$`, "i");
  const maximum = existing.reduce((max, number) => {
    const match = pattern.exec(number);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${safePrefix}-${String(maximum + 1).padStart(6, "0")}`;
}

type InvoiceNumberTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export function normalizeInvoiceNumberPrefix(prefix: string): string {
  const cleaned =
    prefix.trim().replace(/[^A-Za-z0-9-]/g, "").replace(/-+$/, "") || "INV";
  return cleaned.toUpperCase().endsWith("INV") ? cleaned : `${cleaned}-INV`;
}

/** Allocate while the creating transaction still holds a per-tenant lock. */
export async function generateClientInvoiceNumberInTx(
  tx: InvoiceNumberTx,
  tenantId: string,
  prefixInput: string,
): Promise<string> {
  const prefix = normalizeInvoiceNumberPrefix(prefixInput);
  // Serialize every allocator for this tenant+prefix. Held until the
  // surrounding transaction ends; no cleanup path to forget.
  await takeAdvisoryTransactionLock(
    tx,
    `client_invoice_number:${tenantId}:${prefix}`,
  );
  const existing = await tx.clientInvoice.findMany({
    where: { tenantId, number: { startsWith: `${prefix}-` } },
    select: { number: true },
  });
  return nextInvoiceNumber(
    prefix,
    existing.map((row) => row.number),
  );
}

export function invoiceLineCreateData(
  tenantId: string,
  items: ReturnType<typeof recomputeInvoiceTotals>["items"],
): Prisma.ClientInvoiceLineItemCreateWithoutInvoiceInput[] {
  return items.map((item) => ({ tenantId, ...item }));
}

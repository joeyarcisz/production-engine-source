import { createHash } from "node:crypto";
import type {
  ClientInvoicePayment,
  ClientInvoiceStatus,
  PaymentMethod,
} from "@prisma/client";
import type { ClientInvoiceDisplayStatus } from "@/lib/invoice-display";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { syncClientInvoiceReceiptLedger } from "@/lib/revenue-ledger";
import { takeAdvisoryTransactionLock } from "@/lib/sequence-number";
import { enqueueWebhookEvent, formatUsd } from "@/lib/webhooks";

type PaymentTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export class ClientInvoicePaymentError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 409) {
    super(message);
    this.name = "ClientInvoicePaymentError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export type PaymentLedgerRow = Pick<
  ClientInvoicePayment,
  "id" | "kind" | "amountCents" | "receivedAt" | "reversalOfPaymentId"
>;

export type PublicClientInvoicePayment = Pick<
  ClientInvoicePayment,
  | "id"
  | "kind"
  | "amountCents"
  | "receivedAt"
  | "method"
  | "reference"
  | "note"
  | "reversalOfPaymentId"
  | "createdAt"
>;

/** Never serialize replay keys, hashes, tenant ids, or creator ids to clients. */
export function toPublicClientInvoicePayment(
  row: PublicClientInvoicePayment,
): PublicClientInvoicePayment {
  return {
    id: row.id,
    kind: row.kind,
    amountCents: row.amountCents,
    receivedAt: row.receivedAt,
    method: row.method,
    reference: row.reference,
    note: row.note,
    reversalOfPaymentId: row.reversalOfPaymentId,
    createdAt: row.createdAt,
  };
}

export type InvoicePaymentSummary = {
  receivedCents: number;
  balanceCents: number;
  latestActiveReceiptAt: Date | null;
  activeReceiptCount: number;
};

export function summarizeInvoicePayments(
  totalCents: number,
  rows: readonly PaymentLedgerRow[],
): InvoicePaymentSummary {
  const reversed = new Set(
    rows
      .filter((row) => row.kind === "REVERSAL" && row.reversalOfPaymentId)
      .map((row) => row.reversalOfPaymentId as string),
  );
  const active = rows.filter(
    (row) => row.kind === "RECEIPT" && !reversed.has(row.id),
  );
  const receivedCents = active.reduce((sum, row) => sum + row.amountCents, 0);
  const latestActiveReceiptAt = active.reduce<Date | null>(
    (latest, row) => (!latest || row.receivedAt > latest ? row.receivedAt : latest),
    null,
  );
  return {
    receivedCents,
    balanceCents: totalCents - receivedCents,
    latestActiveReceiptAt,
    activeReceiptCount: active.length,
  };
}

export function dateKeyInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function isPastDueInTimeZone(
  dueAt: Date | null,
  now: Date,
  timeZone: string,
): boolean {
  if (!dueAt) return false;
  return dateKeyInTimeZone(dueAt, timeZone) < dateKeyInTimeZone(now, timeZone);
}

export function deriveOpenInvoiceStatus(input: {
  dueAt: Date | null;
  now: Date;
  timeZone: string;
}): Extract<ClientInvoiceStatus, "sent" | "overdue"> {
  return isPastDueInTimeZone(input.dueAt, input.now, input.timeZone)
    ? "overdue"
    : "sent";
}

/**
 * Derive the row/detail status without letting a partial receipt hide a
 * past-due balance. Paid still requires an exact zero balance.
 */
export function deriveClientInvoiceDisplayStatus(input: {
  status: ClientInvoiceStatus;
  receivedCents: number;
  balanceCents: number;
  dueAt: Date | null;
  now: Date;
  timeZone: string;
}): ClientInvoiceDisplayStatus {
  if (input.status === "draft" || input.status === "void") return input.status;
  if (input.balanceCents === 0) return "paid";
  const openStatus = deriveOpenInvoiceStatus(input);
  if (openStatus === "overdue") return "overdue";
  return input.receivedCents > 0 ? "partially_paid" : "sent";
}

type CanonicalPaymentPayload = {
  operation: "receipt" | "reversal";
  invoiceId: string;
  amountCents: number;
  receivedAt: string;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  reversalOfPaymentId: string | null;
};

function cleanOptional(value: string | null | undefined): string | null {
  const cleaned = value?.trim();
  return cleaned ? cleaned : null;
}

function payloadHash(payload: CanonicalPaymentPayload): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function requireIdempotencyKey(value: string): string {
  const key = value.trim();
  if (!key || key.length > 200) {
    throw new ClientInvoicePaymentError(
      "invalid_idempotency_key",
      "Idempotency-Key is required and must be at most 200 characters.",
      400,
    );
  }
  return key;
}

function requirePositiveCents(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new ClientInvoicePaymentError(
      "invalid_amount",
      "Payment amount must be a positive integer number of cents.",
      400,
    );
  }
  return value;
}

async function lockPaymentWrite(
  tx: PaymentTx,
  tenantId: string,
  idempotencyKey: string,
  invoiceId: string,
) {
  // Stable lock order prevents a same-key/different-invoice deadlock.
  await takeAdvisoryTransactionLock(
    tx,
    `client_invoice_payment_key:${tenantId}:${idempotencyKey}`,
  );
  await takeAdvisoryTransactionLock(
    tx,
    `client_invoice_payment_invoice:${tenantId}:${invoiceId}`,
  );
}

async function readTimeZone(tx: PaymentTx): Promise<string> {
  const config = await tx.tenantConfig.findFirst({
    select: { ianaTimezone: true },
  });
  return config?.ianaTimezone || "UTC";
}

function assertIdempotentPayload(
  existing: ClientInvoicePayment,
  expectedHash: string,
) {
  if (existing.payloadHash !== expectedHash) {
    throw new ClientInvoicePaymentError(
      "idempotency_conflict",
      "Idempotency-Key was already used with a different payment payload.",
    );
  }
}

async function updateInvoiceFromPayments(
  tx: PaymentTx,
  invoice: {
    id: string;
    projectId: string;
    number: string;
    currency: string;
    totalCents: number;
    dueAt: Date | null;
  },
  now: Date,
) {
  const payments = await tx.clientInvoicePayment.findMany({
    where: { invoiceId: invoice.id },
    orderBy: [{ receivedAt: "asc" }, { createdAt: "asc" }],
  });
  const summary = summarizeInvoicePayments(invoice.totalCents, payments);
  if (summary.balanceCents < 0) {
    throw new ClientInvoicePaymentError(
      "overpayment",
      "Payment would exceed the invoice balance.",
    );
  }
  const timeZone = await readTimeZone(tx);
  const status: ClientInvoiceStatus =
    summary.balanceCents === 0
      ? "paid"
      : deriveOpenInvoiceStatus({ dueAt: invoice.dueAt, now, timeZone });
  const previous = await tx.clientInvoice.findFirst({
    where: { id: invoice.id },
    select: { status: true, project: { select: { name: true } } },
  });
  await tx.clientInvoice.update({
    where: { id: invoice.id },
    data: {
      status,
      paidAt: status === "paid" ? summary.latestActiveReceiptAt : null,
    },
  });
  // Every route to "paid" runs through here (the lifecycle table forbids a
  // manual patch to paid), so this is the one place the transition is seen.
  if (status === "paid" && previous?.status !== "paid") {
    await enqueueWebhookEvent(
      "client_invoice_paid",
      {
        summary: `Invoice ${invoice.number} paid in full: ${formatUsd(invoice.totalCents, invoice.currency)}${previous?.project.name ? ` (${previous.project.name})` : ""}`,
        data: {
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          projectId: invoice.projectId,
          projectName: previous?.project.name ?? null,
          totalCents: invoice.totalCents,
          currency: invoice.currency,
          paidAt: summary.latestActiveReceiptAt?.toISOString() ?? now.toISOString(),
        },
      },
      tx,
      now,
    );
  }
  await syncClientInvoiceReceiptLedger(
    {
      invoiceId: invoice.id,
      projectId: invoice.projectId,
      invoiceNumber: invoice.number,
      receivedCents: summary.receivedCents,
      currency: invoice.currency,
      latestReceiptAt: summary.latestActiveReceiptAt,
    },
    tx,
  );
  return { ...summary, status, timeZone };
}

export type RecordClientInvoicePaymentInput = {
  invoiceId: string;
  amountCents: number;
  receivedAt: Date;
  method: PaymentMethod;
  reference?: string | null;
  note?: string | null;
  idempotencyKey: string;
  createdByUserId?: string | null;
  now?: Date;
};

export async function recordClientInvoicePayment(
  input: RecordClientInvoicePaymentInput,
) {
  const { tenantId } = requireTenant();
  const idempotencyKey = requireIdempotencyKey(input.idempotencyKey);
  const amountCents = requirePositiveCents(input.amountCents);
  if (!(input.receivedAt instanceof Date) || !Number.isFinite(input.receivedAt.getTime())) {
    throw new ClientInvoicePaymentError("invalid_received_at", "receivedAt must be a valid date.", 400);
  }
  const canonical: CanonicalPaymentPayload = {
    operation: "receipt",
    invoiceId: input.invoiceId,
    amountCents,
    receivedAt: input.receivedAt.toISOString(),
    method: input.method,
    reference: cleanOptional(input.reference),
    note: cleanOptional(input.note),
    reversalOfPaymentId: null,
  };
  const hash = payloadHash(canonical);

  return prisma.$transaction(async (tx) => {
    await lockPaymentWrite(tx, tenantId, idempotencyKey, input.invoiceId);
    const prior = await tx.clientInvoicePayment.findFirst({
      where: { idempotencyKey },
    });
    if (prior) {
      assertIdempotentPayload(prior, hash);
      const invoice = await tx.clientInvoice.findFirst({
        where: { id: input.invoiceId },
        select: { id: true, projectId: true, number: true, currency: true, totalCents: true, dueAt: true },
      });
      if (!invoice) {
        throw new ClientInvoicePaymentError("invoice_not_found", "Invoice not found.", 404);
      }
      const summary = await updateInvoiceFromPayments(tx, invoice, input.now ?? new Date());
      return { payment: prior, summary, replayed: true };
    }

    const invoice = await tx.clientInvoice.findFirst({
      where: { id: input.invoiceId },
      select: { id: true, projectId: true, number: true, currency: true, status: true, totalCents: true, dueAt: true },
    });
    if (!invoice) {
      throw new ClientInvoicePaymentError("invoice_not_found", "Invoice not found.", 404);
    }
    if (invoice.status === "void" || invoice.status === "draft") {
      throw new ClientInvoicePaymentError(
        "invoice_not_receivable",
        "Only issued, non-void invoices can receive payments.",
      );
    }
    const existing = await tx.clientInvoicePayment.findMany({
      where: { invoiceId: invoice.id },
    });
    const before = summarizeInvoicePayments(invoice.totalCents, existing);
    if (amountCents > before.balanceCents) {
      throw new ClientInvoicePaymentError(
        "overpayment",
        `Payment exceeds the remaining invoice balance of ${before.balanceCents} cents.`,
      );
    }
    const payment = await tx.clientInvoicePayment.create({
      data: {
        tenantId,
        invoiceId: invoice.id,
        kind: "RECEIPT",
        amountCents,
        receivedAt: input.receivedAt,
        method: input.method,
        reference: canonical.reference,
        note: canonical.note,
        idempotencyKey,
        payloadHash: hash,
        createdByUserId: cleanOptional(input.createdByUserId),
      },
    });
    const summary = await updateInvoiceFromPayments(tx, invoice, input.now ?? new Date());
    return { payment, summary, replayed: false };
  });
}

export type ReverseClientInvoicePaymentInput = {
  invoiceId: string;
  paymentId: string;
  idempotencyKey: string;
  reversedAt: Date;
  reason: string;
  createdByUserId?: string | null;
  now?: Date;
};

export async function reverseClientInvoicePayment(
  input: ReverseClientInvoicePaymentInput,
) {
  const { tenantId } = requireTenant();
  const idempotencyKey = requireIdempotencyKey(input.idempotencyKey);
  const reason = cleanOptional(input.reason);
  if (!reason) {
    throw new ClientInvoicePaymentError("missing_reason", "A reversal reason is required.", 400);
  }
  if (!(input.reversedAt instanceof Date) || !Number.isFinite(input.reversedAt.getTime())) {
    throw new ClientInvoicePaymentError("invalid_reversed_at", "reversedAt must be a valid date.", 400);
  }

  return prisma.$transaction(async (tx) => {
    await lockPaymentWrite(tx, tenantId, idempotencyKey, input.invoiceId);
    const original = await tx.clientInvoicePayment.findFirst({
      where: { id: input.paymentId, invoiceId: input.invoiceId },
    });
    if (!original || original.kind !== "RECEIPT") {
      throw new ClientInvoicePaymentError("payment_not_found", "Original payment not found.", 404);
    }
    const canonical: CanonicalPaymentPayload = {
      operation: "reversal",
      invoiceId: input.invoiceId,
      amountCents: original.amountCents,
      receivedAt: input.reversedAt.toISOString(),
      method: original.method,
      reference: `reversal-of:${original.id}`,
      note: reason,
      reversalOfPaymentId: original.id,
    };
    const hash = payloadHash(canonical);
    const prior = await tx.clientInvoicePayment.findFirst({ where: { idempotencyKey } });
    if (prior) {
      assertIdempotentPayload(prior, hash);
      const invoice = await tx.clientInvoice.findFirst({
        where: { id: input.invoiceId },
        select: { id: true, projectId: true, number: true, currency: true, totalCents: true, dueAt: true },
      });
      if (!invoice) {
        throw new ClientInvoicePaymentError("invoice_not_found", "Invoice not found.", 404);
      }
      const summary = await updateInvoiceFromPayments(tx, invoice, input.now ?? new Date());
      return { payment: prior, summary, replayed: true };
    }
    const priorReversal = await tx.clientInvoicePayment.findFirst({
      where: { reversalOfPaymentId: original.id },
    });
    if (priorReversal) {
      throw new ClientInvoicePaymentError(
        "already_reversed",
        "This payment has already been fully reversed.",
      );
    }
    const invoice = await tx.clientInvoice.findFirst({
      where: { id: input.invoiceId },
      select: { id: true, projectId: true, number: true, currency: true, status: true, totalCents: true, dueAt: true },
    });
    if (!invoice || invoice.status === "void") {
      throw new ClientInvoicePaymentError("invoice_not_found", "Invoice not found.", 404);
    }
    const payment = await tx.clientInvoicePayment.create({
      data: {
        tenantId,
        invoiceId: input.invoiceId,
        kind: "REVERSAL",
        amountCents: original.amountCents,
        receivedAt: input.reversedAt,
        method: original.method,
        reference: canonical.reference,
        note: reason,
        idempotencyKey,
        payloadHash: hash,
        reversalOfPaymentId: original.id,
        createdByUserId: cleanOptional(input.createdByUserId),
      },
    });
    const summary = await updateInvoiceFromPayments(tx, invoice, input.now ?? new Date());
    return { payment, summary, replayed: false };
  });
}

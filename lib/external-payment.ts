import { randomUUID } from "node:crypto";
import { assertRelationTenantOrThrow } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import {
  writeRevenueLedgerEntry,
  type RevenueLedgerInput,
} from "@/lib/revenue-ledger";

/**
 * Recording cash a workspace collected outside Production Engine's invoicing.
 *
 * The revenue side of a project is fed by ClientInvoice rows and by ledger
 * rows for funding milestones, deposits and document invoices. That covers
 * every job billed from inside the product. It does not cover a job billed
 * straight out of the workspace's accounting package, or paid by a check that
 * never touched an invoice here, because there is no row for those anywhere.
 * Those projects read "$0 collected, full contract still needs billing"
 * forever, which is how a fully paid job ends up looking like no money ever
 * changed hands.
 *
 * This writes the missing rows directly. Two of them, always, sharing one
 * sourceId: `invoiced` and `paid`. Writing only `paid` would leave the
 * "remaining to bill" figure at the full contract value and drive
 * remainingToCollect negative, because lib/project-financials.ts computes that
 * as non-invoice invoiced minus non-invoice received. The money was billed,
 * just not from here.
 */

export const EXTERNAL_PAYMENT_METHODS = [
  "quickbooks",
  "check",
  "ach",
  "card",
  "cash",
  "other",
] as const;

export type ExternalPaymentMethod = (typeof EXTERNAL_PAYMENT_METHODS)[number];

const METHOD_LABELS: Record<ExternalPaymentMethod, string> = {
  quickbooks: "QuickBooks",
  check: "Check",
  ach: "ACH",
  card: "Card",
  cash: "Cash",
  other: "Other",
};

export function externalPaymentMethodLabel(
  method: ExternalPaymentMethod,
): string {
  return METHOD_LABELS[method];
}

/** Narrow an unknown stored method to a known one. Anything else is "other". */
export function toExternalPaymentMethod(
  value: unknown,
): ExternalPaymentMethod {
  return (EXTERNAL_PAYMENT_METHODS as readonly unknown[]).includes(value)
    ? (value as ExternalPaymentMethod)
    : "other";
}

export interface RecordExternalPaymentInput {
  projectId: string;
  /** Cents. The revenue ledger is cents throughout (`amountCents`). */
  amountCents: number;
  method: ExternalPaymentMethod;
  /** Free text: an invoice number, a check number, whatever anchors it. */
  reference?: string | null;
  paidAt?: Date;
}

export interface ExternalPaymentRecord {
  /** Shared sourceId of the invoiced/paid pair. Used to void the pair. */
  id: string;
  projectId: string;
  amountCents: number;
  method: ExternalPaymentMethod;
  reference: string | null;
  paidAt: Date | null;
  recordedAt: Date;
}

/** The ledger `label` a producer reads back in an audit. */
export function externalPaymentLabel(
  method: ExternalPaymentMethod,
  reference?: string | null,
): string {
  const base = `Collected outside Production Engine via ${externalPaymentMethodLabel(method)}`;
  return reference?.trim() ? `${base}: ${reference.trim()}` : base;
}

/** The metadata blob both rows of a pair carry. */
export function externalPaymentMetadata(
  method: ExternalPaymentMethod,
  reference?: string | null,
) {
  return {
    kind: "external_payment",
    method,
    reference: reference?.trim() || null,
  };
}

/**
 * The two ledger rows one external collection becomes, in write order.
 *
 * Pure, so the pair invariant is checkable without a database: same sourceId,
 * same amount, one `invoiced` and one `paid`. Writing only the paid row would
 * leave "remaining to bill" at the full contract value and drive
 * remainingToCollect negative.
 */
export function externalPaymentLedgerRows(
  input: RecordExternalPaymentInput,
  sourceId: string,
  paidAt: Date,
): [RevenueLedgerInput, RevenueLedgerInput] {
  const shared = {
    projectId: input.projectId,
    sourceType: "external_payment" as const,
    sourceId,
    category: "client_billing",
    label: externalPaymentLabel(input.method, input.reference),
    amountCents: input.amountCents,
    occurredAt: paidAt,
    metadata: externalPaymentMetadata(input.method, input.reference),
  };
  return [
    { ...shared, lifecycleStage: "invoiced" },
    { ...shared, lifecycleStage: "paid", paidAt },
  ];
}

/**
 * Write the invoiced + paid pair for one external collection. Returns the
 * shared id so the caller can void it later.
 */
export async function recordExternalPayment(
  input: RecordExternalPaymentInput,
): Promise<{ id: string }> {
  // The projectId arrives from a request body's route param. The scoping
  // extension stamps tenantId on the rows it writes but never checks that an
  // FK inside the payload belongs to this tenant, so a foreign project id
  // would otherwise attach real money to another workspace's job.
  await assertRelationTenantOrThrow(prisma.project, input.projectId, "Project");

  const paidAt = input.paidAt ?? new Date();
  const sourceId = `ext_${randomUUID()}`;
  const rows = externalPaymentLedgerRows(input, sourceId, paidAt);

  // Both rows or neither. A lone `invoiced` row would inflate what this
  // project still has to collect by an amount that is already in the bank.
  await prisma.$transaction(async (tx) => {
    for (const row of rows) await writeRevenueLedgerEntry(row, tx);
  });

  return { id: sourceId };
}

/** Non-voided external payments on a project, newest first. */
export async function listExternalPayments(
  projectId: string,
): Promise<ExternalPaymentRecord[]> {
  const rows = await prisma.revenueLedgerEntry.findMany({
    where: {
      projectId,
      sourceType: "external_payment",
      lifecycleStage: "paid",
      voidedAt: null,
    },
    orderBy: { occurredAt: "desc" },
    select: {
      sourceId: true,
      projectId: true,
      amountCents: true,
      paidAt: true,
      createdAt: true,
      metadata: true,
    },
  });

  return rows.map((row) => {
    const meta = (row.metadata ?? {}) as {
      method?: unknown;
      reference?: string | null;
    };
    return {
      id: row.sourceId,
      projectId: row.projectId,
      amountCents: row.amountCents,
      method: toExternalPaymentMethod(meta.method),
      reference: meta.reference ?? null,
      paidAt: row.paidAt,
      recordedAt: row.createdAt,
    };
  });
}

/**
 * Void both rows of an external payment. Soft-void, matching the rest of the
 * ledger: a mistyped amount should leave a trail, not vanish.
 */
export async function voidExternalPayment(
  projectId: string,
  sourceId: string,
  reason = "External payment removed",
): Promise<{ count: number }> {
  const result = await prisma.revenueLedgerEntry.updateMany({
    where: {
      projectId,
      sourceType: "external_payment",
      sourceId,
      voidedAt: null,
    },
    data: { voidedAt: new Date(), voidReason: reason },
  });
  return { count: result.count };
}

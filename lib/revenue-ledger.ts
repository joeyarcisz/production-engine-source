import type {
  LedgerLifecycleStage,
  Prisma,
  RevenueSourceType,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";

type LedgerClient = Pick<typeof prisma, "revenueLedgerEntry">;

export type RevenueLedgerInput = {
  projectId: string;
  sourceType: RevenueSourceType;
  sourceId: string;
  lifecycleStage?: LedgerLifecycleStage;
  category?: string | null;
  label: string;
  amountCents: number;
  currency?: string;
  occurredAt?: Date;
  expectedAt?: Date | null;
  paidAt?: Date | null;
  metadata?: Prisma.InputJsonValue;
};

function sourceRelation(sourceType: RevenueSourceType, sourceId: string) {
  switch (sourceType) {
    case "client_invoice":
      return { clientInvoiceId: sourceId };
    case "funding_milestone":
      return { fundingMilestoneId: sourceId };
    case "deposit":
      return { depositId: sourceId };
    case "retention_release":
      return { retentionReleaseId: sourceId };
    case "manual":
    // An external payment's sourceId is a generated `ext_` string, not a row
    // id, because there is no record of the payment anywhere but these ledger
    // rows. Nothing to relate to.
    case "external_payment":
      return {};
  }
}

/** Idempotent cash-in ledger writer. Amounts are always integer cents. */
export async function writeRevenueLedgerEntry(
  input: RevenueLedgerInput,
  client: LedgerClient = prisma,
) {
  const { tenantId } = requireTenant();
  const lifecycleStage = input.lifecycleStage ?? "expected";
  const data = {
    tenantId,
    projectId: input.projectId,
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    lifecycleStage,
    category: input.category ?? null,
    label: input.label,
    amountCents: input.amountCents,
    currency: input.currency ?? "USD",
    occurredAt: input.occurredAt ?? new Date(),
    expectedAt: input.expectedAt ?? null,
    paidAt: input.paidAt ?? null,
    metadata: input.metadata,
    voidedAt: null,
    voidReason: null,
    ...sourceRelation(input.sourceType, input.sourceId),
  };
  return client.revenueLedgerEntry.upsert({
    where: {
      tenantId_sourceType_sourceId_lifecycleStage: {
        tenantId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        lifecycleStage,
      },
    },
    create: data,
    update: data,
  });
}

export async function voidRevenueLedgerEntry(
  sourceType: RevenueSourceType,
  sourceId: string,
  reason: string,
  client: LedgerClient = prisma,
) {
  const { tenantId } = requireTenant();
  return client.revenueLedgerEntry.updateMany({
    where: { tenantId, sourceType, sourceId, voidedAt: null },
    data: { voidedAt: new Date(), voidReason: reason },
  });
}

/**
 * Keep one active stage snapshot while retaining superseded rows as audit.
 * Client invoices keep billing (expected/invoiced) and receipt (paid) as
 * separate active projections; moving a partially paid invoice between sent
 * and overdue must not erase its active receipt projection.
 */
export async function reconcileRevenueLedgerEntry(
  input: RevenueLedgerInput,
  reason: string,
  client: LedgerClient = prisma,
) {
  const { tenantId } = requireTenant();
  const lifecycleStage = input.lifecycleStage ?? "expected";
  const supersededStages =
    input.sourceType === "client_invoice" && lifecycleStage !== "paid"
      ? lifecycleStage === "expected"
        ? ["invoiced" as const]
        : ["expected" as const]
      : undefined;
  await client.revenueLedgerEntry.updateMany({
    where: {
      tenantId,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      lifecycleStage: supersededStages
        ? { in: supersededStages }
        : { not: lifecycleStage },
      voidedAt: null,
    },
    data: { voidedAt: new Date(), voidReason: reason },
  });
  return writeRevenueLedgerEntry({ ...input, lifecycleStage }, client);
}

/**
 * Keep the client-invoice cash projection aligned with active receipt rows.
 * The invoiced-stage row remains active because billing and collection are
 * separate events; this helper owns only the paid-stage projection.
 */
export async function syncClientInvoiceReceiptLedger(
  input: {
    invoiceId: string;
    projectId: string;
    invoiceNumber: string;
    receivedCents: number;
    currency: string;
    latestReceiptAt: Date | null;
  },
  client: LedgerClient = prisma,
) {
  const { tenantId } = requireTenant();
  if (input.receivedCents <= 0) {
    return client.revenueLedgerEntry.updateMany({
      where: {
        tenantId,
        sourceType: "client_invoice",
        sourceId: input.invoiceId,
        lifecycleStage: "paid",
        voidedAt: null,
      },
      data: {
        voidedAt: new Date(),
        voidReason: "All active client-invoice receipts were reversed",
      },
    });
  }
  return writeRevenueLedgerEntry(
    {
      projectId: input.projectId,
      sourceType: "client_invoice",
      sourceId: input.invoiceId,
      lifecycleStage: "paid",
      label: `Payments received for client invoice ${input.invoiceNumber}`,
      amountCents: input.receivedCents,
      currency: input.currency,
      occurredAt: input.latestReceiptAt ?? new Date(),
      paidAt: input.latestReceiptAt,
      metadata: { derivedFrom: "client_invoice_payments" },
    },
    client,
  );
}

export async function readRevenueLedger(
  projectId: string,
  filters: { since?: Date; category?: string; includeVoided?: boolean } = {},
) {
  return prisma.revenueLedgerEntry.findMany({
    where: {
      projectId,
      ...(filters.since ? { occurredAt: { gte: filters.since } } : {}),
      ...(filters.category ? { category: filters.category } : {}),
      ...(!filters.includeVoided ? { voidedAt: null } : {}),
    },
    orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
  });
}

import type {
  LedgerLifecycleStage,
  LedgerSourceType,
  Prisma,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";

type LedgerClient = Pick<typeof prisma, "commitmentLedgerEntry">;

export type CommitmentLedgerInput = {
  projectId: string;
  sourceType: LedgerSourceType;
  sourceId: string;
  lifecycleStage?: LedgerLifecycleStage;
  department?: string | null;
  label: string;
  amountCents: number;
  currency?: string;
  occurredAt?: Date;
  dueDate?: Date | null;
  paidAt?: Date | null;
  metadata?: Prisma.InputJsonValue;
};

function sourceRelation(sourceType: LedgerSourceType, sourceId: string) {
  switch (sourceType) {
    case "vendor_commitment":
      return { vendorCommitmentId: sourceId };
    case "purchase_order":
      return { purchaseOrderId: sourceId };
    case "vendor_invoice":
      return { vendorInvoiceId: sourceId };
    case "booking":
      return { bookingId: sourceId };
    case "crew_call":
      return { crewCallId: sourceId };
    case "change_order":
      return { changeOrderId: sourceId };
    case "hot_cost":
      return { hotCostEntryId: sourceId };
    case "crew_invoice":
      return { crewInvoiceId: sourceId };
    case "project_crew":
      return { projectCrewId: sourceId };
    case "manual":
      return {};
  }
}

/** Idempotently records a cost lifecycle event in integer cents. */
export async function writeCommitmentLedgerEntry(
  input: CommitmentLedgerInput,
  client: LedgerClient = prisma,
) {
  const { tenantId } = requireTenant();
  const lifecycleStage = input.lifecycleStage ?? "committed";
  const data = {
    tenantId,
    projectId: input.projectId,
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    lifecycleStage,
    department: input.department ?? null,
    label: input.label,
    amountCents: input.amountCents,
    currency: input.currency ?? "USD",
    occurredAt: input.occurredAt ?? new Date(),
    dueDate: input.dueDate ?? null,
    paidAt: input.paidAt ?? null,
    metadata: input.metadata,
    voidedAt: null,
    voidReason: null,
    ...sourceRelation(input.sourceType, input.sourceId),
  };
  return client.commitmentLedgerEntry.upsert({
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

export async function voidCommitmentLedgerEntry(
  sourceType: LedgerSourceType,
  sourceId: string,
  reason: string,
  client: LedgerClient = prisma,
) {
  const { tenantId } = requireTenant();
  return client.commitmentLedgerEntry.updateMany({
    where: { tenantId, sourceType, sourceId, voidedAt: null },
    data: { voidedAt: new Date(), voidReason: reason },
  });
}

/** Keep one active lifecycle snapshot and retain superseded stages for audit. */
export async function reconcileCommitmentLedgerEntry(
  input: CommitmentLedgerInput,
  reason: string,
  client: LedgerClient = prisma,
) {
  const { tenantId } = requireTenant();
  const lifecycleStage = input.lifecycleStage ?? "committed";
  await client.commitmentLedgerEntry.updateMany({
    where: {
      tenantId,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      lifecycleStage: { not: lifecycleStage },
      voidedAt: null,
    },
    data: { voidedAt: new Date(), voidReason: reason },
  });
  return writeCommitmentLedgerEntry({ ...input, lifecycleStage }, client);
}

export async function readLedger(
  projectId: string,
  filters: { since?: Date; department?: string; includeVoided?: boolean } = {},
) {
  return prisma.commitmentLedgerEntry.findMany({
    where: {
      projectId,
      ...(filters.since ? { occurredAt: { gte: filters.since } } : {}),
      ...(filters.department ? { department: filters.department } : {}),
      ...(!filters.includeVoided ? { voidedAt: null } : {}),
    },
    orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
  });
}

export async function commitmentTotals(projectId: string) {
  const rows = await prisma.commitmentLedgerEntry.groupBy({
    by: ["lifecycleStage"],
    where: { projectId, voidedAt: null },
    _sum: { amountCents: true },
  });
  return Object.fromEntries(
    rows.map((row) => [row.lifecycleStage, row._sum.amountCents ?? 0]),
  );
}

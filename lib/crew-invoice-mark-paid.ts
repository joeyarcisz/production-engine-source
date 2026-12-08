/**
 * The one guarded SENT/RETURNED -> PAID transition for a crew invoice. The
 * PATCH route (app/api/crew-invoices/[id]) and the bank-payment suggestion
 * (lib/plaid-finance-db.ts) both call it, so a crew bill is marked paid the
 * same way whichever door the producer used: a compare-and-set on status, the
 * commitment ledger's paid row (which then counts this person's pay on the
 * project once, lib/crew-pay-supersession.ts), and crew_bill_paid, all in the
 * caller's transaction.
 */
import type { Prisma } from "@prisma/client";
import type { prisma } from "@/lib/prisma";
import { reconcileCommitmentLedgerEntry } from "@/lib/commitment-ledger";
import { syncCrewPaySupersession } from "@/lib/crew-pay-supersession";
import { crewBillPaidEvent, enqueueWebhookEvent } from "@/lib/webhooks";

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export type CrewInvoiceForPaid = {
  id: string;
  crewMemberId: string;
  documentId: string;
  document: { projectId: string | null };
  crewMember: { name: string };
};

/**
 * Returns true when this call made the transition. False means someone else
 * already marked it paid, so nothing else was written.
 */
export async function transitionCrewInvoiceToPaid(
  tx: Tx,
  existing: CrewInvoiceForPaid,
  input: { amountCents: number; paidAt: Date; data: Prisma.CrewInvoiceUpdateManyMutationInput },
): Promise<boolean> {
  const transition = await tx.crewInvoice.updateMany({
    where: { id: existing.id, status: { not: "PAID" } },
    data: { ...input.data, status: "PAID", paidAt: input.paidAt },
  });
  if (transition.count !== 1) return false;
  await reconcileCommitmentLedgerEntry(
    {
      projectId: existing.document.projectId!,
      sourceType: "crew_invoice",
      sourceId: existing.id,
      lifecycleStage: "paid",
      department: "crew",
      label: `Paid crew invoice: ${existing.crewMember.name}`,
      amountCents: input.amountCents,
      paidAt: input.paidAt,
      metadata: { crewMemberId: existing.crewMemberId, documentId: existing.documentId },
    },
    "Crew invoice marked paid",
    tx,
  );
  await syncCrewPaySupersession(existing.document.projectId!, existing.crewMemberId, tx);
  await enqueueWebhookEvent(
    "crew_bill_paid",
    crewBillPaidEvent({
      crewInvoiceId: existing.id,
      crewMemberName: existing.crewMember.name,
      amountCents: input.amountCents,
      projectId: existing.document.projectId,
      paidAt: input.paidAt,
      source: "manual",
    }),
    tx,
  );
  return true;
}

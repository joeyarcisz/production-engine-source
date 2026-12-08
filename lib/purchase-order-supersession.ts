/**
 * The inverse edges of the purchase-order supersession model.
 *
 * lib/commitment-ledger.ts keeps one row per
 * (tenantId, sourceType, sourceId, lifecycleStage), and commitmentTotals()
 * sums every row with voidedAt: null grouped by stage, ACROSS ALL source
 * types. Two live rows describing the same real-world money are therefore a
 * double count. Issuing a purchase order handles that going forwards: it
 * voids the commitment's own committed row and writes the PO's
 * (app/api/purchase-orders/route.ts).
 *
 * Nothing ran that edge backwards, so three ordinary sequences produced wrong
 * committed totals: cancelling the PO left the vendor booked but the project's
 * committed cost at zero; editing the commitment re-ran
 * writeCommitmentLedgerEntry, whose upsert sets voidedAt: null, resurrecting
 * the superseded row alongside the PO's; and cancelling the commitment voided
 * only its own row while the PO's stayed live.
 *
 * This module holds the one invariant all three need:
 *
 *   A vendor commitment with at least one LIVE (non-cancelled) purchase order
 *   has its own ledger row VOIDED: the PO rows carry the committed figure.
 *   A commitment with no live purchase order carries the figure itself, at
 *   the lifecycle stage its status implies.
 *
 * syncCommitmentSupersession() re-asserts that invariant and is safe to call
 * after any of those mutations, inside their transaction. It is idempotent.
 *
 * Cancelling a commitment that still has a live PO is REFUSED rather than
 * cascaded (see livePurchaseOrderForCommitment's callers). Releasing a
 * vendor's purchase order is a producer decision with a paper trail; voiding
 * the PO's money as a side effect of a commitment edit would hide it. The
 * donor takes the same posture on the adjacent path: its
 * DELETE /api/vendor-commitments/[id] refuses with "Cancel associated POs
 * before deleting this commitment" rather than cascading. The donor's own
 * cancel route has no opinion here: it carries the same gap this module
 * closes.
 *
 * All amounts stay integer cents; nothing in this file divides or parses money.
 */
import type { LedgerLifecycleStage } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  reconcileCommitmentLedgerEntry,
  voidCommitmentLedgerEntry,
} from "@/lib/commitment-ledger";

/** Satisfied by both the scoped client and a $transaction client. */
type SupersessionClient = Pick<
  typeof prisma,
  "vendorCommitment" | "purchaseOrder" | "commitmentLedgerEntry"
>;

/**
 * The lifecycle stage a vendor commitment's OWN ledger row belongs in.
 *
 * A `proposed` commitment is an offer the vendor has not confirmed, so its
 * money is `expected`, not `committed`. commitmentTotals() sums only
 * committed/invoiced/paid, so a proposal stays out of the project's committed
 * figure until it is booked, and booking reconciles the row up to `committed`.
 *
 * Single definition on purpose. The create route, the edit route and the
 * restore path all have to agree.
 */
export function commitmentLedgerStage(status: string): LedgerLifecycleStage {
  return status === "proposed" ? "expected" : "committed";
}

/**
 * The purchase order that currently owns this commitment's committed figure,
 * or null when none does. Cancelled POs do not count: their ledger rows are
 * already voided, so they carry no money.
 *
 * Oldest first, so a refusal message names the same PO on every retry.
 */
export async function livePurchaseOrderForCommitment(
  commitmentId: string,
  client: SupersessionClient = prisma,
) {
  return client.purchaseOrder.findFirst({
    where: { commitmentId, status: { not: "cancelled" } },
    orderBy: { issuedAt: "asc" },
    select: { id: true, number: true },
  });
}

/**
 * Re-assert the single-live-row invariant for one commitment. Call inside the
 * transaction that changed which instrument is authoritative.
 *
 * Returns the live purchase order when one owns the figure, otherwise null.
 * Does nothing for a cancelled or missing commitment: cancelled money must
 * not come back on its own.
 */
export async function syncCommitmentSupersession(
  commitmentId: string,
  reason: string,
  client: SupersessionClient = prisma,
) {
  // findFirst, not findUnique: bare-id lookups on a scoped model must go
  // through the tenant-filtered path (scripts/check-tenancy.mjs rule 1).
  const commitment = await client.vendorCommitment.findFirst({
    where: { id: commitmentId },
    select: {
      id: true,
      projectId: true,
      status: true,
      description: true,
      rateCents: true,
      currency: true,
    },
  });
  if (!commitment || commitment.status === "cancelled") return null;

  const livePurchaseOrder = await livePurchaseOrderForCommitment(
    commitmentId,
    client,
  );
  if (livePurchaseOrder) {
    // A PO owns the figure. Whatever a reconcile just did to the commitment's
    // own row, it goes back to voided. Otherwise both rows are live and
    // commitmentTotals() counts the vendor twice.
    await voidCommitmentLedgerEntry(
      "vendor_commitment",
      commitmentId,
      `Superseded by PO ${livePurchaseOrder.number}`,
      client,
    );
    return livePurchaseOrder;
  }

  // No live PO: the commitment carries its own figure again. reconcile (not a
  // bare write) so a stage change also voids the row it left behind.
  await reconcileCommitmentLedgerEntry(
    {
      projectId: commitment.projectId,
      sourceType: "vendor_commitment",
      sourceId: commitment.id,
      lifecycleStage: commitmentLedgerStage(commitment.status),
      label: commitment.description,
      amountCents: commitment.rateCents ?? 0,
      currency: commitment.currency,
    },
    reason,
    client,
  );
  return null;
}

/**
 * Move a vendor invoice through its payment states.
 *
 * The handler is exported as POST because that is the verb the only caller
 * sends (components/vendors/PaymentAdvance.tsx) and the verb the donor route
 * uses. It was exported as PATCH, so every click of Schedule, Mark paid,
 * Dispute, and Void on the purchase-order page answered 405 and the producer
 * saw "Could not move the payment". None of the work below, the concurrency
 * guard, the commitment ledger, the paid-rate history, had ever run from the
 * product. scripts/check-fetch-methods.mjs now fails the build on this shape.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { canTransitionVendorPayment } from "@/lib/vendor-commitment-status";
import {
  reconcileCommitmentLedgerEntry,
  voidCommitmentLedgerEntry,
} from "@/lib/commitment-ledger";
import { recordPaidRate, vendorRateCategory } from "@/lib/preferred-rate";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { zodMessage } from "@/lib/zod-message";
import { requireTenant } from "@/lib/tenant-context";
import {
  syncVendorInvoiceActualization,
  refreshVendorInvoiceActualizationSummary,
  type VendorInvoiceActualizationResult,
} from "@/lib/vendor-invoice-actualization";
const schema = z.object({
  state: z.enum(["pending", "scheduled", "paid", "disputed", "voided"]),
  method: z.string().nullable().optional(),
  reference: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});
async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const body = schema.safeParse(await request.json());
  if (!body.success)
    return NextResponse.json(
      { error: zodMessage(body.error) },
      { status: 400 },
    );
  const current = await prisma.vendorPaymentStatus.findFirst({
    where: { vendorInvoiceId: id },
    include: {
      vendorInvoice: {
        include: {
          purchaseOrder: { select: { projectId: true } },
          vendor: {
            select: { id: true, category: true, vendorCategory: { select: { name: true } } },
          },
        },
      },
    },
  });
  if (!current)
    return NextResponse.json(
      { error: "Payment status not found" },
      { status: 404 },
    );
  if (!canTransitionVendorPayment(current.state, body.data.state))
    return NextResponse.json(
      { error: "Invalid payment transition" },
      { status: 409 },
    );
  const now = new Date();
  // The date the money moved. An already-paid row keeps the date it was paid:
  // `paid` is terminal but the guard below deliberately admits from === to, so
  // a re-submitted "mark paid" used to overwrite a real payment date with the
  // moment somebody clicked twice.
  const paidAt = current.paidAt ?? now;
  const { tenantId } = requireTenant();
  let actualization: VendorInvoiceActualizationResult | null = null;
  // recordPaidRate validates the vendor FK through the ambient scoped `prisma`
  // client, not `tx`, so calling it from inside this transaction opens a
  // second connection while the transaction holds one; on a single-connection
  // database that hangs until the transaction timeout. Capture the inputs
  // inside the transaction and call recordPaidRate after it commits, the same
  // separation lib/quickbooks-sync.ts keeps.
  let paidRateInput: Parameters<typeof recordPaidRate>[0] | null = null;
  const updated = await prisma.$transaction(async (tx) => {
    // Guarded on the state this request actually read. `canTransitionVendorPayment`
    // above is a pre-check, and two concurrent requests both pass it: one marks
    // the invoice paid, the other voids it, and both proceed on a row that was
    // `pending` when each looked. The ledger upsert would then hold a paid
    // entry and a void for the same invoice, and the rate history would record
    // a payment for an invoice that ended up voided. Scoping the write to the
    // observed state lets exactly one of them land; the loser sees count === 0.
    const transitioned = await tx.vendorPaymentStatus.updateMany({
      where: { vendorInvoiceId: id, state: current.state },
      data: {
        ...body.data,
        scheduledAt: body.data.state === "scheduled" ? now : undefined,
        paidAt: body.data.state === "paid" ? paidAt : undefined,
      },
    });
    if (transitioned.count === 0) return null;
    const invoice = current.vendorInvoice;
    if (body.data.state === "paid") {
      // The one moment PE knows what this vendor was actually paid. Upserted on
      // the invoice, so the replay that from === to permits writes nothing.
      // The write itself happens after commit, see paidRateInput below.
      paidRateInput = {
        vendorId: invoice.vendorId,
        category: vendorRateCategory(invoice.vendor),
        rateCents: invoice.amountCents,
        currency: invoice.currency,
        paidAt,
        sourceInvoiceId: invoice.id,
      };
    }
    if (body.data.state === "voided") {
      await voidCommitmentLedgerEntry(
        "vendor_invoice",
        id,
        "Vendor invoice payment voided",
        tx,
      );
    } else {
      await reconcileCommitmentLedgerEntry(
        {
          projectId: invoice.purchaseOrder.projectId,
          sourceType: "vendor_invoice",
          sourceId: id,
          lifecycleStage: body.data.state === "paid" ? "paid" : "invoiced",
          label: `Vendor invoice ${invoice.invoiceNumber}`,
          amountCents: invoice.amountCents,
          currency: invoice.currency,
          dueDate: invoice.dueDate,
          paidAt: body.data.state === "paid" ? paidAt : null,
        },
        `Vendor payment moved to ${body.data.state}`,
        tx,
      );
    }
    actualization = await syncVendorInvoiceActualization(tx, {
      tenantId,
      vendorInvoiceId: id,
    });
    return tx.vendorPaymentStatus.findFirst({ where: { vendorInvoiceId: id } });
  });
  // Somebody else moved this payment between the read above and the write. The
  // same answer an illegal transition gets, because from the caller's side it
  // is one: the state they decided from is not the state the row is in.
  if (!updated)
    return NextResponse.json(
      { error: "This payment was already updated. Reload and try again." },
      { status: 409 },
    );
  // Reads through the ambient scoped client, so it must run after the
  // transaction above has committed, not inside it.
  // Assigned inside the transaction callback, which TypeScript cannot see.
  const synced = actualization as VendorInvoiceActualizationResult | null;
  if (synced) {
    try {
      await refreshVendorInvoiceActualizationSummary(tenantId, synced);
    } catch (error) {
      logError(
        { route: "POST /api/vendor-invoices/[id]/payment-status (actualization)" },
        error,
      );
    }
  }
  // recordPaidRate validates the vendor FK through the ambient client, so it
  // must run after the transaction above has committed, not inside it (see
  // the comment where paidRateInput is captured). A failure here must not
  // fail the payment response, which already committed; it must not be
  // swallowed silently either.
  const rateInput = paidRateInput as Parameters<typeof recordPaidRate>[0] | null;
  if (rateInput) {
    try {
      await recordPaidRate(rateInput);
    } catch (error) {
      logError(
        { route: "POST /api/vendor-invoices/[id]/payment-status (paid-rate)" },
        error,
      );
    }
  }
  // Money moving is the kind of thing a producer looks for on the project
  // timeline weeks later. The donor writes this row; PE never did, because the
  // handler it would have run from was unreachable.
  try {
    await logActivity({
      type: "updated",
      description: `Payment ${body.data.state}: invoice ${current.vendorInvoice.invoiceNumber}`,
      projectId: current.vendorInvoice.purchaseOrder.projectId,
      metadata: { action: body.data.state },
    });
  } catch (error) {
    // failure-honesty: silent because the payment itself committed above. The
    // caller is told the truth about the money; a missing timeline row must not
    // turn a landed transition into an error the producer would retry.
    logError(
      { route: "POST /api/vendor-invoices/[id]/payment-status (activity)" },
      error,
    );
  }
  return NextResponse.json(updated);
}
export const POST = withTenantRoute(POSTInner);

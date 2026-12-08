import { NextResponse } from "next/server";
import { z } from "zod";
import type { ClientInvoiceStatus } from "@prisma/client";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  canEditClientInvoiceTerms,
  canTransitionClientInvoice,
  lifecycleTimestamps,
} from "@/lib/client-invoice-lifecycle";
import {
  invoiceLineCreateData,
  recomputeInvoiceTotals,
} from "@/lib/client-invoice";
import { summarizeInvoicePayments } from "@/lib/client-invoice-payment";
import {
  reconcileRevenueLedgerEntry,
  voidRevenueLedgerEntry,
} from "@/lib/revenue-ledger";
import { zodMessage } from "@/lib/zod-message";

const patchSchema = z.object({
  status: z.enum(["draft", "sent", "void", "overdue"]).optional(),
  dueAt: z.string().datetime().nullable().optional(),
  notes: z.string().max(10_000).nullable().optional(),
  memo: z.string().max(10_000).nullable().optional(),
  externalPaymentMethod: z.string().max(100).nullable().optional(),
  lineItems: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(500),
        quantity: z.number().positive(),
        unitAmountCents: z.number().int(),
        taxable: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(100)
    .optional(),
});

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string; invoiceId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, invoiceId } = await params;
  const parsed = patchSchema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  const existing = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId, projectId: id },
    include: { lineItems: true, payments: true },
  });
  if (!existing)
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  if (existing.status === "paid" || existing.status === "void")
    return NextResponse.json(
      { error: "Finalized invoices cannot be edited" },
      { status: 409 },
    );
  const changesInvoiceTerms =
    parsed.data.lineItems !== undefined ||
    parsed.data.memo !== undefined ||
    parsed.data.dueAt !== undefined;
  if (
    changesInvoiceTerms &&
    !canEditClientInvoiceTerms({
      status: existing.status,
      billingMilestoneKey: existing.billingMilestoneKey,
      paymentCount: existing.payments.length,
    })
  ) {
    return NextResponse.json(
      {
        error:
          "Invoice line items, memo, and due date can only be edited on an unscheduled draft with no payment evidence",
      },
      { status: 409 },
    );
  }
  if (existing.payments.length > 0 && parsed.data.status === "void") {
    return NextResponse.json(
      { error: "An invoice with payment evidence cannot be voided; reverse the active receipts first" },
      { status: 409 },
    );
  }
  if (
    parsed.data.status &&
    !canTransitionClientInvoice(
      existing.status,
      parsed.data.status as ClientInvoiceStatus,
    )
  )
    return NextResponse.json(
      { error: "Invalid invoice status transition" },
      { status: 409 },
    );
  const config = parsed.data.lineItems !== undefined
    ? await prisma.tenantConfig.findFirst({ select: { salesTaxBps: true } })
    : null;
  const totals = parsed.data.lineItems !== undefined
    ? recomputeInvoiceTotals(parsed.data.lineItems, config?.salesTaxBps ?? 0)
    : {
        items: existing.lineItems.map((line) => ({
          description: line.description,
          quantity: Number(line.quantity),
          unitAmountCents: line.unitAmountCents,
          amountCents: line.amountCents,
          taxable: line.taxable,
          sortOrder: line.sortOrder,
        })),
        subtotalCents: existing.subtotalCents,
        taxCents: existing.taxCents,
        totalCents: existing.totalCents,
      };
  const invoice = await prisma.$transaction(async (tx) => {
    if (parsed.data.lineItems !== undefined) {
      await tx.clientInvoiceLineItem.deleteMany({ where: { invoiceId } });
    }
    const updated = await tx.clientInvoice.update({
      where: { id: invoiceId },
      data: {
        ...(parsed.data.lineItems !== undefined
          ? {
              subtotalCents: totals.subtotalCents,
              taxCents: totals.taxCents,
              totalCents: totals.totalCents,
            }
          : {}),
        dueAt:
          parsed.data.dueAt === undefined
            ? undefined
            : parsed.data.dueAt
              ? new Date(parsed.data.dueAt)
              : null,
        notes: parsed.data.notes,
        memo: parsed.data.memo,
        externalPaymentMethod: parsed.data.externalPaymentMethod,
        ...(parsed.data.status
          ? lifecycleTimestamps(parsed.data.status as ClientInvoiceStatus)
          : {}),
        ...(parsed.data.lineItems !== undefined
          ? {
              lineItems: {
                create: invoiceLineCreateData(auth.tenantId, totals.items),
              },
            }
          : {}),
      },
      include: { lineItems: { orderBy: { sortOrder: "asc" } } },
    });
    if (updated.status === "void") {
      await voidRevenueLedgerEntry(
        "client_invoice",
        updated.id,
        "Client invoice voided",
        tx,
      );
    } else {
      const lifecycleStage =
        updated.status === "draft" ? "expected" : "invoiced";
      await reconcileRevenueLedgerEntry(
        {
          projectId: id,
          sourceType: "client_invoice",
          sourceId: updated.id,
          lifecycleStage,
          label: `Client invoice ${updated.number}`,
          amountCents: updated.totalCents,
          currency: updated.currency,
          expectedAt: updated.dueAt,
          paidAt: updated.paidAt,
        },
        `Client invoice moved to ${updated.status}`,
        tx,
      );
    }
    return updated;
  });
  return NextResponse.json({
    ...invoice,
    paymentSummary: summarizeInvoicePayments(invoice.totalCents, existing.payments),
  });
}
export const PATCH = withTenantRoute(PATCHInner);

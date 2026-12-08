import { NextResponse } from "next/server";
import { PaymentMethod } from "@prisma/client";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import {
  ClientInvoicePaymentError,
  recordClientInvoicePayment,
  summarizeInvoicePayments,
  toPublicClientInvoicePayment,
} from "@/lib/client-invoice-payment";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";

const paymentSchema = z.object({
  amountCents: z.number().int().positive(),
  receivedAt: z.string().datetime(),
  method: z.nativeEnum(PaymentMethod),
  reference: z.string().trim().max(500).nullable().optional(),
  note: z.string().trim().max(5_000).nullable().optional(),
});

async function loadInvoice(projectId: string, invoiceId: string) {
  return prisma.clientInvoice.findFirst({
    where: { id: invoiceId, projectId },
    select: { id: true, totalCents: true },
  });
}

async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ id: string; invoiceId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, invoiceId } = await params;
  const invoice = await loadInvoice(id, invoiceId);
  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }
  const payments = await prisma.clientInvoicePayment.findMany({
    where: { invoiceId },
    orderBy: [{ receivedAt: "asc" }, { createdAt: "asc" }],
  });
  return NextResponse.json({
    payments: payments.map(toPublicClientInvoicePayment),
    summary: summarizeInvoicePayments(invoice.totalCents, payments),
  });
}

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string; invoiceId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, invoiceId } = await params;
  const invoice = await loadInvoice(id, invoiceId);
  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }
  const parsed = paymentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error, "Invalid payment") },
      { status: 400 },
    );
  }
  const idempotencyKey = request.headers.get("Idempotency-Key") ?? "";
  try {
    const result = await recordClientInvoicePayment({
      invoiceId,
      amountCents: parsed.data.amountCents,
      receivedAt: new Date(parsed.data.receivedAt),
      method: parsed.data.method,
      reference: parsed.data.reference,
      note: parsed.data.note,
      idempotencyKey,
      createdByUserId: auth.id,
    });
    return NextResponse.json(
      {
        ...result,
        payment: toPublicClientInvoicePayment(result.payment),
      },
      { status: result.replayed ? 200 : 201 },
    );
  } catch (error) {
    if (error instanceof ClientInvoicePaymentError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.httpStatus },
      );
    }
    throw error;
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);

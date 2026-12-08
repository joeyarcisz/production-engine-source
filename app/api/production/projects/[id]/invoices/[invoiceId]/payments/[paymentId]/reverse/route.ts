import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import {
  ClientInvoicePaymentError,
  reverseClientInvoicePayment,
  toPublicClientInvoicePayment,
} from "@/lib/client-invoice-payment";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";

const reversalSchema = z.object({
  reversedAt: z.string().datetime(),
  reason: z.string().trim().min(1).max(5_000),
});

async function POSTInner(
  request: Request,
  {
    params,
  }: {
    params: Promise<{ id: string; invoiceId: string; paymentId: string }>;
  },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, invoiceId, paymentId } = await params;
  const invoice = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId, projectId: id },
    select: { id: true },
  });
  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }
  const parsed = reversalSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error, "Invalid reversal") },
      { status: 400 },
    );
  }
  const idempotencyKey = request.headers.get("Idempotency-Key") ?? "";
  try {
    const result = await reverseClientInvoicePayment({
      invoiceId,
      paymentId,
      idempotencyKey,
      reversedAt: new Date(parsed.data.reversedAt),
      reason: parsed.data.reason,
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

export const POST = withTenantRoute(POSTInner);

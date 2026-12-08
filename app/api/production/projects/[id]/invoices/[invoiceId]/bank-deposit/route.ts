import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";
import {
  bankMoneyErrorResponse,
  dismissDepositSuggestion,
  recordDepositAsPayment,
} from "@/lib/plaid-finance-db";
import { toPublicClientInvoicePayment } from "@/lib/client-invoice-payment";

/**
 * A bank deposit the matcher paired with this invoice. POST records it as a
 * payment through lib/client-invoice-payment.ts (the same path as the
 * Record payment form, with the bank date); DELETE says "not this invoice".
 * Nothing is recorded without this click.
 */
const schema = z.object({ transactionId: z.string().trim().min(1, "Missing the bank transaction").max(200) });

type Context = { params: Promise<{ id: string; invoiceId: string }> };

async function guard(request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id, invoiceId } = await params;
  const invoice = await prisma.clientInvoice.findFirst({ where: { id: invoiceId, projectId: id }, select: { id: true } });
  if (!invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  return { auth, invoiceId, transactionId: parsed.data.transactionId };
}

async function POSTInner(request: Request, context: Context) {
  const ready = await guard(request, context);
  if (ready instanceof NextResponse) return ready;
  try {
    const result = await recordDepositAsPayment({
      invoiceId: ready.invoiceId,
      transactionId: ready.transactionId,
      userId: ready.auth.id,
    });
    return NextResponse.json(
      { ...result, payment: toPublicClientInvoicePayment(result.payment) },
      { status: result.replayed ? 200 : 201 },
    );
  } catch (error) {
    return bankMoneyErrorResponse(error, "POST invoice bank-deposit", "The deposit could not be recorded as a payment");
  }
}

async function DELETEInner(request: Request, context: Context) {
  const ready = await guard(request, context);
  if (ready instanceof NextResponse) return ready;
  try {
    const removed = await dismissDepositSuggestion({ invoiceId: ready.invoiceId, transactionId: ready.transactionId });
    if (!removed) return NextResponse.json({ error: "That deposit is no longer matched to this invoice." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return bankMoneyErrorResponse(error, "DELETE invoice bank-deposit", "The suggestion could not be dismissed");
  }
}

export const POST = withTenantRoute(POSTInner);
export const DELETE = withTenantRoute(DELETEInner);
export const runtime = "nodejs";

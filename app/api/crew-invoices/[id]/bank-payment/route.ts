import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";
import {
  bankMoneyErrorResponse,
  dismissCrewBillSuggestion,
  markCrewBillPaidFromBank,
} from "@/lib/plaid-finance-db";

/**
 * A bank withdrawal that matches this crew bill. POST marks the bill paid
 * through the same guarded transition as the crew invoice PATCH, dated the
 * day the bank shows it, and only for an unambiguous match. DELETE dismisses
 * the suggestion. Same authority as marking a crew bill paid by hand.
 */
const schema = z.object({ transactionId: z.string().trim().min(1, "Missing the bank transaction").max(200) });

type Context = { params: Promise<{ id: string }> };

async function parse(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  return parsed.data;
}

async function POSTInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const body = await parse(request);
  if (body instanceof NextResponse) return body;
  const { id } = await params;
  try {
    return NextResponse.json(await markCrewBillPaidFromBank({ crewInvoiceId: id, transactionId: body.transactionId }));
  } catch (error) {
    return bankMoneyErrorResponse(error, "POST crew invoice bank-payment", "The crew bill could not be marked paid");
  }
}

async function DELETEInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const body = await parse(request);
  if (body instanceof NextResponse) return body;
  const { id } = await params;
  try {
    await dismissCrewBillSuggestion({ crewInvoiceId: id, transactionId: body.transactionId });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return bankMoneyErrorResponse(error, "DELETE crew invoice bank-payment", "The suggestion could not be dismissed");
  }
}

export const POST = withTenantRoute(POSTInner);
export const DELETE = withTenantRoute(DELETEInner);
export const runtime = "nodejs";

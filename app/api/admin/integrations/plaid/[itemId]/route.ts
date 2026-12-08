import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { disconnectPlaidItem, plaidErrorResponse, syncPlaidItem } from "@/lib/plaid";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ itemId: string }> };

/** Disconnect: removes the item at Plaid, then deletes its accounts and transactions here. */
async function DELETEInner(_request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { itemId } = await params;
  try {
    const removed = await disconnectPlaidItem(itemId);
    if (!removed) return NextResponse.json({ error: "Bank connection not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return plaidErrorResponse(error, "DELETE /api/admin/integrations/plaid/[itemId]", "The bank could not be disconnected");
  }
}

/**
 * After Reconnect (Link in update mode) finishes: Plaid keeps the same item and
 * access token, so there is nothing to exchange. Sync it now, which clears the
 * connection's error when the bank answers.
 */
async function POSTInner(_request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { itemId } = await params;
  try {
    const item = await prisma.plaidItem.findFirst({ where: { itemId }, select: { itemId: true } });
    if (!item) return NextResponse.json({ error: "Bank connection not found" }, { status: 404 });
    const result = await syncPlaidItem(auth.tenantId, itemId, { refreshBalances: true });
    if (result.error) return NextResponse.json({ error: result.error }, { status: 502 });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return plaidErrorResponse(error, "POST /api/admin/integrations/plaid/[itemId]", "The bank could not be synced");
  }
}

export const DELETE = withTenantRoute(DELETEInner);
export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";

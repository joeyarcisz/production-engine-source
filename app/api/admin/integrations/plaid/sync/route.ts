import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { plaidConfigured, plaidErrorResponse, PlaidNotConfiguredError, syncPlaidItem } from "@/lib/plaid";
import { prisma } from "@/lib/prisma";
import { assertTenantPlanAllows } from "@/lib/billing/plan-features";

/** Sync now: new transactions and fresh balances for every connected bank. */
async function POSTInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    if (!plaidConfigured()) throw new PlaidNotConfiguredError();
    await assertTenantPlanAllows("bankFeed", auth.tenantId);
    const items = await prisma.plaidItem.findMany({ select: { itemId: true } });
    const results = [];
    for (const item of items) {
      results.push({ itemId: item.itemId, ...(await syncPlaidItem(auth.tenantId, item.itemId, { refreshBalances: true })) });
    }
    return NextResponse.json({ results });
  } catch (error) {
    return plaidErrorResponse(error, "POST /api/admin/integrations/plaid/sync", "The bank feed could not be synced");
  }
}

export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";

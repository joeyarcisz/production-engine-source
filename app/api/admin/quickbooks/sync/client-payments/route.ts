import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { refreshAllClientInvoicePaymentStatuses } from "@/lib/quickbooks-sync";
import { withTenantRoute } from "@/lib/route-tenant";

const ROUTE = "POST /api/admin/quickbooks/sync/client-payments";

export const maxDuration = 60;

/**
 * Reads each exported client invoice back from QuickBooks and files what the
 * client has paid there as a receipt here, so an invoice paid in QuickBooks
 * reads paid on the Money page and the portal.
 */
async function POSTInner() {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  try {
    const result = await refreshAllClientInvoicePaymentStatuses();
    return NextResponse.json({ status: "ok", ...result });
  } catch (err) {
    logError({ route: ROUTE }, err);
    return NextResponse.json({ error: "Client payment refresh failed" }, { status: 500 });
  }
}
export const POST = withTenantRoute(POSTInner);

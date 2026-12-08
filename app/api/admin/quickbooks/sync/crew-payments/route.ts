import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { refreshAllCrewBillPaymentStatuses } from "@/lib/quickbooks-sync";
import { withTenantRoute } from "@/lib/route-tenant";

const ROUTE = "POST /api/admin/quickbooks/sync/crew-payments";

export const maxDuration = 60;

/**
 * Reads each crew invoice's QuickBooks Bill back and marks the invoice paid
 * here when the Bill's balance reaches zero. This is how a producer who pays
 * crew from QuickBooks stops seeing "Returned" on bills that are settled.
 */
async function POSTInner() {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  try {
    const result = await refreshAllCrewBillPaymentStatuses();
    return NextResponse.json({ status: "ok", ...result });
  } catch (err) {
    logError({ route: ROUTE }, err);
    return NextResponse.json({ error: "Crew payment refresh failed" }, { status: 500 });
  }
}
export const POST = withTenantRoute(POSTInner);

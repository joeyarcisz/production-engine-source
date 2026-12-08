import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { plaidErrorResponse, plaidStatus } from "@/lib/plaid";

/** Connected banks, their accounts and balances, and the latest 50 transactions. */
async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json(await plaidStatus());
  } catch (error) {
    return plaidErrorResponse(error, "GET /api/admin/integrations/plaid", "Bank feeds could not be loaded");
  }
}

export const GET = withTenantRoute(GETInner);
export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { backfillCrewVendors } from "@/lib/quickbooks-sync";
import { withTenantRoute } from "@/lib/route-tenant";

const ROUTE = "POST /api/admin/quickbooks/sync/crew-vendors";

export const maxDuration = 60;

/**
 * Links every crew member without a QuickBooks vendor to one: an existing
 * vendor by email, then by exact name, and only then a new vendor record.
 */
async function POSTInner() {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  try {
    const result = await backfillCrewVendors({ limit: 25 });
    return NextResponse.json({ status: "ok", ...result });
  } catch (err) {
    logError({ route: ROUTE }, err);
    return NextResponse.json({ error: "Crew vendor backfill failed" }, { status: 500 });
  }
}
export const POST = withTenantRoute(POSTInner);

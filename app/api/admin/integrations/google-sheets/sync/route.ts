import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { googleSheetsErrorResponse, syncWorkbook, workbookStatus } from "@/lib/google-sheets-workbook";

/** Sync now: rewrite every tab whose data changed since the last sync. */
async function POSTInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    const result = await syncWorkbook();
    return NextResponse.json({ ...result, workbook: await workbookStatus() });
  } catch (error) {
    return googleSheetsErrorResponse(error, "POST /api/admin/integrations/google-sheets/sync", "The workbook could not be synced.");
  }
}

export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";
export const maxDuration = 300;

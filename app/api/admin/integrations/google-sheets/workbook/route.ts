import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { createWorkbook, googleSheetsErrorResponse } from "@/lib/google-sheets-workbook";

/** One click: create the "Production Engine: <workspace>" workbook and fill it. */
async function POSTInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json({ workbook: await createWorkbook({ userId: auth.id }) });
  } catch (error) {
    return googleSheetsErrorResponse(error, "POST /api/admin/integrations/google-sheets/workbook", "The workbook could not be created.");
  }
}

export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";
export const maxDuration = 300;

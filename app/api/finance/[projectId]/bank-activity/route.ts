import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { bankMoneyErrorResponse, projectBankActivity } from "@/lib/plaid-finance-db";

/** Bank transactions coded to this project and deposits matched to its invoices. Read-only. */
async function GETInner(_request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { projectId } = await params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return denied;
  try {
    return NextResponse.json(await projectBankActivity(projectId));
  } catch (error) {
    return bankMoneyErrorResponse(error, "GET /api/finance/[projectId]/bank-activity", "Bank activity could not be loaded");
  }
}

export const GET = withTenantRoute(GETInner);
export const runtime = "nodejs";

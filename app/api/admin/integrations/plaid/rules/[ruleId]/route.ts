import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { bankMoneyErrorResponse, deleteMerchantRule } from "@/lib/plaid-finance-db";

async function DELETEInner(_request: Request, { params }: { params: Promise<{ ruleId: string }> }) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { ruleId } = await params;
  try {
    if (!(await deleteMerchantRule(ruleId))) return NextResponse.json({ error: "Rule not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return bankMoneyErrorResponse(error, "DELETE plaid rule", "The merchant rule could not be removed");
  }
}

export const DELETE = withTenantRoute(DELETEInner);
export const runtime = "nodejs";

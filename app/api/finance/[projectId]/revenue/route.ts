import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { readRevenueLedger } from "@/lib/revenue-ledger";
import { withTenantRoute } from "@/lib/route-tenant";

async function GET_inner(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { projectId } = await params;
  const url = new URL(request.url);
  const rawSince = url.searchParams.get("since");
  const since = rawSince && !Number.isNaN(Date.parse(rawSince)) ? new Date(rawSince) : undefined;
  const category = url.searchParams.get("category") ?? undefined;
  try {
    const rows = await readRevenueLedger(projectId, { since, category });
    return NextResponse.json(rows.map(({ amountCents, ...row }) => ({ ...row, amount: amountCents / 100 })));
  } catch (error) {
    logError({ route: "GET /api/finance/[projectId]/revenue" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);

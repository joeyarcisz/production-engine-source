import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { getPreferredRates } from "@/lib/preferred-rate";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";

async function GETInner(request: Request) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const url = new URL(request.url);
  const vendorId = url.searchParams.get("vendorId");
  const category = url.searchParams.get("category");
  const limitParam = url.searchParams.get("limit");
  const limit =
    limitParam && !Number.isNaN(parseInt(limitParam, 10))
      ? parseInt(limitParam, 10)
      : 3;

  if (!vendorId || !category) {
    return NextResponse.json(
      { error: "vendorId and category required" },
      { status: 400 },
    );
  }

  try {
    const rates = await getPreferredRates({ vendorId, category, limit });
    return NextResponse.json(rates);
  } catch (error) {
    logError({ route: "GET /api/preferred-rates" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);

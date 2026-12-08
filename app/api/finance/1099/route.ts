import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { load1099Report, parse1099Year, report1099Csv } from "@/lib/tax-1099";

/** GET ?year=YYYY -> the year's 1099-NEC prep list as a CSV download. */
async function GET_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const year = parse1099Year(new URL(request.url).searchParams.get("year"));
  const report = await load1099Report(year);
  return new NextResponse(report1099Csv(report), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="1099-nec-prep-${year}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

export const GET = withTenantRoute(GET_inner);

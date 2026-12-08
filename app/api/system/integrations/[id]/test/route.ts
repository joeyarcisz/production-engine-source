import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";

async function POSTInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json(
    {
      error:
        "Live provider tests require authorized credentials and an approved external target",
    },
    { status: 501 },
  );
}
export const POST = withTenantRoute(POSTInner);

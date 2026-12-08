import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";

async function POST_inner() {
  return NextResponse.json(
    {
      error:
        "Task templates are retired. Project tasks live on the project workflow surfaces where the work belongs.",
    },
    { status: 410 },
  );
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

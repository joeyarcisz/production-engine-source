import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";

const retiredResponse = () =>
  NextResponse.json(
    {
      error:
        "Task templates are retired. Project tasks live on the project workflow surfaces where the work belongs.",
    },
    { status: 410 },
  );

async function GET_inner() {
  return retiredResponse();
}

async function PUT_inner() {
  return retiredResponse();
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PUT = withTenantRoute(PUT_inner);

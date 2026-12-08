import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";

async function POSTInner() {
  const denied = await authorizeRequest({ adminOnly: true });
  if (denied) return denied;

  // CLONE-NOTE: bulk X publishing is provider-gated. Preserve the donor route
  // contract and return an explicit configuration state instead of a 404.
  return NextResponse.json(
    { error: "X publishing is not configured for this workspace" },
    { status: 503 },
  );
}

export const POST = withTenantRoute(POSTInner);

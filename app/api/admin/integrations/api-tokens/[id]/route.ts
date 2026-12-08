import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { listApiTokens, revokeApiToken } from "@/lib/api-tokens";

async function DELETEInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const revoked = await revokeApiToken(id, auth.id);
  if (!revoked) {
    return NextResponse.json({ error: "That token was not found or is already revoked." }, { status: 404 });
  }
  return NextResponse.json({ tokens: await listApiTokens() });
}

export const DELETE = withTenantRoute(DELETEInner);

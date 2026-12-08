/**
 * Revoke one session. The row stays (an owner should be able to see that a
 * device was cut off and when), but the auth seam refuses its token from the
 * next request onward (lib/app-auth.ts).
 */
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { revokeSession } from "@/lib/session-registry";

type Context = { params: Promise<{ id: string }> };

async function DELETEInner(_request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  // revokeSession uses a tenant-scoped updateMany, so a session id from
  // another workspace matches nothing and returns 0. Answering 404 for both
  // "already revoked" and "not yours" keeps this from becoming an oracle for
  // probing session ids across tenants.
  const revoked = await revokeSession(id, auth.id);
  if (revoked === 0) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }
  return NextResponse.json({ revoked });
}

export const DELETE = withTenantRoute(DELETEInner);

import { NextResponse } from "next/server";
import { getSession, tenantContextFromSession } from "@/lib/app-auth";
import { holdsWorkspaceAdmin } from "@/lib/section-permissions";
import { requireSection } from "@/lib/section-access";
import { withTenant } from "@/lib/tenant-context";
import { isSameOriginOAuthRequest } from "@/lib/oauth/http";
import { listOAuthConnections, revokeOAuthConnection } from "@/lib/oauth/server";

/** Disconnecting an app is a security action, available regardless of billing. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOriginOAuthRequest(request)) return NextResponse.json({ error: "Use Production Engine to disconnect this app." }, { status: 403 });
  const session = await getSession();
  const ctx = await tenantContextFromSession(session);
  if (!session || !ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!holdsWorkspaceAdmin(ctx.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const denied = await requireSection("system");
  if (denied) return denied;
  // Same exception as account security: billing must never prevent revocation.
  // The write override covers only this admin's scoped connection revocation.
  return withTenant({ ...ctx, writable: true }, async () => {
    const { id } = await params;
    if (!(await revokeOAuthConnection(id, session.uid))) {
      return NextResponse.json({ error: "That connection was not found." }, { status: 404 });
    }
    return NextResponse.json({ connections: await listOAuthConnections() }, { headers: { "Cache-Control": "no-store" } });
  });
}

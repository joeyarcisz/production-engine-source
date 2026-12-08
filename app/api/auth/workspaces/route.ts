import { NextResponse } from "next/server";
import { getSession, tenantContextFromSession } from "@/lib/app-auth";
import { findActiveWorkspaces } from "@/lib/auth-login";

export async function GET() {
  const session = await getSession();
  if (!session || !(await tenantContextFromSession(session)))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const workspaces = await findActiveWorkspaces(session.uid);
  return NextResponse.json(
    workspaces.map((row) => ({
      tenantId: row.tenantId,
      name: row.tenant.name,
      slug: row.tenant.slug,
      role: row.role,
      active: row.tenantId === session.tid,
    })),
  );
}

import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { handleIntakeUpload } from "@/lib/intake-document-route-handlers";

async function POST_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  // PE seam: getSessionUserFromRequest replaces the donor cookie-token dance.
  const session = await getSessionUserFromRequest();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  return handleIntakeUpload(request, { id: session.id, tenantId: session.tenantId }, "POST /api/scope-engine/intake-documents/upload");
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

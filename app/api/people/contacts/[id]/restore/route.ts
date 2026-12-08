import { NextResponse } from "next/server";

import { authorizeRequest } from "@/lib/admin-auth";
import { restoreContact } from "@/lib/contact-restore";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;
    const result = await restoreContact(id);

    if (result.status === "not_found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (result.status === "not_deleted") {
      return NextResponse.json(
        { error: "Contact is not deleted" },
        { status: 409 },
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "POST /api/people/contacts/[id]/restore" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export const POST = withTenantRoute(POST_inner);

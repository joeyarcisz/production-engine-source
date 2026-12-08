import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { duplicateEstimate } from "@/lib/estimate-duplicate";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;

    // The copy itself lives in lib/estimate-duplicate.ts, including the
    // tenant-scoped pre-flight on the contact / opportunity / project ids the
    // copy inherits. Kept out of the route so it can be proved against a real
    // database rather than through a session cookie.
    //
    // There is no retry loop here any more. It existed because the old
    // hand-copied number allocator had no advisory lock and could hand two
    // concurrent duplicates the same number; the shared allocator serializes
    // that (lib/estimate-number.ts), so a P2002 now means a genuine data
    // problem and retrying it three times would only delay saying so.
    const result = await duplicateEstimate(id);

    if (!result.ok) {
      return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
    }

    await logActivity({
      type: "note",
      description: `Duplicated estimate ${result.estimate.estimateNumber} from ${result.sourceNumber}`,
      contactId: result.estimate.contactId ?? undefined,
      opportunityId: result.estimate.opportunityId ?? undefined,
    });

    return NextResponse.json(result.estimate, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/estimates/[id]/duplicate" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

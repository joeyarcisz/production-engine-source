import { withPortalRoute } from "@/lib/portal-route";
import { NextResponse } from "next/server";
import { hasProjectAccess } from "@/lib/client-auth";
import { loadPortalInvoices } from "@/lib/client-invoice-pay";
import { logError } from "@/lib/logger";

/**
 * The client's invoices for one project, each with its QuickBooks view-and-pay
 * link once QuickBooks has issued one. Read-only: paying happens in
 * QuickBooks, the same page the QuickBooks email opens, so the portal and the
 * email can never disagree.
 */
async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  try {
    const { projectId } = await params;
    if (!(await hasProjectAccess(projectId))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const invoices = await loadPortalInvoices(projectId);
    return NextResponse.json({ invoices });
  } catch (error) {
    logError({ route: "GET /api/portal/projects/[projectId]/invoices" }, error);
    return NextResponse.json(
      { error: "Something went wrong on our end. Please try again." },
      { status: 500 },
    );
  }
}

export const GET = withPortalRoute(GET_inner);

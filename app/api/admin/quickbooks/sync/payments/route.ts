import { NextResponse } from "next/server"; import { requireAdminUser } from "@/lib/admin-auth"; import { reconcileExportedClientInvoices } from "@/lib/quickbooks-reconcile"; import { withTenantRoute } from "@/lib/route-tenant";
async function POSTInner() { const auth = await requireAdminUser({ adminOnly: true }); if (auth instanceof NextResponse) return auth; return NextResponse.json(await reconcileExportedClientInvoices()); }
export const POST = withTenantRoute(POSTInner);

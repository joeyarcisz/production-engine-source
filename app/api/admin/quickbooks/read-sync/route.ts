import { NextResponse } from "next/server"; import { requireAdminUser } from "@/lib/admin-auth"; import { runReadSync } from "@/lib/quickbooks-read-sync"; import { withTenantRoute } from "@/lib/route-tenant";
async function POSTInner() { const auth = await requireAdminUser({ adminOnly: true }); if (auth instanceof NextResponse) return auth; const result = await runReadSync(); return NextResponse.json(result, { status: result.ok ? 200 : 409 }); }
export const POST = withTenantRoute(POSTInner); export const maxDuration = 60;

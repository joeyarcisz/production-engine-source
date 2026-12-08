import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { getQuickBooksConnection, refreshAccessToken } from "@/lib/quickbooks";
import { withTenantRoute } from "@/lib/route-tenant";
async function POSTInner() { const auth = await requireAdminUser({ adminOnly: true }); if (auth instanceof NextResponse) return auth; const c = await getQuickBooksConnection(); if (!c?.connected) return NextResponse.json({ error: "QuickBooks is not connected" }, { status: 409 }); return (await refreshAccessToken(c)) ? NextResponse.json({ success: true }) : NextResponse.json({ error: "Token refresh failed" }, { status: 502 }); }
export const POST = withTenantRoute(POSTInner);

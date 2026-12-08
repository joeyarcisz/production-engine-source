import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { getQuickBooksConnection } from "@/lib/quickbooks";
import { withTenantRoute } from "@/lib/route-tenant";
async function GETInner() { const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth; const c = await getQuickBooksConnection(); return NextResponse.json({ connected: c?.connected ?? false, companyName: c?.companyName ?? null, realmId: c?.realmId ?? null, accessTokenExpiresAt: c?.accessTokenExpiresAt ?? null, refreshTokenExpiresAt: c?.refreshTokenExpiresAt ?? null }); }
export const GET = withTenantRoute(GETInner);

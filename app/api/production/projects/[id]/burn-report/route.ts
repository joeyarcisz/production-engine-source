import { NextResponse } from "next/server";
import { requireAdminUser, assertProjectTenant } from "@/lib/admin-auth";
import { computeBurnReport } from "@/lib/burn-rate";
import { withTenantRoute } from "@/lib/route-tenant";

async function GET_inner(_request: Request, { params }: { params: Promise<{ id: string }> }) { const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth; const { id } = await params; const denied = await assertProjectTenant(id, auth.tenantId); if (denied) return denied; return NextResponse.json(await computeBurnReport(id)); }
export const GET = withTenantRoute(GET_inner);

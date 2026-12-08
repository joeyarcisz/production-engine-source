import { NextResponse } from "next/server";
import { requireAdminUser, assertProjectTenant } from "@/lib/admin-auth";
import { readLedger } from "@/lib/commitment-ledger";
import { withTenantRoute } from "@/lib/route-tenant";

async function GET_inner(request: Request, { params }: { params: Promise<{ projectId: string }> }) { const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth; const { projectId } = await params; const denied = await assertProjectTenant(projectId, auth.tenantId); if (denied) return denied; const url = new URL(request.url); const sinceRaw = url.searchParams.get("since"); const rows = await readLedger(projectId, { since: sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? new Date(sinceRaw) : undefined, department: url.searchParams.get("department") ?? undefined }); return NextResponse.json(rows.map((row) => ({ ...row, amount: row.amountCents / 100 }))); }
export const GET = withTenantRoute(GET_inner);

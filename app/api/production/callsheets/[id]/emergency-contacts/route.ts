/**
 * Call Sheet Emergency Contacts: GET (list) + POST (create).
 * Phase 2 Call Sheet Editor PR C.
 */

import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";

async function GET_inner(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;
  try {
    const items = await prisma.callSheetEmergencyContact.findMany({
      where: { callSheetId: id },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return NextResponse.json(items);
  } catch (error) {
    if ((error as { code?: string }).code === "P2021") return NextResponse.json([]);
    logError({ route: "GET /api/production/callsheets/[id]/emergency-contacts" }, error);
    return NextResponse.json({ error: "Failed to load emergency contacts" }, { status: 500 });
  }
}

async function POST_inner(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;
  const owned = await prisma.callSheet.findFirst({ where: { id }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const body = await req.json();
    const label = String(body?.label ?? "").trim();
    const info = String(body?.info ?? "").trim();
    if (!label || !info) {
      return NextResponse.json({ error: "label and info are required" }, { status: 400 });
    }
    const created = await prisma.callSheetEmergencyContact.create({
      data: {
        tenantId: requireTenant().tenantId,
        callSheetId: id,
        label,
        info,
        sortOrder: typeof body?.sortOrder === "number" ? body.sortOrder : 0,
      },
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/callsheets/[id]/emergency-contacts" }, error);
    return NextResponse.json({ error: "Failed to create emergency contact" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

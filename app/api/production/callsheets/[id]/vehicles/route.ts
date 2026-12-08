/** Call Sheet Vehicles: GET + POST. Phase 2 PR D. */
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
    const items = await prisma.callSheetVehicle.findMany({
      where: { callSheetId: id },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return NextResponse.json(items);
  } catch (error) {
    if ((error as { code?: string }).code === "P2021") return NextResponse.json([]);
    logError({ route: "GET /api/production/callsheets/[id]/vehicles" }, error);
    return NextResponse.json({ error: "Failed to load vehicles" }, { status: 500 });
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
    const vehicle = String(body?.vehicle ?? "").trim();
    if (!vehicle) return NextResponse.json({ error: "vehicle is required" }, { status: 400 });
    const created = await prisma.callSheetVehicle.create({
      data: {
        tenantId: requireTenant().tenantId,
        callSheetId: id,
        vehicle,
        assignment: body?.assignment ? String(body.assignment).trim() : null,
        driver: body?.driver ? String(body.driver).trim() : null,
        notes: body?.notes ? String(body.notes).trim() : null,
        sortOrder: typeof body?.sortOrder === "number" ? body.sortOrder : 0,
      },
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/callsheets/[id]/vehicles" }, error);
    return NextResponse.json({ error: "Failed to create vehicle" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

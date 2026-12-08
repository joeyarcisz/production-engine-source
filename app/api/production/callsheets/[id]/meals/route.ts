/** Call Sheet Meals: GET (list) + POST (create). Phase 2 PR D. */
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
    const items = await prisma.callSheetMeal.findMany({
      where: { callSheetId: id },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return NextResponse.json(items);
  } catch (error) {
    if ((error as { code?: string }).code === "P2021") return NextResponse.json([]);
    logError({ route: "GET /api/production/callsheets/[id]/meals" }, error);
    return NextResponse.json({ error: "Failed to load meals" }, { status: 500 });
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
    const meal = String(body?.meal ?? "").trim();
    if (!meal) return NextResponse.json({ error: "meal is required" }, { status: 400 });
    const created = await prisma.callSheetMeal.create({
      data: {
        tenantId: requireTenant().tenantId,
        callSheetId: id,
        meal,
        time: body?.time ? String(body.time).trim() : null,
        vendor: body?.vendor ? String(body.vendor).trim() : null,
        notes: body?.notes ? String(body.notes).trim() : null,
        sortOrder: typeof body?.sortOrder === "number" ? body.sortOrder : 0,
      },
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/callsheets/[id]/meals" }, error);
    return NextResponse.json({ error: "Failed to create meal" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

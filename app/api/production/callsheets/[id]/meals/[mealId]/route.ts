/** Call Sheet Meals: PATCH + DELETE. Phase 2 PR D. */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

const STR_FIELDS = ["meal", "time", "vendor", "notes"] as const;

async function PATCH_inner(req: Request, { params }: { params: Promise<{ id: string; mealId: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id, mealId } = await params;
  const owned = await prisma.callSheet.findFirst({ where: { id }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const body = await req.json();
    const data: Record<string, unknown> = {};
    for (const k of STR_FIELDS) {
      if (typeof body?.[k] !== "undefined") data[k] = body[k] ? String(body[k]).trim() : null;
    }
    if (typeof body?.sortOrder === "number") data.sortOrder = body.sortOrder;
    const updated = await prisma.callSheetMeal.update({ where: { id: mealId, callSheetId: id }, data });
    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PATCH /api/production/callsheets/[id]/meals/[mealId]" }, error);
    return NextResponse.json({ error: "Failed to update meal" }, { status: 500 });
  }
}

async function DELETE_inner(_req: Request, { params }: { params: Promise<{ id: string; mealId: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id, mealId } = await params;
  const owned = await prisma.callSheet.findFirst({ where: { id }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    await prisma.callSheetMeal.delete({ where: { id: mealId, callSheetId: id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/callsheets/[id]/meals/[mealId]" }, error);
    return NextResponse.json({ error: "Failed to delete meal" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);

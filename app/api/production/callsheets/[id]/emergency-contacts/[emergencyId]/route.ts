/**
 * Call Sheet Emergency Contacts: PATCH + DELETE on a single row.
 * Phase 2 Call Sheet Editor PR C.
 */

import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function PATCH_inner(req: Request, { params }: { params: Promise<{ id: string; emergencyId: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id, emergencyId } = await params;
  const owned = await prisma.callSheet.findFirst({ where: { id }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const body = await req.json();
    const updated = await prisma.callSheetEmergencyContact.update({
      where: { id: emergencyId, callSheetId: id },
      data: {
        ...(typeof body?.label === "string" ? { label: body.label.trim() } : {}),
        ...(typeof body?.info === "string" ? { info: body.info.trim() } : {}),
        ...(typeof body?.sortOrder === "number" ? { sortOrder: body.sortOrder } : {}),
      },
    });
    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PATCH /api/production/callsheets/[id]/emergency-contacts/[emergencyId]" }, error);
    return NextResponse.json({ error: "Failed to update emergency contact" }, { status: 500 });
  }
}

async function DELETE_inner(_req: Request, { params }: { params: Promise<{ id: string; emergencyId: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id, emergencyId } = await params;
  const owned = await prisma.callSheet.findFirst({ where: { id }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    await prisma.callSheetEmergencyContact.delete({ where: { id: emergencyId, callSheetId: id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/callsheets/[id]/emergency-contacts/[emergencyId]" }, error);
    return NextResponse.json({ error: "Failed to delete emergency contact" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);

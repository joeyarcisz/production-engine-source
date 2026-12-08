/**
 * Call Sheet Key Contacts: PATCH + DELETE on a single row.
 * Phase 2 Call Sheet Editor PR C.
 */

import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function PATCH_inner(req: Request, { params }: { params: Promise<{ id: string; contactId: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id, contactId } = await params;
  const owned = await prisma.callSheet.findFirst({ where: { id }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const body = await req.json();
    const updated = await prisma.callSheetKeyContact.update({
      where: { id: contactId, callSheetId: id },
      data: {
        ...(typeof body?.role === "string" ? { role: body.role.trim() } : {}),
        ...(typeof body?.name === "string" ? { name: body.name.trim() } : {}),
        ...(typeof body?.phone !== "undefined" ? { phone: body.phone ? String(body.phone).trim() : null } : {}),
        ...(typeof body?.email !== "undefined" ? { email: body.email ? String(body.email).trim() : null } : {}),
        ...(typeof body?.sortOrder === "number" ? { sortOrder: body.sortOrder } : {}),
      },
    });
    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PATCH /api/production/callsheets/[id]/key-contacts/[contactId]" }, error);
    return NextResponse.json({ error: "Failed to update key contact" }, { status: 500 });
  }
}

async function DELETE_inner(_req: Request, { params }: { params: Promise<{ id: string; contactId: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id, contactId } = await params;
  const owned = await prisma.callSheet.findFirst({ where: { id }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    await prisma.callSheetKeyContact.delete({ where: { id: contactId, callSheetId: id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/callsheets/[id]/key-contacts/[contactId]" }, error);
    return NextResponse.json({ error: "Failed to delete key contact" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);

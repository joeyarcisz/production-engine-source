/** Call Sheet Production Notes: PATCH + DELETE. Phase 2 PR D. */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function PATCH_inner(req: Request, { params }: { params: Promise<{ id: string; noteId: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id, noteId } = await params;
  const owned = await prisma.callSheet.findFirst({ where: { id }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const body = await req.json();
    const data: Record<string, unknown> = {};
    if (typeof body?.body === "string") data.body = body.body.trim();
    if (typeof body?.checked === "boolean") data.checked = body.checked;
    if (typeof body?.sortOrder === "number") data.sortOrder = body.sortOrder;
    const updated = await prisma.callSheetNote.update({ where: { id: noteId, callSheetId: id }, data });
    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PATCH /api/production/callsheets/[id]/notes/[noteId]" }, error);
    return NextResponse.json({ error: "Failed to update note" }, { status: 500 });
  }
}

async function DELETE_inner(_req: Request, { params }: { params: Promise<{ id: string; noteId: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id, noteId } = await params;
  const owned = await prisma.callSheet.findFirst({ where: { id }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    await prisma.callSheetNote.delete({ where: { id: noteId, callSheetId: id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/callsheets/[id]/notes/[noteId]" }, error);
    return NextResponse.json({ error: "Failed to delete note" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);

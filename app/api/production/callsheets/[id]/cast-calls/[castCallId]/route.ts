/**
 * Call Sheet Cast Calls: PATCH + DELETE on a single row.
 * Phase 2 Call Sheet Editor PR C.
 */

import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

const STRING_FIELDS = [
  "characterName",
  "actorName",
  "pickupTime",
  "hmuCall",
  "onSetCall",
  "scenes",
  "notes",
] as const;

async function PATCH_inner(req: Request, { params }: { params: Promise<{ id: string; castCallId: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id, castCallId } = await params;
  const owned = await prisma.callSheet.findFirst({ where: { id }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const body = await req.json();
    const data: Record<string, unknown> = {};
    for (const k of STRING_FIELDS) {
      if (typeof body?.[k] !== "undefined") {
        data[k] = body[k] ? String(body[k]).trim() : null;
      }
    }
    if (typeof body?.castMemberId !== "undefined") data.castMemberId = body.castMemberId || null;
    if (typeof body?.sortOrder === "number") data.sortOrder = body.sortOrder;
    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.castMember, body.castMemberId || null);
    if (deniedRelation) return deniedRelation;

    const updated = await prisma.callSheetCastCall.update({
      where: { id: castCallId, callSheetId: id },
      data,
      include: { castMember: { select: { id: true, name: true } } },
    });
    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PATCH /api/production/callsheets/[id]/cast-calls/[castCallId]" }, error);
    return NextResponse.json({ error: "Failed to update cast call" }, { status: 500 });
  }
}

async function DELETE_inner(_req: Request, { params }: { params: Promise<{ id: string; castCallId: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id, castCallId } = await params;
  const owned = await prisma.callSheet.findFirst({ where: { id }, select: { id: true } });
  if (!owned) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    await prisma.callSheetCastCall.delete({ where: { id: castCallId, callSheetId: id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/callsheets/[id]/cast-calls/[castCallId]" }, error);
    return NextResponse.json({ error: "Failed to delete cast call" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);

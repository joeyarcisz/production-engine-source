/**
 * Call Sheet Cast Calls: GET (list) + POST (create).
 * Phase 2 Call Sheet Editor PR C.
 */

import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";

async function GET_inner(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;
  try {
    const items = await prisma.callSheetCastCall.findMany({
      where: { callSheetId: id },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: { castMember: { select: { id: true, name: true } } },
    });
    return NextResponse.json(items);
  } catch (error) {
    if ((error as { code?: string }).code === "P2021") return NextResponse.json([]);
    logError({ route: "GET /api/production/callsheets/[id]/cast-calls" }, error);
    return NextResponse.json({ error: "Failed to load cast calls" }, { status: 500 });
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
    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.castMember, body?.castMemberId ?? null);
    if (deniedRelation) return deniedRelation;

    const created = await prisma.callSheetCastCall.create({
      data: {
        tenantId: requireTenant().tenantId,
        callSheetId: id,
        castMemberId: body?.castMemberId ?? null,
        characterName: body?.characterName ? String(body.characterName).trim() : null,
        actorName: body?.actorName ? String(body.actorName).trim() : null,
        pickupTime: body?.pickupTime ? String(body.pickupTime).trim() : null,
        hmuCall: body?.hmuCall ? String(body.hmuCall).trim() : null,
        onSetCall: body?.onSetCall ? String(body.onSetCall).trim() : null,
        scenes: body?.scenes ? String(body.scenes).trim() : null,
        notes: body?.notes ? String(body.notes).trim() : null,
        sortOrder: typeof body?.sortOrder === "number" ? body.sortOrder : 0,
      },
      include: { castMember: { select: { id: true, name: true } } },
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/callsheets/[id]/cast-calls" }, error);
    return NextResponse.json({ error: "Failed to create cast call" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

type Params = { params: Promise<{ id: string; shotId: string }> };

async function resolveShot(id: string, shotId: string) {
  return prisma.shot.findFirst({ where: { id: shotId, shotListId: id }, select: { id: true, shotList: { select: { projectId: true } } } });
}

async function GETInner(_request: Request, { params }: Params) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth;
  try {
    const { id, shotId } = await params;
    if (!await resolveShot(id, shotId)) return NextResponse.json({ error: "Shot not found" }, { status: 404 });
    return NextResponse.json(await prisma.shotEquipmentRef.findMany({ where: { shotId }, include: { projectEquipment: { select: { id: true, name: true, category: true, quantity: true } } }, orderBy: { createdAt: "asc" } }));
  } catch (error) { logError({ route: "GET /api/production/shotlists/[id]/shots/[shotId]/equipment" }, error); return NextResponse.json({ error: "Internal server error" }, { status: 500 }); }
}

async function POSTInner(request: Request, { params }: Params) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth;
  try {
    const { id, shotId } = await params;
    const shot = await resolveShot(id, shotId);
    if (!shot) return NextResponse.json({ error: "Shot not found" }, { status: 404 });
    const closedError = await refuseIfProjectClosed(shot.shotList.projectId, "assign shot equipment");
    if (closedError) return closedError;
    const body = await request.json();
    if (typeof body.projectEquipmentId !== "string") return NextResponse.json({ error: "projectEquipmentId is required" }, { status: 400 });
    const equipment = await prisma.projectEquipment.findFirst({ where: { id: body.projectEquipmentId, projectId: shot.shotList.projectId }, select: { id: true } });
    if (!equipment) return NextResponse.json({ error: "Project equipment not found" }, { status: 404 });
    const ref = await prisma.shotEquipmentRef.upsert({ where: { tenantId_shotId_projectEquipmentId: { tenantId: auth.tenantId, shotId, projectEquipmentId: equipment.id } }, update: { notes: typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null }, create: { tenantId: auth.tenantId, shotId, projectEquipmentId: equipment.id, notes: typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null } });
    return NextResponse.json(ref, { status: 201 });
  } catch (error) { logError({ route: "POST /api/production/shotlists/[id]/shots/[shotId]/equipment" }, error); return NextResponse.json({ error: "Internal server error" }, { status: 500 }); }
}

async function DELETEInner(request: Request, { params }: Params) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth;
  try {
    const { id, shotId } = await params;
    const shot = await resolveShot(id, shotId);
    if (!shot) return NextResponse.json({ error: "Shot not found" }, { status: 404 });
    const closedError = await refuseIfProjectClosed(shot.shotList.projectId, "remove shot equipment");
    if (closedError) return closedError;
    const assignmentId = new URL(request.url).searchParams.get("assignmentId");
    if (!assignmentId) return NextResponse.json({ error: "assignmentId is required" }, { status: 400 });
    const existing = await prisma.shotEquipmentRef.findFirst({ where: { id: assignmentId, shotId }, select: { id: true } });
    if (!existing) return NextResponse.json({ error: "Equipment ref not found" }, { status: 404 });
    await prisma.shotEquipmentRef.delete({ where: { id: assignmentId } });
    return NextResponse.json({ success: true });
  } catch (error) { logError({ route: "DELETE /api/production/shotlists/[id]/shots/[shotId]/equipment" }, error); return NextResponse.json({ error: "Internal server error" }, { status: 500 }); }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
export const DELETE = withTenantRoute(DELETEInner);

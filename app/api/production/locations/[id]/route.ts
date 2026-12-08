import { LocationStatus, Prisma, ReferenceOrigin } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

const include = { photos: { orderBy: { sortOrder: "asc" as const } }, agreements: { orderBy: { createdAt: "desc" as const } }, projectLocations: { include: { project: { select: { id: true, name: true, status: true } } } } };
function shape<T extends { dayRateCents: number | null }>(row: T) { return { ...row, dailyRate: row.dayRateCents == null ? null : row.dayRateCents / 100 }; }
async function GET_inner(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth;
  try { const row = await prisma.location.findFirst({ where: { id: (await params).id }, include }); return row ? NextResponse.json(shape(row)) : NextResponse.json({ error: "Not found" }, { status: 404 }); }
  catch (error) { logError({ route: "GET /api/production/locations/[id]" }, error); return NextResponse.json({ error: "Internal server error" }, { status: 500 }); }
}
async function PATCH_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth;
  try {
    const id = (await params).id; const existing = await prisma.location.findFirst({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (existing.origin === ReferenceOrigin.BASELINE_SEED) return NextResponse.json({ error: "Shared baseline locations cannot be edited. Create a workspace override." }, { status: 409 });
    const body = (await request.json()) as Record<string, unknown>; const data: Prisma.LocationUpdateInput = {};
    if ("name" in body) { const name = text(body.name); if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 }); data.name = name; }
    if ("address" in body) data.address = text(body.address);
    if ("city" in body) data.city = text(body.city);
    if ("state" in body) data.state = text(body.state);
    if ("zip" in body) data.zip = text(body.zip);
    if ("gps" in body) data.gps = text(body.gps);
    if ("region" in body) data.region = text(body.region);
    if ("description" in body) data.description = text(body.description);
    if ("contactName" in body) data.contactName = text(body.contactName);
    if ("contactPhone" in body) data.contactPhone = text(body.contactPhone);
    if ("contactEmail" in body) data.contactEmail = text(body.contactEmail);
    if ("amenities" in body) data.amenities = body.amenities == null ? Prisma.JsonNull : body.amenities as Prisma.InputJsonValue;
    if ("notes" in body) data.notes = text(body.notes);
    if ("source" in body) data.source = text(body.source);
    if ("sourceUrl" in body) data.sourceUrl = text(body.sourceUrl);
    if (typeof body.status === "string" && Object.values(LocationStatus).includes(body.status as LocationStatus)) data.status = body.status as LocationStatus;
    if ("dailyRate" in body) { const n = body.dailyRate == null ? null : Number(body.dailyRate); if (n != null && (!Number.isFinite(n) || n < 0)) return NextResponse.json({ error: "Invalid daily rate" }, { status: 400 }); data.dayRateCents = n == null ? null : Math.round(n * 100); }
    return NextResponse.json(shape(await prisma.location.update({ where: { id }, data, include })));
  } catch (error) { logError({ route: "PATCH /api/production/locations/[id]" }, error); return NextResponse.json({ error: "Internal server error" }, { status: 500 }); }
}
async function DELETE_inner(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth;
  try { const id = (await params).id; const row = await prisma.location.findFirst({ where: { id } }); if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 }); if (row.origin === ReferenceOrigin.BASELINE_SEED) return NextResponse.json({ error: "Shared baseline locations cannot be archived" }, { status: 409 }); await prisma.location.update({ where: { id }, data: { status: LocationStatus.ARCHIVED, isEnabled: false } }); return NextResponse.json({ success: true }); }
  catch (error) { logError({ route: "DELETE /api/production/locations/[id]" }, error); return NextResponse.json({ error: "Internal server error" }, { status: 500 }); }
}
function text(value: unknown) { return typeof value === "string" && value.trim() ? value.trim() : null; }
export const GET = withTenantRoute(GET_inner); export const PATCH = withTenantRoute(PATCH_inner); export const DELETE = withTenantRoute(DELETE_inner);

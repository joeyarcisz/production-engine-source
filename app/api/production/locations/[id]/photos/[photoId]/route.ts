import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
async function DELETE_inner(_request: Request, { params }: { params: Promise<{ id: string; photoId: string }> }) { const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth; const { id, photoId } = await params; const photo = await prisma.locationPhoto.findFirst({ where: { id: photoId, locationId: id } }); if (!photo) return NextResponse.json({ error: "Not found" }, { status: 404 }); await prisma.locationPhoto.delete({ where: { id: photoId } }); return NextResponse.json({ success: true }); }
export const DELETE = withTenantRoute(DELETE_inner);

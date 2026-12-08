import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
async function POST_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth;
  const id = (await params).id; if (!await prisma.location.findFirst({ where: { id } })) return NextResponse.json({ error: "Location not found" }, { status: 404 });
  const body = (await request.json()) as Record<string, unknown>; const url = typeof body.url === "string" ? body.url.trim() : "";
  if (!url) return NextResponse.json({ error: "URL is required" }, { status: 400 });
  return NextResponse.json(await prisma.locationPhoto.create({ data: { tenantId: auth.tenantId, locationId: id, url, caption: typeof body.caption === "string" ? body.caption.trim() || null : null, sortOrder: Number.isInteger(body.sortOrder) ? body.sortOrder as number : 0 } }), { status: 201 });
}
export const POST = withTenantRoute(POST_inner);

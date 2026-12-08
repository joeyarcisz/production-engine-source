import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { networkResourceSchema } from "../schema";
import { zodMessage } from "@/lib/zod-message";

function nullIfEmpty(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed.length ? trimmed : null;
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const parsed = networkResourceSchema.partial().strict().safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  }
  const { id } = await params;
  const existing = await prisma.networkResource.findFirst({
    where: { id, deletedAt: null },
    select: { id: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "Network resource not found" }, { status: 404 });
  }
  const d = parsed.data;
  const resource = await prisma.networkResource.update({
    where: { id },
    data: {
      ...(d.name !== undefined ? { name: d.name } : {}),
      ...(d.category !== undefined ? { category: d.category } : {}),
      ...(d.specialties !== undefined ? { specialties: nullIfEmpty(d.specialties) } : {}),
      ...(d.description !== undefined ? { description: nullIfEmpty(d.description) } : {}),
      ...(d.metroArea !== undefined ? { metroArea: nullIfEmpty(d.metroArea) } : {}),
      ...(d.city !== undefined ? { city: nullIfEmpty(d.city) } : {}),
      ...(d.state !== undefined ? { state: nullIfEmpty(d.state) } : {}),
      ...(d.tier !== undefined ? { tier: nullIfEmpty(d.tier) } : {}),
      ...(d.contactName !== undefined ? { contactName: nullIfEmpty(d.contactName) } : {}),
      ...(d.contactEmail !== undefined ? { contactEmail: nullIfEmpty(d.contactEmail) } : {}),
      ...(d.contactPhone !== undefined ? { contactPhone: nullIfEmpty(d.contactPhone) } : {}),
      ...(d.website !== undefined ? { website: nullIfEmpty(d.website) } : {}),
      ...(d.notes !== undefined ? { notes: nullIfEmpty(d.notes) } : {}),
      ...(d.source !== undefined ? { source: nullIfEmpty(d.source) } : {}),
      // Explicit null clears the rate; absent leaves it alone. Same
      // undefined-means-untouched rule every field above follows.
      ...(d.dayRateCents !== undefined ? { dayRateCents: d.dayRateCents } : {}),
    },
  });
  return NextResponse.json({ resource });
}

async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const existing = await prisma.networkResource.findFirst({
    where: { id, deletedAt: null },
    select: { id: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "Network resource not found" }, { status: 404 });
  }
  await prisma.networkResource.update({
    where: { id },
    data: { deletedAt: new Date() },
  });
  return NextResponse.json({ success: true });
}

export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);

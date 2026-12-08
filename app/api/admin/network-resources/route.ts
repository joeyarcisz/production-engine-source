import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { networkResourceSchema } from "@/app/api/admin/network-resources/schema";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";

function nullIfEmpty(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed.length ? trimmed : null;
}

async function GETInner(request: Request) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();
  const category = searchParams.get("category")?.trim();
  const where: Prisma.NetworkResourceWhereInput = { deletedAt: null };
  if (category) where.category = category;
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { specialties: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
      { metroArea: { contains: q, mode: "insensitive" } },
    ];
  }
  if (q && jevSearchEnabled()) {
    const candidates = await prisma.networkResource.findMany({
      where: { ...where, OR: undefined }, select: { id: true, name: true, description: true, specialties: true, metroArea: true },
      orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES,
    });
    const ids = await semanticSearchIds(q!, candidates.map(row => ({ id: row.id, title: row.name, description: [row.description, row.specialties, row.metroArea].filter(Boolean).join(" ") })));
    where.OR = [...(where.OR ?? []), { id: { in: ids } }];
  }
  const resources = await prisma.networkResource.findMany({
    where,
    orderBy: [{ category: "asc" }, { name: "asc" }],
    take: 1000,
  });
  return NextResponse.json({ resources });
}

async function POSTInner(request: Request) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const parsed = networkResourceSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  }
  const d = parsed.data;
  const resource = await prisma.networkResource.create({
    data: {
      tenantId: auth.tenantId,
      name: d.name,
      category: d.category,
      specialties: nullIfEmpty(d.specialties),
      description: nullIfEmpty(d.description),
      metroArea: nullIfEmpty(d.metroArea),
      city: nullIfEmpty(d.city),
      state: nullIfEmpty(d.state),
      tier: nullIfEmpty(d.tier),
      contactName: nullIfEmpty(d.contactName),
      contactEmail: nullIfEmpty(d.contactEmail),
      contactPhone: nullIfEmpty(d.contactPhone),
      website: nullIfEmpty(d.website),
      notes: nullIfEmpty(d.notes),
      source: nullIfEmpty(d.source) || "admin",
      dayRateCents: d.dayRateCents ?? null,
    },
  });
  return NextResponse.json({ resource }, { status: 201 });
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);

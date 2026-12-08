import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { dollarsToCents } from "@/lib/gear-inventory";
import { zodMessage } from "@/lib/zod-message";

const input = z
  .object({
    name: z.string().trim().min(1).max(200),
    category: z.string().trim().max(200).nullable().optional(),
    sku: z.string().trim().max(200).nullable().optional(),
    description: z.string().trim().max(20000).nullable().optional(),
    ownerNotes: z.string().trim().max(20000).nullable().optional(),
    dailyRate: z
      .union([z.number(), z.string()])
      .nullable()
      .optional(),
    replacementValue: z
      .union([z.number(), z.string()])
      .nullable()
      .optional(),
    quantity: z.number().int().positive().default(1),
    active: z.boolean().default(true),
  })
  .strict();

async function GETInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const search = new URL(request.url).searchParams;
  const where: Prisma.GearItemWhereInput = {};
  if (search.get("active") !== "all") {
    where.active = search.get("active") !== "false";
  }
  const term = search.get("search")?.trim();
  if (term) {
    where.OR = [
      { name: { contains: term, mode: "insensitive" } },
      { sku: { contains: term, mode: "insensitive" } },
      { description: { contains: term, mode: "insensitive" } },
    ];
  }
  if (term && jevSearchEnabled()) {
    const candidates = await prisma.gearItem.findMany({
      where: { ...where, OR: undefined }, select: { id: true, name: true, description: true },
      orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES,
    });
    const ids = await semanticSearchIds(term!, candidates.map(row => ({ id: row.id, title: row.name, description: row.description ?? "" })));
    where.OR = [...(where.OR ?? []), { id: { in: ids } }];
  }
  const items = await prisma.gearItem.findMany({
    where,
    orderBy: { name: "asc" },
  });
  return NextResponse.json({ items });
}

async function POSTInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error, "Invalid item") },
      { status: 400 },
    );
  }
  const data = parsed.data;

  try {
    const item = await prisma.gearItem.create({
      data: {
        tenantId: auth.tenantId,
        name: data.name,
        category: data.category || null,
        sku: data.sku || null,
        description: data.description || null,
        ownerNotes: data.ownerNotes || null,
        dailyRateCents: dollarsToCents(data.dailyRate),
        replacementValueCents: dollarsToCents(data.replacementValue),
        quantity: data.quantity,
        active: data.active,
      },
    });
    return NextResponse.json({ item }, { status: 201 });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "That SKU is already in use" },
        { status: 409 },
      );
    }
    throw error;
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);

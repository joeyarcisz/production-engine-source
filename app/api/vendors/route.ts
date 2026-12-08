import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { prisma } from "@/lib/prisma";
import { baselineEnabledFor, resolveHybrid } from "@/lib/reference-data";
import { z } from "zod";
import { zodMessage } from "@/lib/zod-message";

const CreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().max(100).nullable().optional(),
  categoryId: z.string().min(1).nullable().optional(),
  contactName: z.string().trim().max(200).nullable().optional(),
  email: z.string().email().nullable().optional(),
  phone: z.string().trim().max(50).nullable().optional(),
  website: z.string().url().nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  city: z.string().trim().max(200).nullable().optional(),
  hours: z.string().trim().max(500).nullable().optional(),
  notes: z.string().trim().max(10000).nullable().optional(),
  preferred: z.boolean().optional(),
});

const MAX_TAKE = 200;

async function GET_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const requestedTake = Number.parseInt(url.searchParams.get("take") ?? "", 10);
  const take = Number.isFinite(requestedTake)
    ? Math.min(Math.max(requestedTake, 1), MAX_TAKE)
    : MAX_TAKE;

  let semanticIds: string[] = [];
  if (q && jevSearchEnabled()) {
    const candidates = await resolveHybrid(() => prisma.vendor.findMany({
      select: { id: true, baselineKey: true, name: true, category: true, city: true, state: true, serviceLanePrimary: true },
      orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES,
    }), { baselineEnabled: await baselineEnabledFor("vendors") });
    semanticIds = await semanticSearchIds(q, candidates.map(row => ({ id: row.id, title: row.name, description: [row.category, row.city, row.state, row.serviceLanePrimary].filter(Boolean).join(" ") })));
  }

  // resolveHybrid keeps the tenant/baseline seam this route has always read
  // through: the closure runs once per scope, so `take` is per scope and the
  // shadow merge still drops a baseline row a tenant has overridden. The
  // baseline is disabled today (baselineEnabledFor returns false), which makes
  // this a straight pass-through until a curated corpus is turned on.
  const vendors = await resolveHybrid(
    () =>
      prisma.vendor.findMany({
        where: q
          ? {
              OR: [
                { id: { in: semanticIds } },
                { name: { contains: q, mode: "insensitive" } },
                { category: { contains: q, mode: "insensitive" } },
                { city: { contains: q, mode: "insensitive" } },
                { state: { equals: q.toUpperCase() } },
                { serviceLanePrimary: { contains: q, mode: "insensitive" } },
                { aliases: { has: q } },
                { aliases: { has: q.toLowerCase() } },
              ],
            }
          : {},
        include: {
          vendorCategory: { select: { id: true, name: true, slug: true } },
        },
        orderBy: [
          { preferred: "desc" },
          { rankingScore: { sort: "desc", nulls: "last" } },
          { name: "asc" },
        ],
        take,
      }),
    { baselineEnabled: await baselineEnabledFor("vendors") },
  );

  return NextResponse.json(
    vendors.map(({ vendorCategory, ...vendor }) => ({
      ...vendor,
      categoryRef: vendorCategory,
    })),
  );
}

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = CreateSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  }
  if (parsed.data.categoryId) {
    const category = await prisma.vendorCategory.findFirst({
      where: { id: parsed.data.categoryId },
      select: { id: true, name: true },
    });
    if (!category) {
      return NextResponse.json(
        { error: "Vendor category not found" },
        { status: 404 },
      );
    }
  }
  const vendor = await prisma.vendor.create({
    data: {
      tenantId: auth.tenantId,
      ...parsed.data,
      preferred: parsed.data.preferred ?? false,
    },
  });
  return NextResponse.json(vendor, { status: 201 });
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

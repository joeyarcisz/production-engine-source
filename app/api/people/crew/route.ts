import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { dollarsToCents } from "@/lib/money-fields";
import { requireTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { crewWriteSchema, formatZodError } from "@/lib/validations";
import { withCrewRateAliases } from "@/lib/crew-rate-aliases";

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const role = searchParams.get("role");
    const search = searchParams.get("search");

    // Soft-deleted crew must not leak into list APIs. Pre-fix this endpoint
    // returned tombstones, which surfaced through CrewInvoiceList and any
    // other consumer of GET /api/people/crew.
    const where: Prisma.CrewMemberWhereInput = { deletedAt: null };
    if (role) {
      where.role = role;
    }
    if (search) {
      const q = search.trim();
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { notes: { contains: q, mode: "insensitive" } },
      ];
    }

  if (search?.trim() && jevSearchEnabled()) {
    const candidates = await prisma.crewMember.findMany({
      where: { ...where, OR: undefined }, select: { id: true, name: true, role: true, headlinePosition: true, city: true },
      orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES,
    });
    const ids = await semanticSearchIds(search.trim(), candidates.map(row => ({ id: row.id, title: row.name, description: [row.role, row.headlinePosition, row.city].filter(Boolean).join(" ") })));
    where.OR = [...(where.OR ?? []), { id: { in: ids } }];
  }
    const crew = await prisma.crewMember.findMany({
      where,
      orderBy: { name: "asc" },
    });

    return NextResponse.json(crew.map(withCrewRateAliases));
  } catch (error) {
    logError({ route: "GET /api/people/crew" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const parsed = crewWriteSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodError(parsed.error) },
        { status: 400 },
      );
    }
    const body = parsed.data;

    if (!body.name || !body.name.trim()) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }
    if (!body.role || !body.role.trim()) {
      return NextResponse.json({ error: "Role is required" }, { status: 400 });
    }

    const crewMember = await prisma.crewMember.create({
      data: {
        // Stamped by the scoped client too; explicit for the strict type
        // (the donor schema's default-tenant made it optional there).
        tenantId: requireTenant().tenantId,
        name: body.name.trim(),
        email: body.email ? body.email.trim() : null,
        phone: body.phone ? body.phone.trim() : null,
        role: body.role.trim(),
        // PE seam (C2): the form sends dollars; cents at the boundary.
        dayRateCents: dollarsToCents(body.dayRate ?? null),
        kitFeeCents: dollarsToCents(body.kitFee ?? null),
        notes: body.notes?.trim() || null,
        city: body.city?.trim() || null,
        state: body.state?.trim() || null,
        website: body.website?.trim() || null,
        instagram: body.instagram?.trim() || null,
        imdb: body.imdb?.trim() || null,
        w9OnFile: body.w9OnFile ?? false,
        taxClassification: body.taxClassification ?? null,
        ndaOnFile: body.ndaOnFile ?? false,
        rating: body.rating ?? null,
        tags: body.tags?.trim() || null,
        metroArea: body.metroArea?.trim() || null,
        canonicalDepartment: body.canonicalDepartment?.trim() || null,
        priorityTier: body.priorityTier ?? null,
      },
    });

    await logActivity({
      type: "created",
      description: `Crew member created: ${crewMember.name} (${crewMember.role})`,
      crewMemberId: crewMember.id,
    });

    return NextResponse.json(crewMember, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    // Audit 2026-05-18 P1-10: email column is unique. Surface a clean 409
    // instead of leaking the Prisma error through as a 500.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "Email already on file." },
        { status: 409 },
      );
    }
    logError({ route: "POST /api/people/crew" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

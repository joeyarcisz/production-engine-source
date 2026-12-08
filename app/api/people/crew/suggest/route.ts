import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import type { Prisma } from "@prisma/client";

/**
 * GET /api/people/crew/suggest
 *
 * Returns ranked crew suggestions for a scope-wizard line item or booking
 * context. Query params:
 *   role: exact booking role to match (e.g. "Director of Photography")
 *   department: canonical department substring ("Camera", "Grip & Electric", ...)
 *   metro: metro area substring ("DFW", "Austin", "Houston", ...)
 *   productionType: free-text for Notes scan
 *   minTier: "A" | "B" | "C" (default "B")
 *   limit: 1..50 (default 10)
 *
 * Ranks by: direct-contact first, then tier (A > B > C), then recency of
 * verification, then alphabetical. Returns lean projection, the booking UI
 * just needs name, contact, tier, rate band.
 */
async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const role = searchParams.get("role")?.trim() || undefined;
    const department = searchParams.get("department")?.trim() || undefined;
    const metro = searchParams.get("metro")?.trim() || undefined;
    const productionType = searchParams.get("productionType")?.trim() || undefined;
    const minTier = (searchParams.get("minTier") || "B").toUpperCase();
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "10", 10)));

    const tierWhitelist =
      minTier === "A" ? ["A"] : minTier === "C" ? ["A", "B", "C"] : ["A", "B"];

    const where: Prisma.CrewMemberWhereInput = {
      deletedAt: null,
      priorityTier: { in: tierWhitelist },
    };
    if (role) {
      // Match by booking role OR richer headline position
      where.OR = [
        { role: { equals: role, mode: "insensitive" } },
        { headlinePosition: { contains: role, mode: "insensitive" } },
      ];
    }
    if (department) {
      where.canonicalDepartment = { contains: department, mode: "insensitive" };
    }
    if (metro) {
      where.metroArea = { contains: metro, mode: "insensitive" };
    }
    if (productionType) {
      // Free-text scan in notes (where Production Types are persisted by the importer)
      where.notes = { contains: productionType, mode: "insensitive" };
    }

    // Over-fetch so we can rank by direct-contact, then trim.
    const candidates = await prisma.crewMember.findMany({
      where,
      orderBy: [
        { priorityTier: "asc" },
        { lastVerifiedAt: "desc" },
        { name: "asc" },
      ],
      take: limit * 3,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        headlinePosition: true,
        metroArea: true,
        canonicalDepartment: true,
        priorityTier: true,
        validationTier: true,
        dayRateLowCents: true,
        dayRateHighCents: true,
        website: true,
        lastVerifiedAt: true,
      },
    });

    // Rank direct-contact rows first, then tier, then alphabetically.
    const hasDirect = (c: (typeof candidates)[number]) => !!(c.email || c.phone);
    const ranked = [...candidates]
      .sort((a, b) => {
        const aDirect = hasDirect(a);
        const bDirect = hasDirect(b);
        if (aDirect !== bDirect) return aDirect ? -1 : 1;
        const tier = (a.priorityTier || "Z").localeCompare(b.priorityTier || "Z");
        if (tier !== 0) return tier;
        return a.name.localeCompare(b.name);
      })
      .slice(0, limit);

    return NextResponse.json({
      count: ranked.length,
      filter: { role, department, metro, productionType, minTier, limit },
      results: ranked,
    });
  } catch (error) {
    logError({ route: "GET /api/people/crew/suggest" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);

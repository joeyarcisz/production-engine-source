import { withTenantRoute } from "@/lib/route-tenant";
/**
 * GET  /api/production/seasons: list seasons (tenant-scoped)
 * POST /api/production/seasons: create a season
 *
 * Showrunner build (Spira partnership). Season sits one level above
 * Project; episodes get tagged with seasonId + seasonUnitKind.
 *
 * Auto-scoped by tenantId via the Prisma extension when admin session is
 * present (see lib/prisma.ts + lib/admin-auth.ts).
 */
import { NextResponse } from "next/server";
import { requireAdminUser, assertRelationTenants } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";

async function GET_inner() {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const seasons = await prisma.season.findMany({
      orderBy: [{ showName: "asc" }, { seasonNumber: "desc" }],
      include: {
        _count: { select: { projects: true } },
        contact: { select: { id: true, name: true, company: true } },
        hostContact: { select: { id: true, name: true } },
      },
    });
    return NextResponse.json(seasons);
  } catch (error) {
    logError({ route: "GET /api/production/seasons" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const body = await request.json();
    if (!body.showName || typeof body.showName !== "string" || !body.showName.trim()) {
      return NextResponse.json({ error: "showName is required" }, { status: 400 });
    }

    const seasonNumber = Number.isInteger(body.seasonNumber) ? body.seasonNumber : 1;

    // Tenant context already set by requireAdminUser. The extension stamps
    // tenantId on create automatically, we don't need to pass it.
    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach `data:` (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenants([
      [prisma.contact, body.contactId],
      [prisma.contact, body.hostContactId],
    ]);
    if (deniedRelation) return deniedRelation;

    const season = await prisma.season.create({
      data: {
        tenantId: user.tenantId,
        showName: body.showName.trim(),
        seasonNumber,
        clientName: body.clientName?.trim() || null,
        agencyName: body.agencyName?.trim() || null,
        contactId: body.contactId || null,
        clientFacingBudgetCents:
          body.clientFacingBudgetCents != null
            ? Number(body.clientFacingBudgetCents)
            : null,
        // PE seam (C2): donor Float fraction (0.0-1.0) stored as basis points.
        agencyFeeBps:
          body.agencyFeePercent != null
            ? Math.round(Number(body.agencyFeePercent) * 10_000)
            : null,
        internalBudgetCents:
          body.internalBudgetCents != null
            ? Number(body.internalBudgetCents)
            : null,
        // PE seam (C2): donor Float fraction (0.0-1.0) stored as basis points.
        contingencyBps:
          body.contingencyPercent != null
            ? Math.round(Number(body.contingencyPercent) * 10_000)
            : null,
        hostContactId: body.hostContactId || null,
        hostFeeCents:
          body.hostFeeCents != null ? Number(body.hostFeeCents) : null,
        hostFeePerEpisodeCents:
          body.hostFeePerEpisodeCents != null
            ? Number(body.hostFeePerEpisodeCents)
            : null,
        startDate: body.startDate ? new Date(body.startDate) : null,
        endDate: body.endDate ? new Date(body.endDate) : null,
        notes: body.notes?.trim() || null,
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Season created: ${season.showName} S${season.seasonNumber}`,
        contactId: season.contactId ?? undefined,
        tenantId: user.tenantId,
      });
    } catch (e) {
      logError({ route: "POST /api/production/seasons (activity)" }, e);
    }

    return NextResponse.json(season, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/seasons" }, error);
    return NextResponse.json(
      { error: "Failed to create season" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

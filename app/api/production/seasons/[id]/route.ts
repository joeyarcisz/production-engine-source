import { withTenantRoute } from "@/lib/route-tenant";
/**
 * GET    /api/production/seasons/[id]: full detail + computed top-sheet rollup
 * PATCH  /api/production/seasons/[id]: update scalar fields
 * DELETE /api/production/seasons/[id]: hard delete (Projects keep, just
 *                                        unlinked via onDelete: SetNull)
 *
 * Showrunner build. The GET endpoint is the heart of the Season page
 * runs `computeSeasonRollup()` from lib/season-budget.ts against the
 * verified-math contract that came out of Jeremy's Excel.
 */
import { NextResponse } from "next/server";
import { requireAdminUser, assertRelationTenants } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { lineGrandTotalCents } from "@/lib/budget-utils";
import {
  computeSeasonRollup,
  type SeasonUnitInput,
  type SeasonUnitKind,
} from "@/lib/season-budget";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const season = await prisma.season.findFirst({
      where: { id },
      include: {
        contact: { select: { id: true, name: true, company: true } },
        hostContact: { select: { id: true, name: true, email: true } },
        projects: {
          where: { deletedAt: null },
          orderBy: [{ seasonUnitLabel: "asc" }, { startDate: "asc" }],
          include: {
            productionBudgets: {
              orderBy: { updatedAt: "desc" },
              take: 1,
              include: {
                lineItems: { orderBy: { sortOrder: "asc" } },
              },
            },
          },
        },
      },
    });

    if (!season) {
      return NextResponse.json({ error: "Season not found" }, { status: 404 });
    }

    // Tenant ownership guard: prisma.season.findFirst is NOT scoped by the
    // tenant extension (documented carve-out in lib/prisma.ts), so a tenant-A
    // admin could otherwise read a tenant-B season by id. 404 (not 403) to
    // avoid leaking that the id exists.
    if (season.tenantId !== auth.tenantId) {
      return NextResponse.json({ error: "Season not found" }, { status: 404 });
    }

    // Per-project: derive budget total + actuals from BudgetLineItem rows.
    // Episodes without a budget yet show null actuals; the calculator
    // handles that gracefully.
    const units: SeasonUnitInput[] = season.projects.map((p) => {
      const lineItems = p.productionBudgets[0]?.lineItems ?? [];
      const budgetCents =
        lineItems.length > 0
          ? lineItems.reduce((sum, line) => sum + lineGrandTotalCents(line), 0)
          : null;
      const actualsCents =
        lineItems.length > 0 && lineItems.some((line) => line.actualCents !== null)
          ? lineItems.reduce((sum, line) => sum + (line.actualCents ?? 0), 0)
          : null;

      return {
        kind: (p.seasonUnitKind ?? "episode") as SeasonUnitKind,
        // PE seam: donor Project.title is Project.name here (module 3).
        label: p.seasonUnitLabel ?? p.name,
        budgetCents,
        actualsCents,
      };
    });

    const rollup = computeSeasonRollup(units);
    const projects = season.projects.map(({ productionBudgets, ...project }) => ({
      ...project,
      budget: productionBudgets[0] ?? null,
    }));

    return NextResponse.json({ ...season, projects, rollup });
  } catch (error) {
    logError({ route: "GET /api/production/seasons/[id]" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;

    // Tenant ownership guard: findUnique is NOT scoped by the tenant
    // extension (carve-out in lib/prisma.ts), and a bare season.update would
    // edit any tenant's season by id. Load first, verify ownership, then
    // update. 404 (not 403) to avoid leaking that the id exists.
    const existing = await prisma.season.findFirst({
      where: { id },
      select: { tenantId: true },
    });
    if (!existing || existing.tenantId !== auth.tenantId) {
      return NextResponse.json({ error: "Season not found" }, { status: 404 });
    }

    const body = await request.json();

    // Build update object explicitly: don't trust body keys.
    const data: Record<string, unknown> = {};
    if (body.showName !== undefined) data.showName = String(body.showName).trim();
    if (body.seasonNumber !== undefined) data.seasonNumber = Number(body.seasonNumber);
    if (body.clientName !== undefined) data.clientName = body.clientName?.trim() || null;
    if (body.agencyName !== undefined) data.agencyName = body.agencyName?.trim() || null;
    if (body.contactId !== undefined) data.contactId = body.contactId || null;
    if (body.clientFacingBudgetCents !== undefined)
      data.clientFacingBudgetCents =
        body.clientFacingBudgetCents != null
          ? Number(body.clientFacingBudgetCents)
          : null;
    // PE seam (C2): donor Float fraction (0.0-1.0) stored as basis points.
    if (body.agencyFeePercent !== undefined)
      data.agencyFeeBps =
        body.agencyFeePercent != null
          ? Math.round(Number(body.agencyFeePercent) * 10_000)
          : null;
    if (body.internalBudgetCents !== undefined)
      data.internalBudgetCents =
        body.internalBudgetCents != null
          ? Number(body.internalBudgetCents)
          : null;
    // PE seam (C2): donor Float fraction (0.0-1.0) stored as basis points.
    if (body.contingencyPercent !== undefined)
      data.contingencyBps =
        body.contingencyPercent != null
          ? Math.round(Number(body.contingencyPercent) * 10_000)
          : null;
    if (body.hostContactId !== undefined) data.hostContactId = body.hostContactId || null;
    if (body.hostFeeCents !== undefined)
      data.hostFeeCents = body.hostFeeCents != null ? Number(body.hostFeeCents) : null;
    if (body.hostFeePerEpisodeCents !== undefined)
      data.hostFeePerEpisodeCents =
        body.hostFeePerEpisodeCents != null
          ? Number(body.hostFeePerEpisodeCents)
          : null;
    if (body.status !== undefined) data.status = body.status;
    if (body.startDate !== undefined)
      data.startDate = body.startDate ? new Date(body.startDate) : null;
    if (body.endDate !== undefined)
      data.endDate = body.endDate ? new Date(body.endDate) : null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenants([
      [prisma.contact, body.contactId || null],
      [prisma.contact, body.hostContactId || null],
    ]);
    if (deniedRelation) return deniedRelation;

    const season = await prisma.season.update({ where: { id }, data });
    return NextResponse.json(season);
  } catch (error) {
    logError({ route: "PATCH /api/production/seasons/[id]" }, error);
    return NextResponse.json(
      { error: "Failed to update season" },
      { status: 500 },
    );
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;

    // Tenant ownership guard: findUnique is NOT scoped by the tenant
    // extension (carve-out in lib/prisma.ts), so a bare season.delete would
    // let a tenant-A admin delete a tenant-B season by id. Load first, verify
    // ownership, then delete. 404 to avoid leaking that the id exists.
    const existing = await prisma.season.findFirst({
      where: { id },
      select: { tenantId: true },
    });
    if (!existing || existing.tenantId !== auth.tenantId) {
      return NextResponse.json({ error: "Season not found" }, { status: 404 });
    }

    await prisma.season.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/seasons/[id]" }, error);
    return NextResponse.json(
      { error: "Failed to delete season" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);

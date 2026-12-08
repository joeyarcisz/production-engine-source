import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDateInputSchema } from "@/lib/admin-date-input";
import { authorizeRequest, assertRelationTenants } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";

const CreateSchema = z.object({
  fromLocationId: z.string().trim().min(1).nullable().optional(),
  toLocationId: z.string().trim().min(1).nullable().optional(),
  finishedAt: adminDateInputSchema.optional(),
  arrivedAt: adminDateInputSchema.optional(),
  restartedAt: adminDateInputSchema.optional(),
  notes: z.string().optional(),
});

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const dpr = await prisma.dailyProductionReport.findFirst({
      where: { id },
      select: { id: true, tenantId: true, projectId: true, status: true },
    });
    if (!dpr) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (dpr.status === "wrapped") {
      return NextResponse.json(
        { error: "Cannot modify a wrapped DPR" },
        { status: 409 },
      );
    }

    const closedError = await refuseIfProjectClosed(
      dpr.projectId,
      "log a company move",
    );
    if (closedError) return closedError;

    const body = CreateSchema.parse(await request.json());
    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    //
    // Ownership resolves BEFORE the project-link check below. Run the other way
    // round, a location id from another workspace came back as "Locations must
    // be linked to this project", which is a statement about a row the caller
    // is not allowed to know exists, and it reads as a fixable setup mistake.
    const deniedRelation = await assertRelationTenants([
      [prisma.location, body.fromLocationId ?? null],
      [prisma.location, body.toLocationId ?? null],
    ]);
    if (deniedRelation) return deniedRelation;

    const locationIds = [body.fromLocationId, body.toLocationId].filter(
      (value): value is string => Boolean(value),
    );
    if (
      locationIds.length &&
      (await prisma.projectLocation.count({
        where: { projectId: dpr.projectId, locationId: { in: locationIds } },
      })) !== new Set(locationIds).size
    ) {
      return NextResponse.json(
        { error: "Locations must be linked to this project" },
        { status: 409 },
      );
    }

    const move = await prisma.companyMove.create({
      data: {
        // tenantId stamped from the parent DPR (extension re-stamps as
        // defense-in-depth).
        tenantId: dpr.tenantId,
        dprId: id,
        fromLocationId: body.fromLocationId ?? null,
        toLocationId: body.toLocationId ?? null,
        finishedAt: body.finishedAt ? new Date(body.finishedAt) : null,
        arrivedAt: body.arrivedAt ? new Date(body.arrivedAt) : null,
        restartedAt: body.restartedAt ? new Date(body.restartedAt) : null,
        notes: body.notes ?? null,
      },
    });

    try {
      await logActivity({
        type: "created",
        description: "Logged company move on DPR",
        projectId: dpr.projectId,
        metadata: { action: "create_company_move", dprId: id, moveId: move.id },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/shoot/dprs/[id]/company-moves (activity)" },
        actErr,
      );
    }

    return NextResponse.json(move, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/shoot/dprs/[id]/company-moves" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GET_inner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const dpr = await prisma.dailyProductionReport.findFirst({
      where: { id },
      select: { id: true },
    });
    if (!dpr) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const moves = await prisma.companyMove.findMany({
      where: { dprId: id },
      include: { fromLocation: true, toLocation: true },
      orderBy: { createdAt: "asc" },
    });
    return NextResponse.json(moves);
  } catch (error) {
    logError({ route: "GET /api/shoot/dprs/[id]/company-moves" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
export const GET = withTenantRoute(GET_inner);

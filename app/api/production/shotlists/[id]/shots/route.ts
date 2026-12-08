import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { prepareShotCreateData } from "@/lib/shot-list-shot-write";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const shots = await prisma.shot.findMany({
      where: { shotListId: id },
      include: {
        location: true,
        equipmentRefs: { include: { projectEquipment: true } },
      },
      orderBy: { sortOrder: "asc" },
    });

    return NextResponse.json(shots);
  } catch (error) {
    logError({ route: "GET /api/production/shotlists/[id]/shots" }, error);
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
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();

    // Batch reorder: { reorder: [{id: string, sortOrder: number}] }
    if (Array.isArray(body.reorder)) {
      const shotList = await prisma.shotList.findFirst({
        where: { id },
        select: { projectId: true },
      });
      if (!shotList) {
        return NextResponse.json({ error: "Shot list not found" }, { status: 404 });
      }
      const closedError = await refuseIfProjectClosed(shotList.projectId, "reorder shots");
      if (closedError) return closedError;

      const updates = body.reorder as { id: string; sortOrder: number }[];
      // PE seam: by-id updates are NOT auto-scoped; verify every shot id
      // resolves inside this tenant + list before mutating any of them.
      const owned = await prisma.shot.findMany({
        where: { id: { in: updates.map((u) => u.id) }, shotListId: id },
        select: { id: true },
      });
      if (owned.length !== updates.length) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }
      await prisma.$transaction(
        updates.map(({ id: shotId, sortOrder }) =>
          prisma.shot.update({
            where: { id: shotId, shotListId: id },
            data: { sortOrder },
          }),
        ),
      );
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 },
    );
  } catch (error) {
    logError({ route: "PATCH /api/production/shotlists/[id]/shots" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();

    const shotList = await prisma.shotList.findFirst({ where: { id } });
    if (!shotList) {
      return NextResponse.json(
        { error: "Shot list not found" },
        { status: 404 },
      );
    }

    const closedError = await refuseIfProjectClosed(shotList.projectId, "add a shot");
    if (closedError) return closedError;

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    // prepareShotCreateData (lib/shot-list-shot-write) copies body.locationId
    // straight into the create payload.
    const deniedRelation = await assertRelationTenant(
      prisma.location,
      typeof body.locationId === "string" ? body.locationId : null,
    );
    if (deniedRelation) return deniedRelation;

    const prepared = prepareShotCreateData(
      body,
      typeof body.locationId === "string" && body.locationId.trim()
        ? body.locationId.trim()
        : null,
    );
    if (!prepared.ok) {
      return NextResponse.json({ error: prepared.error }, { status: 400 });
    }
    if (
      prepared.data.locationId &&
      !(await prisma.projectLocation.findFirst({
        where: {
          projectId: shotList.projectId,
          locationId: prepared.data.locationId,
        },
        select: { id: true },
      }))
    ) {
      return NextResponse.json(
        { error: "Location must be linked to this project" },
        { status: 409 },
      );
    }

    // Determine next sort order if not provided
    let sortOrder = body.sortOrder != null ? Number(body.sortOrder) : undefined;
    if (sortOrder === undefined) {
      const lastShot = await prisma.shot.findFirst({
        where: { shotListId: id },
        orderBy: { sortOrder: "desc" },
      });
      sortOrder = (lastShot?.sortOrder ?? -1) + 1;
    }

    const shot = await prisma.shot.create({
      data: {
        tenantId: shotList.tenantId,
        shotListId: id,
        ...prepared.data,
        sortOrder,
      },
      include: {
        location: true,
        equipmentRefs: { include: { projectEquipment: true } },
      },
    });

    return NextResponse.json(shot, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/shotlists/[id]/shots" }, error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const POST = withTenantRoute(POST_inner);

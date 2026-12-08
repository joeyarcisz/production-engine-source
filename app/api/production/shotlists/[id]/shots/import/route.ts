import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenants } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { prepareShotCreateData } from "@/lib/shot-list-shot-write";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const MAX_IMPORT_SHOTS = 500;

function getRawShots(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object" && Array.isArray((value as { shots?: unknown }).shots)) {
    return (value as { shots: unknown[] }).shots;
  }
  return null;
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
    const rawShots = getRawShots(body);

    if (!rawShots) {
      return NextResponse.json({ error: "Shots array is required" }, { status: 400 });
    }
    if (rawShots.length === 0) {
      return NextResponse.json({ error: "At least one shot is required" }, { status: 400 });
    }
    if (rawShots.length > MAX_IMPORT_SHOTS) {
      return NextResponse.json(
        { error: `Cannot import more than ${MAX_IMPORT_SHOTS} shots at once` },
        { status: 400 },
      );
    }

    const preparedShots = rawShots.map((shot, index) => {
      const rawLocationId = (shot as { locationId?: unknown }).locationId;
      const prepared = prepareShotCreateData(
        shot,
        typeof rawLocationId === "string" && rawLocationId ? rawLocationId : null,
      );
      if (!prepared.ok) {
        return { ok: false as const, error: `Row ${index + 1}: ${prepared.error}` };
      }
      return prepared;
    });
    const invalidShot = preparedShots.find((shot) => !shot.ok);
    if (invalidShot && !invalidShot.ok) {
      return NextResponse.json({ error: invalidShot.error }, { status: 400 });
    }

    const shotList = await prisma.shotList.findFirst({ where: { id } });
    if (!shotList) {
      return NextResponse.json({ error: "Shot list not found" }, { status: 404 });
    }

    const closedError = await refuseIfProjectClosed(shotList.projectId, "import shots");
    if (closedError) return closedError;

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    // One scoped read per DISTINCT id, in parallel, so a large import does not
    // turn into a per-row query storm.
    const importedLocationIds = [
      ...new Set(
        rawShots
          .map((shot) => (shot as { locationId?: unknown }).locationId)
          .filter((value): value is string => typeof value === "string" && value !== ""),
      ),
    ];
    const deniedRelation = await assertRelationTenants(
      importedLocationIds.map((locationId) => [prisma.location, locationId] as const),
    );
    if (deniedRelation) return deniedRelation;

    const validShots = preparedShots.map((shot) => {
      if (!shot.ok) throw new Error("Invalid shot escaped validation");
      return shot.data;
    });

    const shots = await prisma.$transaction(async (tx) => {
      const lastShot = await tx.shot.findFirst({
        where: { shotListId: id },
        orderBy: { sortOrder: "desc" },
      });
      const startSortOrder = (lastShot?.sortOrder ?? -1) + 1;
      const created = [];

      for (const [index, shot] of validShots.entries()) {
        created.push(
          await tx.shot.create({
            data: {
              tenantId: shotList.tenantId,
              shotListId: id,
              ...shot,
              sortOrder: startSortOrder + index,
            },
          }),
        );
      }

      return created;
    });

    return NextResponse.json({ shots }, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/shotlists/[id]/shots/import" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

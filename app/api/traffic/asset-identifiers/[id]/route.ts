/**
 * One asset identifier: read, correct, remove.
 *
 * An Ad-ID or ISCI is a string a network hands back, typed in by hand. Until
 * this route existed the POST in ../route.ts was the only way to touch one, so
 * a transposed character was permanent and the only workaround was a second
 * row next to the wrong one.
 *
 * No delete guard, and that is a decision rather than an omission: nothing
 * holds a foreign key onto AssetIdentifier, and no derived calculation reads
 * it. See lib/traffic-guards.ts UNGUARDED_TRAFFIC_DELETES.
 *
 * Re-parenting is deliberately absent. `deliverableId` is not in the PATCH
 * schema, so no client-supplied relation FK reaches a Prisma `data:` here and
 * the write needs no tenant pre-flight. Moving an identifier to a different
 * deliverable is a delete and a create, which is also the honest description
 * of what it does.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDateInputSchema, normalizeAdminDateInput } from "@/lib/admin-date-input";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { logActivity } from "@/lib/activity";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";

const UpdateSchema = z.object({
  kind: z.string().trim().min(1).optional(),
  value: z.string().trim().min(1).optional(),
  issuedAt: adminDateInputSchema.nullable().optional(),
  notes: z.string().nullable().optional(),
});

/** findFirst, never findUnique: a bare-id lookup stays inside the tenant filter. */
function loadArgs(id: string) {
  return {
    where: { id },
    include: {
      deliverable: { select: { id: true, title: true, projectId: true } },
    },
  } as const;
}

async function GETInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  try {
    const row = await prisma.assetIdentifier.findFirst(loadArgs(id));
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(row);
  } catch (error) {
    logError({ route: "GET /api/traffic/asset-identifiers/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  try {
    const existing = await prisma.assetIdentifier.findFirst(loadArgs(id));
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.deliverable.projectId,
      "correct a spot code",
    );
    if (closedRefusal) return closedRefusal;

    const body = UpdateSchema.parse(await request.json());

    const row = await prisma.assetIdentifier.update({
      where: { id },
      data: {
        ...(body.kind !== undefined ? { kind: body.kind } : {}),
        ...(body.value !== undefined ? { value: body.value } : {}),
        ...(body.issuedAt !== undefined
          ? { issuedAt: normalizeAdminDateInput(body.issuedAt) }
          : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Updated ${row.kind} identifier on ${existing.deliverable.title}`,
        projectId: existing.deliverable.projectId,
        metadata: { action: "update_asset_identifier", assetIdentifierId: id },
      });
    } catch (actErr) {
      logError(
        { route: "PATCH /api/traffic/asset-identifiers/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json(row);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "PATCH /api/traffic/asset-identifiers/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  try {
    const existing = await prisma.assetIdentifier.findFirst(loadArgs(id));
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.deliverable.projectId,
      "delete a spot code",
    );
    if (closedRefusal) return closedRefusal;

    await prisma.assetIdentifier.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: `Deleted ${existing.kind} identifier ${existing.value} from ${existing.deliverable.title}`,
        projectId: existing.deliverable.projectId,
        metadata: { action: "delete_asset_identifier", assetIdentifierId: id },
      });
    } catch (actErr) {
      logError(
        { route: "DELETE /api/traffic/asset-identifiers/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/traffic/asset-identifiers/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);

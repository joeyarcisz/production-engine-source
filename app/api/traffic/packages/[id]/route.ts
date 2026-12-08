/**
 * One traffic package: read, correct, remove.
 *
 * DeliveryReceipt.trafficPackage is `onDelete: Restrict`, so a package that
 * has been delivered cannot be removed without first removing the receipts,
 * and removing the receipts destroys the confirmation tokens a network gave
 * us, which is the only evidence the spot shipped. This route therefore
 * refuses with a 409 that names the count instead of cascading. The rule and
 * its reasoning are in lib/traffic-guards.ts.
 *
 * WHY THE REFUSAL IS A PRE-FLIGHT AND NOT A CAUGHT ERROR. The donor
 * (app/api/traffic/packages/[id]/route.ts in GLM Admin) attempts the delete and
 * catches Prisma error `P2003` to produce its 409. That branch does not fire:
 * Postgres raises SQLSTATE 23001 (restrict_violation) for `ON DELETE RESTRICT`,
 * which Prisma surfaces as PrismaClientUnknownRequestError with `code`
 * UNDEFINED, not P2003 (verified against the real DDL in
 * prisma/migrations/20260728000000_traffic_core). Sniffing for the code would
 * hand the producer a 500. Counting first does not depend on Prisma's error
 * mapping at all; the catch below only covers a delete that raced a receipt
 * created between the count and the delete, and re-counts rather than
 * inspecting the error.
 *
 * `versionVariantId` is not in the PATCH schema, so no client-supplied
 * relation FK reaches the write.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDateInputSchema, normalizeAdminDateInput } from "@/lib/admin-date-input";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { checkStoredUrl, REFUSED_STORED_URL_MESSAGE } from "@/lib/private-blob-ownership";
import {
  packageDeleteBlock,
  packageDestinationEditBlock,
} from "@/lib/traffic-guards";

const UpdateSchema = z.object({
  destination: z.string().trim().min(1).optional(),
  specUrl: z.string().nullable().optional(),
  fileName: z.string().nullable().optional(),
  fileUrl: z.string().nullable().optional(),
  packagedAt: adminDateInputSchema.nullable().optional(),
  notes: z.string().nullable().optional(),
});

/** findFirst, never findUnique: a bare-id lookup stays inside the tenant filter. */
function loadArgs(id: string) {
  return {
    where: { id },
    include: {
      versionVariant: {
        select: { id: true, label: true, projectId: true, status: true },
      },
      _count: { select: { deliveryReceipts: true } },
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
    const row = await prisma.trafficPackage.findFirst({
      where: { id },
      include: {
        versionVariant: {
          select: { id: true, label: true, projectId: true, status: true },
        },
        deliveryReceipts: { orderBy: { deliveredAt: "desc" } },
      },
    });
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(row);
  } catch (error) {
    logError({ route: "GET /api/traffic/packages/[id]" }, error);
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
    const existing = await prisma.trafficPackage.findFirst(loadArgs(id));
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.versionVariant.projectId,
      "update a delivery package",
    );
    if (closedRefusal) return closedRefusal;

    const body = UpdateSchema.parse(await request.json());

    // The file route streams fileUrl with the private store's credentials, so
    // a new value must be an upload this workspace reserved or an outside
    // link. Saving the row's current value again is always allowed.
    if (
      body.fileUrl &&
      body.fileUrl !== existing.fileUrl &&
      (await checkStoredUrl(auth.tenantId, body.fileUrl)) === "refused"
    ) {
      return NextResponse.json({ error: REFUSED_STORED_URL_MESSAGE }, { status: 400 });
    }

    // Every field stays editable after delivery except the one the receipt
    // keeps its own copy of.
    const block = packageDestinationEditBlock({
      receiptCount: existing._count.deliveryReceipts,
      currentDestination: existing.destination,
      nextDestination: body.destination,
    });
    if (block.blocked) {
      return NextResponse.json({ error: block.reason }, { status: 409 });
    }

    const row = await prisma.trafficPackage.update({
      where: { id },
      data: {
        ...(body.destination !== undefined
          ? { destination: body.destination }
          : {}),
        ...(body.specUrl !== undefined ? { specUrl: body.specUrl } : {}),
        ...(body.fileName !== undefined ? { fileName: body.fileName } : {}),
        ...(body.fileUrl !== undefined ? { fileUrl: body.fileUrl } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
        ...(body.packagedAt !== undefined
          ? { packagedAt: normalizeAdminDateInput(body.packagedAt) }
          : {}),
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Updated ${row.destination} package on ${existing.versionVariant.label}`,
        projectId: existing.versionVariant.projectId,
        metadata: { action: "update_traffic_package", packageId: id },
      });
    } catch (actErr) {
      logError({ route: "PATCH /api/traffic/packages/[id] (activity)" }, actErr);
    }

    return NextResponse.json(row);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "PATCH /api/traffic/packages/[id]" }, error);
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
    const existing = await prisma.trafficPackage.findFirst(loadArgs(id));
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.versionVariant.projectId,
      "delete a delivery package",
    );
    if (closedRefusal) return closedRefusal;

    const block = packageDeleteBlock({
      receiptCount: existing._count.deliveryReceipts,
      destination: existing.destination,
    });
    if (block.blocked) {
      return NextResponse.json({ error: block.reason }, { status: 409 });
    }

    try {
      await prisma.trafficPackage.delete({ where: { id } });
    } catch (delErr) {
      // Lost the race: a receipt landed between the count and the delete. Ask
      // the database again rather than reading Prisma's error code, which does
      // not distinguish a RESTRICT violation (see the header note).
      const receiptCount = await prisma.deliveryReceipt.count({
        where: { trafficPackageId: id },
      });
      const raced = packageDeleteBlock({
        receiptCount,
        destination: existing.destination,
      });
      if (raced.blocked) {
        return NextResponse.json({ error: raced.reason }, { status: 409 });
      }
      throw delErr;
    }

    try {
      await logActivity({
        type: "updated",
        description: `Deleted ${existing.destination} package from ${existing.versionVariant.label}`,
        projectId: existing.versionVariant.projectId,
        metadata: { action: "delete_traffic_package", packageId: id },
      });
    } catch (actErr) {
      logError(
        { route: "DELETE /api/traffic/packages/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/traffic/packages/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);

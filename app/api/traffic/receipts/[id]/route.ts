/**
 * One delivery receipt: read it, or retract it. There is no PATCH.
 *
 * NO EDIT, AND THE SCHEMA SAYS SO. DeliveryReceipt is the only model in the
 * Traffic module with no `updatedAt` column (prisma/schema.prisma). It records
 * a confirmation somebody else gave us (a token from Aspera, Extreme Reach, a
 * network's traffic desk) against a timestamp. Editing that is rewriting
 * their record, not correcting ours. A receipt logged in error is retracted
 * and, if it was genuinely delivered, logged again with the right details.
 *
 * THE DELETE HAS A SIDE EFFECT AND CANNOT REFUSE TO. Creating this row is what
 * moved the VersionVariant from `releasesafe` to `delivered` (POST
 * /api/traffic/receipts), and lib/version-status.ts is forward-only, so no
 * other route in the product can move it back. Leaving the version reading
 * `delivered` after its only receipt is gone would state that an asset shipped
 * with nothing behind the claim.
 *
 * So the delete undoes exactly what the create did and nothing more: only when
 * the version reads `delivered`, and only when this was the last receipt
 * anywhere under that version. lib/traffic-guards.ts receiptDeleteEffect()
 * decides, and returns the sentence that is shown in the confirmation dialog
 * BEFORE the click and returned in the response AFTER it, so the rollback is
 * never a surprise.
 *
 * NOT SOFT-DELETED, and that is a real limitation rather than a preference.
 * DeliveryReceipt has no `deletedAt` column, and adding one is a schema
 * migration outside this change. Until then a retraction leaves only the
 * Activity row this route writes.
 */
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { syncDeliverableStatus } from "@/lib/deliverable-rollup";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { receiptDeleteEffect } from "@/lib/traffic-guards";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

/** findFirst, never findUnique: a bare-id lookup stays inside the tenant filter. */
function loadArgs(id: string) {
  return {
    where: { id },
    include: {
      trafficPackage: {
        select: {
          id: true,
          destination: true,
          versionVariantId: true,
          versionVariant: {
            select: {
              id: true,
              label: true,
              status: true,
              projectId: true,
              deliverableId: true,
            },
          },
        },
      },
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
    const row = await prisma.deliveryReceipt.findFirst(loadArgs(id));
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(row);
  } catch (error) {
    logError({ route: "GET /api/traffic/receipts/[id]" }, error);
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
    const existing = await prisma.deliveryReceipt.findFirst(loadArgs(id));
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const version = existing.trafficPackage.versionVariant;

    const closedRefusal = await refuseIfProjectClosed(
      version.projectId,
      "retract a delivery receipt",
    );
    if (closedRefusal) return closedRefusal;

    // Receipts hang off packages and packages off the version, so "is anything
    // else still standing behind this delivery" is a question about the whole
    // version, not just this package.
    const remainingReceiptsOnVersion = await prisma.deliveryReceipt.count({
      where: {
        id: { not: id },
        trafficPackage: { versionVariantId: existing.trafficPackage.versionVariantId },
      },
    });

    const effect = receiptDeleteEffect({
      versionStatus: version.status,
      remainingReceiptsOnVersion,
      versionLabel: version.label,
      destination: existing.destination,
    });

    // One transaction: a crash between the two would leave a version reading
    // delivered with no receipt, which is the exact state this route exists to
    // prevent.
    await prisma.$transaction(async (tx) => {
      await tx.deliveryReceipt.delete({ where: { id } });
      if (effect.rollsBackVersionTo) {
        await tx.versionVariant.update({
          where: { id: version.id },
          data: { status: effect.rollsBackVersionTo },
        });
      }
    });

    // Outside the transaction, like POST /api/traffic/receipts: the rollup is
    // derived and must never be able to roll back a retraction the producer
    // successfully made.
    if (effect.rollsBackVersionTo) {
      await syncDeliverableStatus(
        version.deliverableId,
        "DELETE /api/traffic/receipts/[id]",
      );
    }

    try {
      await logActivity({
        type: "updated",
        description: `Retracted ${existing.destination} delivery receipt ${existing.confirmationToken} on ${version.label}${
          effect.rollsBackVersionTo
            ? `; version returned to ${effect.rollsBackVersionTo}`
            : ""
        }`,
        projectId: version.projectId,
        metadata: {
          action: "delete_delivery_receipt",
          receiptId: id,
          versionRolledBackTo: effect.rollsBackVersionTo,
        },
      });
    } catch (actErr) {
      logError(
        { route: "DELETE /api/traffic/receipts/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({
      ok: true,
      versionRolledBackTo: effect.rollsBackVersionTo,
      note: effect.note,
    });
  } catch (error) {
    logError({ route: "DELETE /api/traffic/receipts/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const DELETE = withTenantRoute(DELETEInner);

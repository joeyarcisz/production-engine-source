import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { syncDeliverableStatus } from "@/lib/deliverable-rollup";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";
import { composeVersionFileName } from "@/lib/traffic-naming";
import { listDeliveryReceipts } from "@/lib/traffic-collection-reads";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
const schema = z.object({
  trafficPackageId: z.string().min(1),
  destination: z.string().trim().min(1),
  confirmationToken: z.string().trim().min(1),
  confirmationSource: z.string().trim().min(1),
  deliveredAt: z.string().datetime().optional(),
  notes: z.string().optional(),
});
async function POSTInner(r: Request) {
  const a = await requireAdminUser();
  if (a instanceof NextResponse) return a;
  const p = schema.safeParse(await r.json());
  if (!p.success)
    return NextResponse.json(
      { error: zodMessage(p.error) },
      { status: 400 },
    );
  const pkg = await prisma.trafficPackage.findFirst({
    where: { id: p.data.trafficPackageId },
    include: {
      // `include` without a `select` returns every VersionVariant scalar, so
      // deliverableId is already here for the rollup below. Switching this to
      // a narrow `select` would silently drop it.
      versionVariant: {
        include: { project: { select: { name: true } } },
      },
    },
  });
  if (!pkg)
    return NextResponse.json({ error: "Package not found" }, { status: 404 });
  const closedRefusal = await refuseIfProjectClosed(
    pkg.versionVariant.projectId,
    "record a delivery receipt",
  );
  if (closedRefusal) return closedRefusal;
  if (
    pkg.versionVariant.status !== "releasesafe" &&
    pkg.versionVariant.status !== "delivered"
  )
    return NextResponse.json(
      { error: "Version must be release safe before delivery" },
      { status: 409 },
    );
  const receipt = await prisma.$transaction(async (tx) => {
    const row = await tx.deliveryReceipt.create({
      data: {
        tenantId: a.tenantId,
        ...p.data,
        deliveredAt: p.data.deliveredAt
          ? new Date(p.data.deliveredAt)
          : new Date(),
        notes: p.data.notes || null,
        deliveredByUserId: a.id,
      },
    });
    if (pkg.versionVariant.status === "releasesafe") {
      const projectSlug = pkg.versionVariant.project.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      const fileName = composeVersionFileName({
        projectSlug,
        isMaster: !pkg.versionVariant.parentVersionId,
        runtimeSeconds: pkg.versionVariant.runtimeSeconds,
        aspectRatio: pkg.versionVariant.aspectRatio,
        language: pkg.versionVariant.language,
        legalState: pkg.versionVariant.legalState,
        versionTag: pkg.versionVariant.versionTag,
        status: "delivered",
      });
      await tx.versionVariant.update({
        where: { id: pkg.versionVariantId },
        data: { status: "delivered", fileName },
      });
    }
    return row;
  });

  // Outside the transaction: the rollup is derived, and must never be able to
  // roll back a receipt the producer successfully logged.
  await syncDeliverableStatus(
    pkg.versionVariant.deliverableId,
    "POST /api/traffic/receipts",
  );

  return NextResponse.json(receipt, { status: 201 });
}
export const POST = withTenantRoute(POSTInner);

async function GETInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const url = new URL(request.url);
  try {
    return NextResponse.json(
      await listDeliveryReceipts({
        trafficPackageId:
          url.searchParams.get("trafficPackageId") ?? undefined,
        projectId: url.searchParams.get("projectId") ?? undefined,
        since: url.searchParams.get("since") ?? undefined,
      }),
    );
  } catch (error) {
    console.error("GET /api/traffic/receipts", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);

import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { syncDeliverableStatus } from "@/lib/deliverable-rollup";
import { withTenantRoute } from "@/lib/route-tenant";
import { nextVersionStatus } from "@/lib/version-status";
import { computeReleaseReadiness } from "@/lib/release-readiness";
import { composeVersionFileName } from "@/lib/traffic-naming";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

async function POSTInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  const version = await prisma.versionVariant.findFirst({
    where: { id },
    include: {
      project: { select: { id: true, name: true } },
      qcPasses: true,
      legalCopies: true,
      trafficPackages: {
        include: { _count: { select: { deliveryReceipts: true } } },
      },
    },
  });
  if (!version) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const closedRefusal = await refuseIfProjectClosed(
    version.projectId,
    "advance a version",
  );
  if (closedRefusal) return closedRefusal;

  const next = nextVersionStatus(version.status);
  if (!next) {
    return NextResponse.json(
      { error: "Already at terminal status" },
      { status: 409 },
    );
  }

  if (version.status === "finishsafe" && next === "releasesafe") {
    const readiness = computeReleaseReadiness({
      version,
      qcPasses: version.qcPasses,
      legalCopies: version.legalCopies,
      trafficPackages: version.trafficPackages,
      hasDeliveryReceipt: false,
    });
    if (readiness.status === "blocked") {
      return NextResponse.json(
        {
          error: "Release needs approval before advancing",
          releaseItems: readiness.blockers,
          blockers: readiness.blockers,
        },
        { status: 409 },
      );
    }
  }

  const fileName = composeVersionFileName({
    projectSlug: slugify(version.project.name),
    isMaster: !version.parentVersionId,
    runtimeSeconds: version.runtimeSeconds,
    aspectRatio: version.aspectRatio,
    language: version.language,
    legalState: version.legalState,
    versionTag: version.versionTag,
    status: next,
  });

  const updated = await prisma.versionVariant.update({
    where: { id },
    data: { status: next, fileName },
  });

  await syncDeliverableStatus(
    updated.deliverableId,
    "POST /api/traffic/versions/[id]/advance",
  );

  return NextResponse.json(updated);
}

export const POST = withTenantRoute(POSTInner);

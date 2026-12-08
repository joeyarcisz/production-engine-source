import { NextResponse } from "next/server";
import { z } from "zod";
import type { DeliveryLane, RightsState, VersionStatus } from "@prisma/client";
import { requireAdminUser, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { syncDeliverableStatus } from "@/lib/deliverable-rollup";
import { withTenantRoute } from "@/lib/route-tenant";
import { composeVersionFileName } from "@/lib/traffic-naming";
import { zodMessage } from "@/lib/zod-message";
import { isWorkspaceMember } from "@/lib/owner-user";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const deliveryLanes = [
  "broadcast",
  "paid_social",
  "organic_social",
  "web",
  "ctv",
  "ecommerce",
  "in_store",
  "internal",
  "creator_handoff",
  "other",
] as const;

const rightsStates = [
  "internal",
  "finish_safe",
  "release_safe",
  "expired",
] as const;

const versionStatuses = [
  "wip",
  "review",
  "finishsafe",
  "releasesafe",
  "delivered",
] as const;

const createSchema = z.object({
  deliverableId: z.string().min(1),
  projectId: z.string().min(1),
  label: z.string().trim().min(1),
  runtimeSeconds: z.number().int().positive(),
  aspectRatio: z.string().trim().min(1),
  language: z.string().trim().min(1),
  legalState: z.string().trim().min(1),
  rightsState: z.enum(rightsStates).optional(),
  deliveryLane: z.enum(deliveryLanes),
  parentVersionId: z.string().optional(),
  ownerUserId: z.string().optional(),
  dueDate: z.string().datetime().optional(),
  versionTag: z.string().trim().min(1).optional(),
  notes: z.string().optional(),
});

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

async function POSTInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const parsed = createSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  }

  const body = parsed.data;
  const project = await prisma.project.findFirst({
    where: { id: body.projectId },
    select: { id: true, name: true },
  });
  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const deliverable = await prisma.deliverable.findFirst({
    where: { id: body.deliverableId, projectId: body.projectId },
    select: { id: true },
  });
  if (!deliverable) {
    return NextResponse.json({ error: "Deliverable not found" }, { status: 404 });
  }

  const closedRefusal = await refuseIfProjectClosed(
    body.projectId,
    "add a version",
  );
  if (closedRefusal) return closedRefusal;

  // Client-supplied RELATION FK, validated in the caller's tenant before it
  // reaches `data:` (the scoping extension never validates FKs there).
  const deniedParentVersion = await assertRelationTenant(
    prisma.versionVariant,
    body.parentVersionId,
  );
  if (deniedParentVersion) return deniedParentVersion;

  // Owner names a person on THIS workspace. The column is free-form text as
  // far as Postgres is concerned, so the picker alone does not make that
  // true: a hand-rolled request would still land a stranger's id, or the
  // typed name the old free-text box collected.
  if (body.ownerUserId && !(await isWorkspaceMember(body.ownerUserId))) {
    return NextResponse.json(
      { error: "Owner must be an active member of this workspace" },
      { status: 400 },
    );
  }

  const rightsState: RightsState = body.rightsState ?? "internal";
  const versionTag = body.versionTag ?? "v01";
  const status: VersionStatus = "wip";
  const fileName = composeVersionFileName({
    projectSlug: slugify(project.name),
    isMaster: !body.parentVersionId,
    runtimeSeconds: body.runtimeSeconds,
    aspectRatio: body.aspectRatio,
    language: body.language,
    legalState: body.legalState,
    versionTag,
    status,
  });

  const row = await prisma.versionVariant.create({
    data: {
      tenantId: auth.tenantId,
      deliverableId: body.deliverableId,
      projectId: body.projectId,
      label: body.label,
      runtimeSeconds: body.runtimeSeconds,
      aspectRatio: body.aspectRatio,
      language: body.language,
      legalState: body.legalState,
      rightsState,
      deliveryLane: body.deliveryLane,
      status,
      parentVersionId: body.parentVersionId || null,
      ownerUserId: body.ownerUserId || null,
      dueDate: body.dueDate ? new Date(body.dueDate) : null,
      versionTag,
      fileName,
      notes: body.notes || null,
    },
  });

  // The first cut on a deliverable moves it off whatever a human typed.
  await syncDeliverableStatus(body.deliverableId, "POST /api/traffic/versions");

  return NextResponse.json(row, { status: 201 });
}

async function GETInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") || undefined;
  const deliverableId = url.searchParams.get("deliverableId") || undefined;
  const statusParam = url.searchParams.get("status");
  const deliveryLaneParam = url.searchParams.get("deliveryLane");
  const round = url.searchParams.get("round") || undefined;
  const status = versionStatuses.includes(statusParam as VersionStatus)
    ? (statusParam as VersionStatus)
    : undefined;
  const deliveryLane = deliveryLanes.includes(
    deliveryLaneParam as DeliveryLane,
  )
    ? (deliveryLaneParam as DeliveryLane)
    : undefined;

  const rows = await prisma.versionVariant.findMany({
    where: {
      ...(projectId ? { projectId } : { project: { deletedAt: null } }),
      ...(deliverableId ? { deliverableId } : {}),
      ...(status ? { status } : {}),
      ...(deliveryLane ? { deliveryLane } : {}),
      ...(round ? { qcPasses: { some: { round: round as never } } } : {}),
    },
    include: {
      deliverable: { select: { id: true, title: true } },
      project: { select: { id: true, name: true } },
      _count: {
        select: {
          qcPasses: true,
          localizations: true,
          legalCopies: true,
          trafficPackages: true,
        },
      },
    },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });

  return NextResponse.json(rows);
}

export const POST = withTenantRoute(POSTInner);
export const GET = withTenantRoute(GETInner);

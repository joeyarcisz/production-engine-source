import { NextResponse } from "next/server";
import { z } from "zod";
import type { DeliveryLane, Prisma, RightsState } from "@prisma/client";
import { assertRelationTenant, requireAdminUser } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { composeVersionFileName } from "@/lib/traffic-naming";
import { syncDeliverableStatus } from "@/lib/deliverable-rollup";
import {
  deleteTrafficVersion,
  getTrafficVersion,
} from "@/lib/traffic-version-detail";
import { isWorkspaceMember } from "@/lib/owner-user";
import { zodMessage } from "@/lib/zod-message";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const DELIVERY_LANES: readonly DeliveryLane[] = [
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
];

const RIGHTS_STATES: readonly RightsState[] = [
  "internal",
  "finish_safe",
  "release_safe",
  "expired",
];

const patchSchema = z.object({
  label: z.string().trim().min(1).optional(),
  runtimeSeconds: z.number().int().positive().optional(),
  aspectRatio: z.string().trim().min(1).optional(),
  language: z.string().trim().min(1).optional(),
  legalState: z.string().trim().min(1).optional(),
  rightsState: z
    .enum(RIGHTS_STATES as unknown as [RightsState, ...RightsState[]])
    .optional(),
  deliveryLane: z
    .enum(DELIVERY_LANES as unknown as [DeliveryLane, ...DeliveryLane[]])
    .optional(),
  parentVersionId: z.string().nullable().optional(),
  ownerUserId: z.string().nullable().optional(),
  dueDate: z.string().datetime().nullable().optional(),
  versionTag: z.string().trim().min(1).optional(),
  notes: z.string().nullable().optional(),
});

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

async function GETInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  try {
    const version = await getTrafficVersion(id);
    if (!version) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(version);
  } catch (error) {
    logError({ route: "GET /api/traffic/versions/[id]" }, error);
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
    const existing = await prisma.versionVariant.findFirst({
      where: { id },
      include: { project: { select: { id: true, name: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.projectId,
      "update a version",
    );
    if (closedRefusal) return closedRefusal;

    const body = patchSchema.parse(await request.json());
    // Client-supplied RELATION FK. `where: { id }` is tenant-filtered, but that
    // only proves the ROW is ours; it says nothing about the row the FK points
    // at, and a parent in another workspace would name this version's file.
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

    const data: Prisma.VersionVariantUncheckedUpdateInput = {};
    if (body.label !== undefined) data.label = body.label;
    if (body.runtimeSeconds !== undefined) data.runtimeSeconds = body.runtimeSeconds;
    if (body.aspectRatio !== undefined) data.aspectRatio = body.aspectRatio;
    if (body.language !== undefined) data.language = body.language;
    if (body.legalState !== undefined) data.legalState = body.legalState;
    if (body.rightsState !== undefined) data.rightsState = body.rightsState;
    if (body.deliveryLane !== undefined) data.deliveryLane = body.deliveryLane;
    if (body.parentVersionId !== undefined) data.parentVersionId = body.parentVersionId;
    if (body.ownerUserId !== undefined) data.ownerUserId = body.ownerUserId;
    if (body.dueDate !== undefined) {
      data.dueDate = body.dueDate === null ? null : new Date(body.dueDate);
    }
    if (body.notes !== undefined) data.notes = body.notes;
    if (body.versionTag !== undefined) data.versionTag = body.versionTag;

    const namingFieldsChanged =
      body.runtimeSeconds !== undefined ||
      body.aspectRatio !== undefined ||
      body.language !== undefined ||
      body.legalState !== undefined ||
      body.versionTag !== undefined ||
      body.parentVersionId !== undefined;

    if (namingFieldsChanged) {
      const parentVersionId =
        body.parentVersionId !== undefined
          ? body.parentVersionId
          : existing.parentVersionId;
      data.fileName = composeVersionFileName({
        projectSlug: slugifyTitle(existing.project.name),
        isMaster: !parentVersionId,
        runtimeSeconds: body.runtimeSeconds ?? existing.runtimeSeconds,
        aspectRatio: body.aspectRatio ?? existing.aspectRatio,
        language: body.language ?? existing.language,
        legalState: body.legalState ?? existing.legalState,
        versionTag: body.versionTag ?? existing.versionTag,
        status: existing.status,
      });
    }

    const updated = await prisma.versionVariant.update({ where: { id }, data });

    // The deliverable's status is derived from the versions under it, so an
    // edit here can change the answer above. Rolling it up on every PATCH is
    // what keeps a deliverable from reading a status no version still supports.
    await syncDeliverableStatus(
      existing.deliverableId,
      "PATCH /api/traffic/versions/[id]",
    );

    try {
      await logActivity({
        type: "updated",
        description: `Updated version ${existing.label}`,
        projectId: existing.projectId,
        metadata: { action: "update_version_variant", versionId: id },
      });
    } catch (activityError) {
      logError(
        { route: "PATCH /api/traffic/versions/[id] (activity)" },
        activityError,
      );
    }
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: zodMessage(error) }, { status: 400 });
    }
    logError({ route: "PATCH /api/traffic/versions/[id]" }, error);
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
    // deleteTrafficVersion (lib/traffic-version-detail.ts) loads and deletes
    // in one step, so the closed check needs its own lookup first.
    const versionForGuard = await prisma.versionVariant.findFirst({
      where: { id },
      select: { projectId: true },
    });
    if (!versionForGuard) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const closedRefusal = await refuseIfProjectClosed(
      versionForGuard.projectId,
      "delete a version",
    );
    if (closedRefusal) return closedRefusal;

    const existing = await deleteTrafficVersion(id);
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    try {
      await logActivity({
        type: "updated",
        description: `Deleted version ${existing.label}`,
        projectId: existing.projectId,
        metadata: { action: "delete_version_variant", versionId: id },
      });
    } catch (activityError) {
      logError(
        { route: "DELETE /api/traffic/versions/[id] (activity)" },
        activityError,
      );
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/traffic/versions/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);

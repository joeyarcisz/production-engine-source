import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { SHOT_INGEST_STATUSES } from "@/lib/production-types";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const SHOT_INGEST_STATUS_SET = new Set<string>(SHOT_INGEST_STATUSES);
const INGESTED_OR_LATER = new Set([
  "INGESTED",
  "TAGGED",
  "IN_POST",
  "DELIVERED",
]);
const TAGGED_OR_LATER = new Set(["TAGGED", "IN_POST", "DELIVERED"]);

function trimNullable(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null;
}

function parseNullableCount(value: unknown): number | null | "invalid" {
  if (value === null || value === "") return null;
  const count = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(count) || count < 0) return "invalid";
  return count;
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; shotId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, shotId } = await params;
    const body = await request.json();

    const existing = await prisma.shot.findFirst({
      where: { id: shotId, shotListId: id },
      include: { shotList: { select: { projectId: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Shot not found" }, { status: 404 });
    }

    const closedError = await refuseIfProjectClosed(existing.shotList.projectId, "edit the shot");
    if (closedError) return closedError;

    const data: Record<string, unknown> = {};
    if (body.shotNumber !== undefined) data.shotNumber = body.shotNumber.trim();
    if (body.size !== undefined) data.size = body.size?.trim() || null;
    if (body.movement !== undefined)
      data.movement = body.movement?.trim() || null;
    if (body.angle !== undefined) data.angle = body.angle?.trim() || null;
    if (body.lens !== undefined) data.lens = body.lens?.trim() || null;
    if (body.frameRate !== undefined)
      data.frameRate = body.frameRate?.trim() || null;
    if (body.equipment !== undefined)
      data.equipment = body.equipment?.trim() || null;
    if (body.lighting !== undefined)
      data.lighting = body.lighting?.trim() || null;
    if (body.description !== undefined)
      data.description = body.description.trim();
    if (body.imageUrl !== undefined)
      data.imageUrl = body.imageUrl?.trim() || null;
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.completed !== undefined) data.completed = Boolean(body.completed);
    if (body.sortOrder !== undefined) data.sortOrder = Number(body.sortOrder);
    if (body.estimatedDuration !== undefined)
      data.estimatedDuration =
        body.estimatedDuration != null
          ? parseInt(body.estimatedDuration)
          : null;
    if (body.locationId !== undefined) {
      const locationId =
        typeof body.locationId === "string" && body.locationId.trim()
          ? body.locationId.trim()
          : null;
      if (
        locationId &&
        !(await prisma.projectLocation.findFirst({
          where: { projectId: existing.shotList.projectId, locationId },
          select: { id: true },
        }))
      ) {
        return NextResponse.json(
          { error: "Location must be linked to this project" },
          { status: 409 },
        );
      }
      data.locationId = locationId;
    }
    if (body.blockingNotes !== undefined)
      data.blockingNotes = body.blockingNotes?.trim() || null;
    if (body.cameraPlacement !== undefined)
      data.cameraPlacement = body.cameraPlacement?.trim() || null;
    if (body.lightingPlotNotes !== undefined)
      data.lightingPlotNotes = body.lightingPlotNotes?.trim() || null;
    if (body.sourceLabel !== undefined)
      data.sourceLabel = trimNullable(body.sourceLabel);
    if (body.ingestNotes !== undefined)
      data.ingestNotes = trimNullable(body.ingestNotes);
    if (body.fileCount !== undefined) {
      const fileCount = parseNullableCount(body.fileCount);
      if (fileCount === "invalid") {
        return NextResponse.json(
          { error: "File count must be a whole number" },
          { status: 400 },
        );
      }
      data.fileCount = fileCount;
      if (
        fileCount !== null &&
        fileCount > 0 &&
        body.ingestStatus === undefined &&
        existing.ingestStatus === "NOT_RECEIVED"
      ) {
        data.ingestStatus = "RECEIVED";
      }
    }
    if (body.missingMedia !== undefined) {
      data.missingMedia = Boolean(body.missingMedia);
      if (body.missingMedia && body.ingestStatus === undefined) {
        data.ingestStatus = "MISSING_MEDIA";
      }
    }
    if (body.ingestStatus !== undefined) {
      if (
        typeof body.ingestStatus !== "string" ||
        !SHOT_INGEST_STATUS_SET.has(body.ingestStatus)
      ) {
        return NextResponse.json(
          { error: "Invalid ingest status" },
          { status: 400 },
        );
      }
      data.ingestStatus = body.ingestStatus;
      if (body.ingestStatus === "MISSING_MEDIA") {
        data.missingMedia = true;
      }
    }

    const nextIngestStatus =
      typeof data.ingestStatus === "string"
        ? data.ingestStatus
        : existing.ingestStatus;
    const now = new Date();
    if (INGESTED_OR_LATER.has(nextIngestStatus) && !existing.ingestedAt) {
      data.ingestedAt = now;
    }
    if (TAGGED_OR_LATER.has(nextIngestStatus) && !existing.taggedAt) {
      data.taggedAt = now;
    }
    if (nextIngestStatus === "DELIVERED" && !existing.deliveredAt) {
      data.deliveredAt = now;
    }

    const shot = await prisma.shot.update({
      where: { id: shotId },
      data,
      include: {
        location: true,
        equipmentRefs: { include: { projectEquipment: true } },
      },
    });

    return NextResponse.json(shot);
  } catch (error) {
    logError(
      { route: "PATCH /api/production/shotlists/[id]/shots/[shotId]" },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; shotId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, shotId } = await params;

    const existing = await prisma.shot.findFirst({
      where: { id: shotId, shotListId: id },
      select: { shotList: { select: { projectId: true } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Shot not found" }, { status: 404 });
    }

    const closedError = await refuseIfProjectClosed(existing.shotList.projectId, "delete the shot");
    if (closedError) return closedError;

    await prisma.shot.delete({ where: { id: shotId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError(
      { route: "DELETE /api/production/shotlists/[id]/shots/[shotId]" },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);

import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import type { ArchiveKind, Prisma } from "@prisma/client";
import { formatZodError } from "@/lib/validations";

const ARCHIVE_KINDS: readonly ArchiveKind[] = [
  "drive",
  "cloud_backup",
  "frame_io",
  "google_drive",
  "box",
  "dropbox",
  "other",
] as const;

const UpdateSchema = z.object({
  kind: z
    .enum(ARCHIVE_KINDS as unknown as [ArchiveKind, ...ArchiveKind[]])
    .optional(),
  label: z.string().min(1).optional(),
  path: z.string().min(1).optional(),
  preserveSet: z.array(z.string()).nullable().optional(),
  notes: z.string().nullable().optional(),
});

async function GETInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const record = await prisma.archiveRecord.findFirst({
      where: { id },
      include: {
        project: { select: { id: true, name: true } },
      },
    });
    if (!record) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(record);
  } catch (error) {
    logError({ route: "GET /api/wrap/archive-records/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const existing = await prisma.archiveRecord.findFirst({
      where: { id },
      select: { id: true, projectId: true, label: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const body = UpdateSchema.parse(await request.json());

    const data: Prisma.ArchiveRecordUpdateInput = {};
    if (body.kind !== undefined) data.kind = body.kind;
    if (body.label !== undefined) data.label = body.label;
    if (body.path !== undefined) data.path = body.path;
    if (body.notes !== undefined) data.notes = body.notes;
    if (body.preserveSet !== undefined) {
      data.preserveSet = (body.preserveSet ??
        null) as unknown as Prisma.InputJsonValue;
    }

    const updated = await prisma.archiveRecord.update({
      where: { id },
      data,
      include: {
        project: { select: { id: true, name: true } },
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Updated archive record: ${existing.label}`,
        projectId: existing.projectId,
        metadata: { action: "update_archive_record", recordId: id },
      });
    } catch (actErr) {
      logError(
        { route: "PATCH /api/wrap/archive-records/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "PATCH /api/wrap/archive-records/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const existing = await prisma.archiveRecord.findFirst({
      where: { id },
      select: { id: true, projectId: true, label: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.archiveRecord.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: `Deleted archive record: ${existing.label}`,
        projectId: existing.projectId,
        metadata: { action: "delete_archive_record", recordId: id },
      });
    } catch (actErr) {
      logError(
        { route: "DELETE /api/wrap/archive-records/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/wrap/archive-records/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);

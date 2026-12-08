import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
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

const CreateSchema = z.object({
  projectId: z.string().min(1),
  kind: z.enum(ARCHIVE_KINDS as unknown as [ArchiveKind, ...ArchiveKind[]]),
  label: z.string().min(1),
  path: z.string().min(1),
  preserveSet: z.array(z.string()).optional(),
  notes: z.string().optional(),
});

async function POSTInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const body = CreateSchema.parse(await request.json());

    const project = await prisma.project.findFirst({
      where: { id: body.projectId },
      select: { id: true, status: true, deletedAt: true },
    });
    if (!project || project.deletedAt !== null) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const record = await prisma.archiveRecord.create({
      data: {
        tenantId: requireTenant().tenantId,
        project: { connect: { id: body.projectId } },
        kind: body.kind,
        label: body.label,
        path: body.path,
        preserveSet: body.preserveSet
          ? (body.preserveSet as unknown as Prisma.InputJsonValue)
          : undefined,
        notes: body.notes ?? null,
      },
      include: {
        project: { select: { id: true, name: true } },
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Recorded archive location: ${body.label}`,
        projectId: body.projectId,
        metadata: {
          action: "create_archive_record",
          recordId: record.id,
          kind: body.kind,
        },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/wrap/archive-records (activity)" },
        actErr,
      );
    }

    return NextResponse.json(record, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/wrap/archive-records" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GETInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const kindParam = url.searchParams.get("kind") ?? undefined;

  const kind =
    kindParam && ARCHIVE_KINDS.includes(kindParam as ArchiveKind)
      ? (kindParam as ArchiveKind)
      : undefined;

  try {
    const where: Prisma.ArchiveRecordWhereInput = {
      ...(projectId
        ? { projectId }
        : { project: { deletedAt: null } }),
      ...(kind ? { kind } : {}),
    };

    const records = await prisma.archiveRecord.findMany({
      where,
      include: {
        project: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return NextResponse.json(records);
  } catch (error) {
    logError({ route: "GET /api/wrap/archive-records" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);

import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { adminDateInputSchema } from "@/lib/admin-date-input";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { computeAgingStage } from "@/lib/collections";
import { isWorkspaceMember } from "@/lib/owner-user";
import type { CollectionStage, Prisma } from "@prisma/client";
import { formatZodError } from "@/lib/validations";

const COLLECTION_STAGES: readonly CollectionStage[] = [
  "current",
  "aging_30",
  "aging_60",
  "aging_90",
  "aging_over",
  "written_off",
  "paid",
] as const;

const CreateSchema = z.object({
  projectId: z.string().min(1),
  stage: z
    .enum(
      COLLECTION_STAGES as unknown as [CollectionStage, ...CollectionStage[]],
    )
    .optional(),
  amountOutstandingCents: z.number().int().nonnegative(),
  invoiceSentAt: adminDateInputSchema.optional(),
  followUpAt: adminDateInputSchema.optional(),
  note: z.string().min(1),
  ownerUserId: z.string().optional(),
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

    const invoiceSentAt = body.invoiceSentAt ? new Date(body.invoiceSentAt) : null;
    const stage =
      body.stage ?? computeAgingStage(invoiceSentAt, null, null, new Date());

    const note = await prisma.collectionNote.create({
      data: {
        tenantId: requireTenant().tenantId,
        project: { connect: { id: body.projectId } },
        stage,
        amountOutstandingCents: body.amountOutstandingCents,
        invoiceSentAt,
        followUpAt: body.followUpAt ? new Date(body.followUpAt) : null,
        note: body.note,
        // ownerUserId is a bare column, not a relation: there is no `ownerUser`
        // to connect. Prisma rejects the unknown argument at runtime, and a
        // conditional spread hides that from the compiler.
        ...(body.ownerUserId ? { ownerUserId: body.ownerUserId } : {}),
      },
      include: {
        project: { select: { id: true, name: true } },
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Added collection note (${stage})`,
        projectId: body.projectId,
        metadata: {
          action: "create_collection_note",
          noteId: note.id,
          stage,
          amountOutstandingCents: body.amountOutstandingCents,
        },
      });
    } catch (actErr) {
      logError({ route: "POST /api/wrap/collections (activity)" }, actErr);
    }

    return NextResponse.json(note, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/wrap/collections" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GETInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const stageParam = url.searchParams.get("stage") ?? undefined;
  const sinceParam = url.searchParams.get("since") ?? undefined;

  const stage =
    stageParam && COLLECTION_STAGES.includes(stageParam as CollectionStage)
      ? (stageParam as CollectionStage)
      : undefined;

  try {
    const where: Prisma.CollectionNoteWhereInput = {
      ...(projectId
        ? { projectId }
        : { project: { deletedAt: null } }),
      ...(stage ? { stage } : {}),
      ...(sinceParam ? { createdAt: { gte: new Date(sinceParam) } } : {}),
    };

    const notes = await prisma.collectionNote.findMany({
      where,
      include: {
        project: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return NextResponse.json(notes);
  } catch (error) {
    logError({ route: "GET /api/wrap/collections" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);

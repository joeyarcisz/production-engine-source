import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { adminDateInputSchema } from "@/lib/admin-date-input";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import type { CollectionStage, Prisma } from "@prisma/client";
import { formatZodError } from "@/lib/validations";
import { isWorkspaceMember } from "@/lib/owner-user";

const COLLECTION_STAGES: readonly CollectionStage[] = [
  "current",
  "aging_30",
  "aging_60",
  "aging_90",
  "aging_over",
  "written_off",
  "paid",
] as const;

const UpdateSchema = z.object({
  stage: z
    .enum(
      COLLECTION_STAGES as unknown as [CollectionStage, ...CollectionStage[]],
    )
    .optional(),
  amountOutstandingCents: z.number().optional(),
  invoiceSentAt: adminDateInputSchema.nullable().optional(),
  paidAt: adminDateInputSchema.nullable().optional(),
  writeOffAt: adminDateInputSchema.nullable().optional(),
  followUpAt: adminDateInputSchema.nullable().optional(),
  note: z.string().min(1).optional(),
  ownerUserId: z.string().nullable().optional(),
});

async function GETInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const note = await prisma.collectionNote.findFirst({
      where: { id },
      include: {
        project: { select: { id: true, name: true } },
      },
    });
    if (!note) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(note);
  } catch (error) {
    logError({ route: "GET /api/wrap/collections/[id]" }, error);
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
    const existing = await prisma.collectionNote.findFirst({
      where: { id },
      select: { id: true, projectId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const body = UpdateSchema.parse(await request.json());

    const data: Prisma.CollectionNoteUpdateInput = {};
    if (body.stage !== undefined) data.stage = body.stage;
    if (body.amountOutstandingCents !== undefined) {
      data.amountOutstandingCents = body.amountOutstandingCents;
    }
    if (body.note !== undefined) data.note = body.note;
    if (body.invoiceSentAt !== undefined) {
      data.invoiceSentAt = body.invoiceSentAt
        ? new Date(body.invoiceSentAt)
        : null;
    }
    if (body.paidAt !== undefined) {
      data.paidAt = body.paidAt ? new Date(body.paidAt) : null;
    }
    if (body.writeOffAt !== undefined) {
      data.writeOffAt = body.writeOffAt ? new Date(body.writeOffAt) : null;
    }
    if (body.followUpAt !== undefined) {
      data.followUpAt = body.followUpAt ? new Date(body.followUpAt) : null;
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

    if (body.ownerUserId !== undefined) {
      data.ownerUserId = body.ownerUserId;
    }

    const updated = await prisma.collectionNote.update({
      where: { id },
      data,
      include: {
        project: { select: { id: true, name: true } },
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: "Updated collection note",
        projectId: existing.projectId,
        metadata: { action: "update_collection_note", noteId: id },
      });
    } catch (actErr) {
      logError(
        { route: "PATCH /api/wrap/collections/[id] (activity)" },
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
    logError({ route: "PATCH /api/wrap/collections/[id]" }, error);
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
    const existing = await prisma.collectionNote.findFirst({
      where: { id },
      select: { id: true, projectId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.collectionNote.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: "Deleted collection note",
        projectId: existing.projectId,
        metadata: { action: "delete_collection_note", noteId: id },
      });
    } catch (actErr) {
      logError(
        { route: "DELETE /api/wrap/collections/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/wrap/collections/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);

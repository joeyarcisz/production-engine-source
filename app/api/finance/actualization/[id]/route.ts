import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { formatZodError } from "@/lib/validations";
import { VarianceNoteSchema } from "@/lib/variance-note";

const UpdateSchema = z.object({
  actualAmount: z.number().finite().optional(),
  varianceNote: z.unknown().optional(),
  status: z.enum(["open", "reconciled"]).optional(),
});

function wire<T extends {
  estimateCents: number;
  actualCents: number;
  varianceCents: number;
}>(entry: T) {
  return {
    ...entry,
    estimateAmount: entry.estimateCents / 100,
    actualAmount: entry.actualCents / 100,
    variance: entry.varianceCents / 100,
  };
}

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  try {
    const entry = await prisma.actualizationEntry.findFirst({
      where: { id },
      include: { budgetLineItem: true },
    });
    if (!entry) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const reconciledByUser = entry.reconciledByUserId
      ? await prisma.authUser.findUnique({
          where: { id: entry.reconciledByUserId },
          select: { id: true, name: true },
        })
      : null;
    return NextResponse.json(wire({ ...entry, reconciledByUser }));
  } catch (error) {
    logError({ route: "GET /api/finance/actualization/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  try {
    const body = UpdateSchema.parse(await request.json());
    const entry = await prisma.actualizationEntry.findFirst({ where: { id } });
    if (!entry) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    let varianceNote: Prisma.InputJsonValue | undefined;
    if (body.varianceNote !== undefined) {
      const parsed = VarianceNoteSchema.safeParse(body.varianceNote);
      if (!parsed.success) {
        return NextResponse.json(
          { error: formatZodError(parsed.error) },
          { status: 400 },
        );
      }
      varianceNote = parsed.data as Prisma.InputJsonValue;
    }
    if (
      body.status === "reconciled" &&
      body.varianceNote === undefined &&
      !entry.varianceNote
    ) {
      return NextResponse.json(
        { error: "Variance note required before reconciling" },
        { status: 400 },
      );
    }

    const data: Prisma.ActualizationEntryUpdateInput = {};
    if (body.actualAmount !== undefined) {
      const actualCents = Math.round(body.actualAmount * 100);
      data.actualCents = actualCents;
      data.varianceCents = actualCents - entry.estimateCents;
    }
    if (varianceNote !== undefined) data.varianceNote = varianceNote;
    if (body.status !== undefined) {
      data.status = body.status;
      data.reconciledAt = body.status === "reconciled" ? new Date() : null;
      data.reconciledByUserId =
        body.status === "reconciled" ? auth.id : null;
    }

    const updated = await prisma.actualizationEntry.update({
      where: { id },
      data,
    });
    if (body.status === "reconciled" && entry.status !== "reconciled") {
      await logActivity({
        type: "updated",
        description: `Reconciled ${entry.label}`,
        projectId: entry.projectId,
        metadata: {
          action: "reconcile_actualization",
          entryId: id,
          variance: updated.varianceCents / 100,
        },
      }).catch((error) =>
        logError(
          { route: "PATCH /api/finance/actualization/[id] (activity)" },
          error,
        ),
      );
    }
    return NextResponse.json(wire(updated));
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "PATCH /api/finance/actualization/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  try {
    const entry = await prisma.actualizationEntry.findFirst({
      where: { id },
      select: { id: true },
    });
    if (!entry) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    await prisma.actualizationEntry.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/finance/actualization/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);

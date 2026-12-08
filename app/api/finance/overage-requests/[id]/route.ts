import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser, assertRelationTenants } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { formatZodError } from "@/lib/validations";
import { attachOverageActors } from "@/lib/overage-request-people";

const PatchSchema = z.object({
  label: z.string().trim().min(1).optional(),
  description: z.string().trim().min(1).optional(),
  amount: z.number().finite().positive().optional(),
  budgetLineItemId: z.string().nullable().optional(),
  changeOrderId: z.string().nullable().optional(),
});

function wire<T extends { amountCents: number }>(request: T) {
  return { ...request, amount: request.amountCents / 100 };
}

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  try {
    const request = await prisma.overageRequest.findFirst({
      where: { id },
      include: {
        project: { select: { id: true, name: true } },
        changeOrder: { select: { id: true, number: true, title: true } },
        transitions: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!request) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    // Same helper the list route uses, so the card cannot show a name on one
    // surface and a blank on the other.
    const [shaped] = await attachOverageActors([request]);
    return NextResponse.json(
      wire({
        ...shaped,
        project: { id: request.project.id, title: request.project.name },
      }),
    );
  } catch (error) {
    logError({ route: "GET /api/finance/overage-requests/[id]" }, error);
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
    const existing = await prisma.overageRequest.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (existing.resolvedAt) {
      return NextResponse.json(
        { error: "Cannot edit a resolved overage request" },
        { status: 409 },
      );
    }
    const body = PatchSchema.parse(await request.json());
    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach `data:` (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenants([
      [prisma.budgetLineItem, body.budgetLineItemId],
      [prisma.changeOrder, body.changeOrderId],
    ]);
    if (deniedRelation) return deniedRelation;

    const updated = await prisma.overageRequest.update({
      where: { id },
      data: {
        ...(body.label !== undefined ? { label: body.label } : {}),
        ...(body.description !== undefined
          ? { description: body.description }
          : {}),
        ...(body.amount !== undefined
          ? { amountCents: Math.round(body.amount * 100) }
          : {}),
        ...(body.budgetLineItemId !== undefined
          ? { budgetLineItemId: body.budgetLineItemId }
          : {}),
        ...(body.changeOrderId !== undefined
          ? { changeOrderId: body.changeOrderId }
          : {}),
      },
    });
    await logActivity({
      type: "updated",
      description: `Updated overage request: ${updated.label}`,
      projectId: existing.projectId,
      metadata: { action: "update_overage", overageId: id },
    }).catch((error) =>
      logError(
        { route: "PATCH /api/finance/overage-requests/[id] (activity)" },
        error,
      ),
    );
    return NextResponse.json(wire(updated));
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "PATCH /api/finance/overage-requests/[id]" }, error);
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
    const existing = await prisma.overageRequest.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (existing.resolvedAt) {
      return NextResponse.json(
        { error: "Cannot delete a resolved overage request" },
        { status: 409 },
      );
    }
    await prisma.overageRequest.delete({ where: { id } });
    await logActivity({
      type: "updated",
      description: `Deleted overage request: ${existing.label}`,
      projectId: existing.projectId,
      metadata: { action: "delete_overage", overageId: id },
    }).catch((error) =>
      logError(
        { route: "DELETE /api/finance/overage-requests/[id] (activity)" },
        error,
      ),
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/finance/overage-requests/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);

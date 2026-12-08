import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { formatZodError } from "@/lib/validations";

const UpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  summary: z.string().nullable().optional(),
  clientPriceDeltaCents: z
    .number()
    .int()
    .min(-2_147_483_647)
    .max(2_147_483_647)
    .nullable()
    .optional(),
});

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const { id } = await params;
  try {
    const order = await prisma.changeOrder.findFirst({
      where: { id },
      include: {
        scopeChanges: { orderBy: { createdAt: "asc" } },
        costExposures: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!order) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const requestedByUser = order.requestedByUserId
      ? await prisma.authUser.findUnique({
          where: { id: order.requestedByUserId },
          select: { id: true, name: true },
        })
      : null;
    return NextResponse.json({
      ...order,
      requestedByUser,
      extras: [],
      costExposures: order.costExposures.map((exposure) => ({
        ...exposure,
        low: exposure.lowCents / 100,
        high: exposure.highCents / 100,
      })),
    });
  } catch (error) {
    logError({ route: "GET /api/change-orders/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const { id } = await params;
  try {
    const order = await prisma.changeOrder.findFirst({ where: { id } });
    if (!order) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (order.status !== "draft") {
      return NextResponse.json(
        { error: `Cannot edit CO in status ${order.status}` },
        { status: 409 },
      );
    }
    const body = UpdateSchema.parse(await request.json());
    const updated = await prisma.changeOrder.update({
      where: { id },
      data: body,
    });
    await logActivity({
      type: "updated",
      description: `Updated change order ${order.number}`,
      projectId: order.projectId,
    }).catch((error) =>
      logError(
        { route: "PATCH /api/change-orders/[id] (activity)" },
        error,
      ),
    );
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "PATCH /api/change-orders/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);

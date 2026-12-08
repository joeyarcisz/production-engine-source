import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { allocateChangeOrderNumberInTx } from "@/lib/change-orders";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { zodMessage } from "@/lib/zod-message";

const createSchema = z.object({
  projectId: z.string().min(1),
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().max(5000).optional(),
  // What the client pays for the order, in cents. Approved revenue and the
  // change-order invoice both read this column; without it an approved order
  // added nothing to the project value and could never be billed.
  clientPriceDeltaCents: z
    .number()
    .int()
    .min(-2_147_483_647)
    .max(2_147_483_647)
    .optional(),
  scopeChanges: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(2000),
        delta: z.unknown(),
      }),
    )
    .max(200)
    .optional(),
  costExposures: z
    .array(
      z
        .object({
          label: z.string().trim().min(1).max(200),
          lowCents: z.number().int().min(0).max(2_147_483_647),
          highCents: z.number().int().min(0).max(2_147_483_647),
        })
        .refine((row) => row.lowCents <= row.highCents, {
          message: "Low value must be less than or equal to High value",
        }),
    )
    .max(200)
    .optional(),
});

async function POST_inner(request: Request) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  try {
    const body = createSchema.parse(await request.json());
    const context = requireTenant();
    const project = await prisma.project.findFirst({
      where: { id: body.projectId, deletedAt: null },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    // The allocation and the insert share one transaction because the number
    // is allocated under a transaction-scoped advisory lock, which releases the
    // moment the transaction ends. Allocating outside and inserting after held
    // no lock at the only moment that mattered, so two producers submitting a
    // change order on the same project at once raced and the loser got a 409.
    // See lib/change-orders.ts.
    const order = await prisma.$transaction(async (tx) => {
      const number = await allocateChangeOrderNumberInTx(
        tx,
        context.tenantId,
        body.projectId,
      );
      return tx.changeOrder.create({
        data: {
          tenantId: context.tenantId,
          projectId: body.projectId,
          number,
          title: body.title,
          summary: body.summary || null,
          clientPriceDeltaCents: body.clientPriceDeltaCents ?? null,
          requestedByUserId: context.userId || null,
          scopeChanges: body.scopeChanges
            ? {
                create: body.scopeChanges.map((change) => ({
                  tenantId: context.tenantId,
                  description: change.description,
                  delta: change.delta as Prisma.InputJsonValue,
                })),
              }
            : undefined,
          costExposures: body.costExposures
            ? {
                create: body.costExposures.map((exposure) => ({
                  tenantId: context.tenantId,
                  label: exposure.label,
                  lowCents: exposure.lowCents,
                  highCents: exposure.highCents,
                })),
              }
            : undefined,
        },
        include: { scopeChanges: true, costExposures: true },
      });
    });
    return NextResponse.json(order, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: zodMessage(error, "Invalid change order") },
        { status: 400 },
      );
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "Change order number collision, please retry" },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GET_inner(request: Request) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const projectId = new URL(request.url).searchParams.get("projectId");
  if (!projectId) {
    return NextResponse.json({ error: "projectId required" }, { status: 400 });
  }
  const project = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null },
    select: { id: true },
  });
  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
  const orders = await prisma.changeOrder.findMany({
    where: { projectId },
    include: {
      _count: { select: { scopeChanges: true, costExposures: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json(orders);
}

export const POST = withTenantRoute(POST_inner);
export const GET = withTenantRoute(GET_inner);

import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";
import {
  EXTERNAL_PAYMENT_METHODS,
  externalPaymentMethodLabel,
  listExternalPayments,
  recordExternalPayment,
} from "@/lib/external-payment";

/**
 * Cash collected outside this workspace's own invoicing: billed from its
 * accounting package, paid by check, wired to the bank.
 *
 * Deliberately NOT gated on the project being open. A payment recorded here
 * has already landed in the bank; refusing it on a closed project would leave
 * the exact state this endpoint exists to fix, a finished job whose money page
 * still reads $0 collected, with no way to correct it short of reopening.
 */

const CreateSchema = z.object({
  // Cents, to match the revenue ledger. The client sends a dollar string and
  // converts; validating cents here keeps the boundary in one place.
  amountCents: z.number().int().positive().max(100_000_000),
  method: z.enum(EXTERNAL_PAYMENT_METHODS),
  reference: z.string().max(200).nullable().optional(),
  paidAt: z.string().datetime().optional(),
});

async function loadProject(id: string) {
  return prisma.project.findFirst({ where: { id }, select: { id: true } });
}

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    if (!(await loadProject(id))) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    return NextResponse.json({ payments: await listExternalPayments(id) });
  } catch (error) {
    logError(
      { route: "GET /api/production/projects/[id]/external-payments" },
      error,
    );
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    if (!(await loadProject(id))) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const body = CreateSchema.parse(await request.json());

    const { id: paymentId } = await recordExternalPayment({
      projectId: id,
      amountCents: body.amountCents,
      method: body.method,
      reference: body.reference ?? null,
      paidAt: body.paidAt ? new Date(body.paidAt) : undefined,
    });

    try {
      await logActivity({
        type: "updated",
        description: `Recorded a ${externalPaymentMethodLabel(body.method)} payment collected outside Production Engine`,
        projectId: id,
        metadata: {
          action: "record_external_payment",
          paymentId,
          amountCents: body.amountCents,
          method: body.method,
        },
      });
    } catch (actErr) {
      logError(
        {
          route:
            "POST /api/production/projects/[id]/external-payments (activity)",
        },
        actErr,
      );
    }

    return NextResponse.json({ id: paymentId }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError(
      { route: "POST /api/production/projects/[id]/external-payments" },
      error,
    );
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);

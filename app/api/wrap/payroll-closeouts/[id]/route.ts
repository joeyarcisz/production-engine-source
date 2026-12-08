import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { canTransitionPayrollCloseout } from "@/lib/wrap-status";
import type { Prisma, PayrollCloseoutState } from "@prisma/client";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const PAYROLL_STATES: readonly PayrollCloseoutState[] = [
  "open",
  "timecards_final",
  "payroll_issued",
  "closed",
] as const;

const UpdateSchema = z.object({
  state: z
    .enum(
      PAYROLL_STATES as unknown as [
        PayrollCloseoutState,
        ...PayrollCloseoutState[],
      ],
    )
    .optional(),
  payrollVendorName: z.string().nullable().optional(),
  totalPaidCents: z.number().nullable().optional(),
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
    const closeout = await prisma.payrollCloseout.findFirst({
      where: { id },
      include: {
        project: { select: { id: true, name: true } },
      },
    });
    if (!closeout) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(closeout);
  } catch (error) {
    logError({ route: "GET /api/wrap/payroll-closeouts/[id]" }, error);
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
    const existing = await prisma.payrollCloseout.findFirst({
      where: { id },
      select: {
        id: true,
        projectId: true,
        state: true,
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closed = await refuseIfProjectClosed(
      existing.projectId,
      "change a payroll closeout",
    );
    if (closed) return closed;

    const body = UpdateSchema.parse(await request.json());

    if (body.state && body.state !== existing.state) {
      if (!canTransitionPayrollCloseout(existing.state, body.state)) {
        return NextResponse.json(
          {
            error: `Cannot transition payroll closeout from "${existing.state}" to "${body.state}"`,
          },
          { status: 409 },
        );
      }
    }

    // Closing requires a session to stamp closedByUser.
    const isClosingTransition =
      body.state === "closed" && existing.state !== "closed";
    let sessionUserId: string | null = null;
    if (isClosingTransition) {
      const session = await getSessionUserFromRequest();
      if (!session) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      sessionUserId = session.id;
    }

    const data: Prisma.PayrollCloseoutUpdateInput = {};
    if (body.state !== undefined) data.state = body.state;
    if (body.payrollVendorName !== undefined) {
      data.payrollVendorName = body.payrollVendorName;
    }
    if (body.totalPaidCents !== undefined)
      data.totalPaidCents = body.totalPaidCents;
    if (body.notes !== undefined) data.notes = body.notes;

    // Auto-stamp state-transition timestamps
    if (body.state && body.state !== existing.state) {
      if (existing.state === "open" && body.state === "timecards_final") {
        data.timecardsFinalizedAt = new Date();
      }
      if (
        existing.state === "timecards_final" &&
        body.state === "payroll_issued"
      ) {
        data.payrollIssuedAt = new Date();
      }
      if (body.state === "closed" && sessionUserId) {
        data.closedAt = new Date();
        data.closedByUserId = sessionUserId;
      }
    }

    const updated = await prisma.payrollCloseout.update({
      where: { id },
      data,
      include: {
        project: { select: { id: true, name: true } },
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Updated payroll closeout (${body.state ?? existing.state})`,
        projectId: existing.projectId,
        metadata: {
          action: "update_payroll_closeout",
          closeoutId: id,
          fromState: existing.state,
          toState: body.state ?? existing.state,
        },
      });
    } catch (actErr) {
      logError(
        { route: "PATCH /api/wrap/payroll-closeouts/[id] (activity)" },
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
    logError({ route: "PATCH /api/wrap/payroll-closeouts/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

/**
 * Hard-delete supported. A PayrollCloseout row is unique per project; if the
 * user created it against the wrong project or wants a clean reset they need
 * to be able to remove it.
 */
async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;

  try {
    const existing = await prisma.payrollCloseout.findFirst({
      where: { id },
      select: { id: true, projectId: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closed = await refuseIfProjectClosed(
      existing.projectId,
      "delete a payroll closeout",
    );
    if (closed) return closed;

    await prisma.payrollCloseout.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: "Deleted payroll closeout",
        projectId: existing.projectId,
        metadata: { action: "delete_payroll_closeout", closeoutId: id },
      });
    } catch (actErr) {
      logError(
        { route: "DELETE /api/wrap/payroll-closeouts/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/wrap/payroll-closeouts/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);

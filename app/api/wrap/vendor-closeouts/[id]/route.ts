import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { canTransitionVendorCloseout } from "@/lib/wrap-status";
import type { Prisma, VendorCloseoutState } from "@prisma/client";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { requireTenant } from "@/lib/tenant-context";

// "reopened" is excluded from PATCH, the reopen endpoint is the canonical
// path for that transition because it requires a reason string.
const CLOSEOUT_PATCH_STATES: readonly VendorCloseoutState[] = [
  "open",
  "reconciled",
  "closed",
] as const;

const UpdateSchema = z.object({
  state: z
    .enum(
      CLOSEOUT_PATCH_STATES as unknown as [
        VendorCloseoutState,
        ...VendorCloseoutState[],
      ],
    )
    .optional(),
  finalInvoiceCents: z.number().nullable().optional(),
  expectedVsActualCents: z.number().int().nullable().optional(),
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
    const closeout = await prisma.vendorCloseout.findFirst({
      where: { id, tenantId: requireTenant().tenantId },
      include: {
        vendorCommitment: {
          include: {
            project: { select: { id: true, name: true, status: true } },
          },
        },
      },
    });
    if (!closeout) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(closeout);
  } catch (error) {
    logError({ route: "GET /api/wrap/vendor-closeouts/[id]" }, error);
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
    const existing = await prisma.vendorCloseout.findFirst({
      where: { id, tenantId: requireTenant().tenantId },
      include: {
        vendorCommitment: {
          select: {
            projectId: true,
            description: true,
          },
        },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closed = await refuseIfProjectClosed(
      existing.vendorCommitment.projectId,
      "change a vendor closeout",
    );
    if (closed) return closed;

    const body = UpdateSchema.parse(await request.json());

    // State transition gate
    if (body.state && body.state !== existing.state) {
      if (!canTransitionVendorCloseout(existing.state, body.state)) {
        return NextResponse.json(
          {
            error: `Cannot transition vendor closeout from "${existing.state}" to "${body.state}"`,
          },
          { status: 409 },
        );
      }
    }

    // Reopens must go through /reopen (requires reason). Guard here too.
    if (body.state === "reopened") {
      return NextResponse.json(
        { error: "Use the /reopen endpoint to reopen a closeout" },
        { status: 400 },
      );
    }

    // Session is required for state changes so we can stamp closedByUser.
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

    const data: Prisma.VendorCloseoutUpdateInput = {};
    if (body.state !== undefined) data.state = body.state;
    if (body.finalInvoiceCents !== undefined) {
      data.finalInvoiceCents = body.finalInvoiceCents;
    }
    if (body.expectedVsActualCents !== undefined) {
      data.expectedVsActualCents = body.expectedVsActualCents;
    }
    if (body.notes !== undefined) data.notes = body.notes;

    if (isClosingTransition && sessionUserId) {
      data.closedAt = new Date();
      data.closedByUserId = sessionUserId;
    }

    const updated = await prisma.vendorCloseout.update({
      where: { id },
      data,
      include: {
        vendorCommitment: {
          include: {
            project: { select: { id: true, name: true, status: true } },
          },
        },
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Updated vendor closeout for ${existing.vendorCommitment.description}`,
        projectId: existing.vendorCommitment.projectId,
        metadata: {
          action: "update_vendor_closeout",
          closeoutId: id,
          fromState: existing.state,
          toState: body.state ?? existing.state,
        },
      });
    } catch (actErr) {
      logError(
        { route: "PATCH /api/wrap/vendor-closeouts/[id] (activity)" },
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
    logError({ route: "PATCH /api/wrap/vendor-closeouts/[id]" }, error);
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
    const existing = await prisma.vendorCloseout.findFirst({
      where: { id, tenantId: requireTenant().tenantId },
      include: {
        vendorCommitment: {
          select: {
            projectId: true,
            description: true,
          },
        },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closed = await refuseIfProjectClosed(
      existing.vendorCommitment.projectId,
      "delete a vendor closeout",
    );
    if (closed) return closed;

    await prisma.vendorCloseout.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: `Deleted vendor closeout for ${existing.vendorCommitment.description}`,
        projectId: existing.vendorCommitment.projectId,
        metadata: { action: "delete_vendor_closeout", closeoutId: id },
      });
    } catch (actErr) {
      logError(
        { route: "DELETE /api/wrap/vendor-closeouts/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/wrap/vendor-closeouts/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);

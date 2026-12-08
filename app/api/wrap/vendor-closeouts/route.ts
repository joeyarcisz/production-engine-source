import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import type { Prisma, VendorCloseoutState } from "@prisma/client";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const CLOSEOUT_STATES: readonly VendorCloseoutState[] = [
  "open",
  "reconciled",
  "closed",
  "reopened",
] as const;

const CreateSchema = z.object({
  vendorCommitmentId: z.string().min(1),
  finalInvoiceCents: z.number().int().nonnegative().optional(),
  // Same class as totalPaidCents above: the form posts this, the schema
  // dropped it, so the variance was never persisted on create.
  expectedVsActualCents: z.number().int().optional(),
  notes: z.string().optional(),
});

async function POSTInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const body = CreateSchema.parse(await request.json());

    const tenantId = requireTenant().tenantId;
    const commitment = await prisma.vendorCommitment.findFirst({
      where: { id: body.vendorCommitmentId, tenantId },
      select: {
        id: true,
        description: true,
        projectId: true,
        project: {
          select: { id: true, status: true, name: true, deletedAt: true },
        },
      },
    });
    if (!commitment) {
      return NextResponse.json(
        { error: "Vendor commitment not found" },
        { status: 404 },
      );
    }

    // The commitment exists; a closed project is a different answer from a
    // missing one. This used to fold both into "Vendor commitment not found",
    // which sent a producer looking for a record that was right there.
    const closed = await refuseIfProjectClosed(
      commitment.projectId,
      "open a vendor closeout",
    );
    if (closed) return closed;

    const closeout = await prisma.vendorCloseout.create({
      data: {
        tenantId,
        vendorCommitment: { connect: { id: body.vendorCommitmentId } },
        finalInvoiceCents: body.finalInvoiceCents ?? null,
        expectedVsActualCents: body.expectedVsActualCents ?? null,
        notes: body.notes ?? null,
      },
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
        type: "created",
        description: `Opened vendor closeout for ${commitment.description}`,
        projectId: commitment.projectId,
        metadata: {
          action: "create_vendor_closeout",
          closeoutId: closeout.id,
          vendorCommitmentId: body.vendorCommitmentId,
        },
      });
    } catch (actErr) {
      logError({ route: "POST /api/wrap/vendor-closeouts (activity)" }, actErr);
    }

    return NextResponse.json(closeout, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/wrap/vendor-closeouts" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GETInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const vendorCommitmentId =
    url.searchParams.get("vendorCommitmentId") ?? undefined;
  const stateParam = url.searchParams.get("state") ?? undefined;

  const state =
    stateParam && CLOSEOUT_STATES.includes(stateParam as VendorCloseoutState)
      ? (stateParam as VendorCloseoutState)
      : undefined;

  try {
    const where: Prisma.VendorCloseoutWhereInput = {
      tenantId: requireTenant().tenantId,
      ...(vendorCommitmentId ? { vendorCommitmentId } : {}),
      ...(state ? { state } : {}),
      ...(projectId
        ? { vendorCommitment: { projectId } }
        : {
            vendorCommitment: { project: { deletedAt: null } },
          }),
    };

    const closeouts = await prisma.vendorCloseout.findMany({
      where,
      include: {
        vendorCommitment: {
          include: {
            project: { select: { id: true, name: true, status: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return NextResponse.json(closeouts);
  } catch (error) {
    logError({ route: "GET /api/wrap/vendor-closeouts" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);

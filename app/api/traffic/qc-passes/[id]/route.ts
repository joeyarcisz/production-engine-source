/**
 * Ported from GLM Admin app/api/traffic/qc-passes/[id]/route.ts (donor commit
 * c3581116 lineage). PE differences, deliberate:
 *   - Handlers are wrapped in withTenantRoute (lib/route-tenant.ts) because the
 *     imperative enterTenantScope path does not survive an await on Node 22.
 *   - QCPass in PE has no `reviewerUser` relation, only the `reviewerUserId`
 *     scalar, so the donor's connect/disconnect dance becomes a plain write and
 *     the GET include drops the relation.
 *   - `waived` is intentionally excluded from PATCH: waiving has its own route,
 *     which records a reason and stamps the reviewer.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma, QCResult } from "@prisma/client";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const PATCH_RESULTS = ["passed", "failed"] as const;

const UpdateSchema = z.object({
  checklist: z.record(z.string(), z.unknown()).optional(),
  notes: z.string().nullable().optional(),
  reviewerName: z.string().nullable().optional(),
  reviewerUserId: z.string().nullable().optional(),
  result: z.enum(PATCH_RESULTS).optional(),
});

async function GETInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;

  try {
    // findFirst, not findUnique: a bare-id lookup must stay inside the tenant
    // filter the Prisma extension applies (lib/prisma.ts).
    const pass = await prisma.qCPass.findFirst({
      where: { id },
      include: {
        versionVariant: {
          select: {
            id: true,
            label: true,
            deliverableId: true,
            projectId: true,
            status: true,
          },
        },
      },
    });
    if (!pass) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(pass);
  } catch (error) {
    logError({ route: "GET /api/traffic/qc-passes/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;

  try {
    const existing = await prisma.qCPass.findFirst({
      where: { id },
      include: {
        versionVariant: { select: { id: true, projectId: true, label: true } },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.versionVariant.projectId,
      "update a QC pass",
    );
    if (closedRefusal) return closedRefusal;

    const body = UpdateSchema.parse(await request.json());

    const data: Prisma.QCPassUpdateInput = {};
    if (body.checklist !== undefined) {
      data.checklist = body.checklist as Prisma.InputJsonValue;
    }
    if (body.notes !== undefined) data.notes = body.notes;
    if (body.reviewerName !== undefined) data.reviewerName = body.reviewerName;
    if (body.reviewerUserId !== undefined) {
      data.reviewerUserId = body.reviewerUserId;
    }
    if (body.result !== undefined) {
      data.result = body.result as QCResult;
      data.completedAt = new Date();
    }

    const updated = await prisma.qCPass.update({ where: { id }, data });

    try {
      await logActivity({
        type: "updated",
        description: `Updated ${existing.round} QC pass on ${existing.versionVariant.label}`,
        projectId: existing.versionVariant.projectId,
        metadata: {
          action: "update_qc_pass",
          passId: id,
          ...(body.result !== undefined ? { result: body.result } : {}),
        },
      });
    } catch (actErr) {
      logError(
        { route: "PATCH /api/traffic/qc-passes/[id] (activity)" },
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
    logError({ route: "PATCH /api/traffic/qc-passes/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETEInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;

  try {
    const existing = await prisma.qCPass.findFirst({
      where: { id },
      include: {
        versionVariant: { select: { id: true, projectId: true, label: true } },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.versionVariant.projectId,
      "delete a QC pass",
    );
    if (closedRefusal) return closedRefusal;

    await prisma.qCPass.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: `Deleted ${existing.round} QC pass on ${existing.versionVariant.label}`,
        projectId: existing.versionVariant.projectId,
        metadata: { action: "delete_qc_pass", passId: id },
      });
    } catch (actErr) {
      logError(
        { route: "DELETE /api/traffic/qc-passes/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/traffic/qc-passes/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);

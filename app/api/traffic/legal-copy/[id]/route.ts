/**
 * One legal copy variant: read, correct, approve, remove.
 *
 * Two problems get fixed here, and the second one is not obvious.
 *
 * 1. The copy itself was write-once. A disclaimer with the wrong dosage or the
 *    wrong state list was permanent.
 *
 * 2. NOTHING IN THIS PRODUCT EVER SET `approvedAt`. The POST in ../route.ts
 *    accepts `approvedByUserId` and writes it, but leaves `approvedAt` null,
 *    and no other route touched the column. Meanwhile
 *    lib/release-readiness.ts:95 raises the blocker "Legal copy variants exist
 *    but none approved" whenever a version has copies and none is approved,
 *    and POST /api/traffic/versions/[id]/advance refuses `finishsafe ->
 *    releasesafe` on any blocker. So adding a legal copy (the correct,
 *    intended thing to do) permanently bricked the release ladder for that
 *    version, with no route anywhere that could unbrick it. The `approved`
 *    flag on this PATCH is the missing half.
 *
 * The delete rule and the withdraw-on-edit rule are in lib/traffic-guards.ts
 * with their reasoning; this file only enforces them.
 *
 * `versionVariantId` is not in the PATCH schema, so no client-supplied
 * relation FK reaches the write.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import {
  legalCopyDeleteBlock,
  legalCopyEditWithdrawsApproval,
} from "@/lib/traffic-guards";

const UpdateSchema = z.object({
  label: z.string().trim().min(1).optional(),
  bodyText: z.string().trim().min(1).optional(),
  substantiationUrl: z.string().nullable().optional(),
  /** true stamps the approval with the caller; false withdraws it. */
  approved: z.boolean().optional(),
});

/** findFirst, never findUnique: a bare-id lookup stays inside the tenant filter. */
function loadArgs(id: string) {
  return {
    where: { id },
    include: {
      versionVariant: {
        select: { id: true, label: true, projectId: true, status: true },
      },
    },
  } as const;
}

async function GETInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;

  try {
    const row = await prisma.legalCopyVariant.findFirst(loadArgs(id));
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(row);
  } catch (error) {
    logError({ route: "GET /api/traffic/legal-copy/[id]" }, error);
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
    const existing = await prisma.legalCopyVariant.findFirst(loadArgs(id));
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.versionVariant.projectId,
      "edit legal copy",
    );
    if (closedRefusal) return closedRefusal;

    const body = UpdateSchema.parse(await request.json());

    // Rewriting approved text without withdrawing the approval would leave the
    // row reading "approved" against words nobody approved.
    const withdraws = legalCopyEditWithdrawsApproval({
      approved: existing.approvedAt !== null,
      nextBodyText: body.bodyText,
      currentBodyText: existing.bodyText,
      approvalExplicitlySet: body.approved !== undefined,
    });

    const approval =
      body.approved === true
        ? { approvedAt: new Date(), approvedByUserId: auth.id }
        : body.approved === false || withdraws
          ? { approvedAt: null, approvedByUserId: null }
          : {};

    const row = await prisma.legalCopyVariant.update({
      where: { id },
      data: {
        ...(body.label !== undefined ? { label: body.label } : {}),
        ...(body.bodyText !== undefined ? { bodyText: body.bodyText } : {}),
        ...(body.substantiationUrl !== undefined
          ? { substantiationUrl: body.substantiationUrl }
          : {}),
        ...approval,
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: withdraws
          ? `Edited approved legal copy "${row.label}" on ${existing.versionVariant.label}; approval withdrawn`
          : `Updated legal copy "${row.label}" on ${existing.versionVariant.label}`,
        projectId: existing.versionVariant.projectId,
        metadata: {
          action: "update_legal_copy",
          legalCopyId: id,
          approvalWithdrawn: withdraws,
          ...(body.approved !== undefined ? { approved: body.approved } : {}),
        },
      });
    } catch (actErr) {
      logError(
        { route: "PATCH /api/traffic/legal-copy/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({
      ...row,
      // Named in the response, not just applied, so the caller can say it back
      // to the producer who did not ask for it.
      approvalWithdrawn: withdraws,
      ...(withdraws
        ? {
            note: "The approval was withdrawn because the approved text changed. Approve again when the new wording is signed off.",
          }
        : {}),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "PATCH /api/traffic/legal-copy/[id]" }, error);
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
    const existing = await prisma.legalCopyVariant.findFirst(loadArgs(id));
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.versionVariant.projectId,
      "delete legal copy",
    );
    if (closedRefusal) return closedRefusal;

    const otherApprovedOnVersion = await prisma.legalCopyVariant.count({
      where: {
        versionVariantId: existing.versionVariantId,
        id: { not: id },
        approvedAt: { not: null },
      },
    });

    const block = legalCopyDeleteBlock({
      approved: existing.approvedAt !== null,
      versionStatus: existing.versionVariant.status,
      otherApprovedOnVersion,
      versionLabel: existing.versionVariant.label,
    });
    if (block.blocked) {
      return NextResponse.json({ error: block.reason }, { status: 409 });
    }

    await prisma.legalCopyVariant.delete({ where: { id } });

    try {
      await logActivity({
        type: "updated",
        description: `Deleted legal copy "${existing.label}" from ${existing.versionVariant.label}`,
        projectId: existing.versionVariant.projectId,
        metadata: { action: "delete_legal_copy", legalCopyId: id },
      });
    } catch (actErr) {
      logError(
        { route: "DELETE /api/traffic/legal-copy/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/traffic/legal-copy/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);

/**
 * Ported from GLM Admin app/api/traffic/qc-passes/[id]/waive/route.ts.
 * PE differences, deliberate:
 *   - The donor read its own admin cookie by hand to get a session user. PE has
 *     no such cookie (the de-glm gate bans it), so requireAdminUser returns the
 *     session user directly and doubles as the auth gate.
 *   - QCPass has no `reviewerUser` relation in PE, so the reviewer is written to
 *     the `reviewerUserId` scalar.
 * Waiving is separate from PATCH on purpose: it demands a reason and can only
 * act on a pass that is still pending.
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

const WaiveSchema = z.object({
  waivedReason: z.string().trim().min(1),
});

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;

  try {
    const body = WaiveSchema.parse(await request.json());

    const existing = await prisma.qCPass.findFirst({
      where: { id },
      include: {
        versionVariant: { select: { id: true, projectId: true, label: true } },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    if (existing.result !== "pending") {
      return NextResponse.json(
        { error: "QC pass is already decided" },
        { status: 409 },
      );
    }

    const closedRefusal = await refuseIfProjectClosed(
      existing.versionVariant.projectId,
      "waive a QC pass",
    );
    if (closedRefusal) return closedRefusal;

    const updated = await prisma.qCPass.update({
      where: { id },
      data: {
        result: "waived",
        waivedReason: body.waivedReason,
        completedAt: new Date(),
        reviewerUserId: auth.id,
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: `Waived ${existing.round} QC pass on ${existing.versionVariant.label}`,
        projectId: existing.versionVariant.projectId,
        metadata: {
          action: "waive_qc_pass",
          passId: id,
          waivedReason: body.waivedReason,
        },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/traffic/qc-passes/[id]/waive (activity)" },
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
    logError({ route: "POST /api/traffic/qc-passes/[id]/waive" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);

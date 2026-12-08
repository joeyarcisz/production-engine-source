import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import type { Prisma, ProjectPhase } from "@prisma/client";
import { requireAdminUser } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { emitProjectUpdated } from "@/lib/api-v1/webhook-payloads";
import { canAdvancePhase } from "@/lib/project-phase-gate";
import { ALL_PHASES } from "@/lib/project-phase";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function POST_inner(request: Request, { params }: RouteContext) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const { id: projectId } = await params;

  let body: {
    targetPhase?: ProjectPhase;
    reason?: string;
    acknowledgedRisks?: unknown[];
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const targetPhase = body.targetPhase;
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  const acknowledgedRisks = Array.isArray(body.acknowledgedRisks)
    ? body.acknowledgedRisks
    : [];

  if (!targetPhase || !ALL_PHASES.includes(targetPhase)) {
    return NextResponse.json({ error: "targetPhase is required" }, { status: 400 });
  }

  if (reason.length < 8) {
    return NextResponse.json(
      { error: "Override reason must be specific." },
      { status: 400 },
    );
  }

  try {
    // PE seam: scoped bare-id lookup (findFirst, not findUnique).
    const existing = await prisma.project.findFirst({
      where: { id: projectId },
      select: { id: true, phase: true },
    });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const guidance = await canAdvancePhase(projectId, targetPhase);
    if (guidance.allowed) {
      return NextResponse.json(
        { error: "Phase movement is already available; use normal phase advancement.", phaseGate: guidance },
        { status: 400 },
      );
    }

    const override = await prisma.projectPhaseGateOverride.create({
      data: {
        projectId,
        // PE seam: explicit tenantId from the admin session (twin models
        // require it; the donor app is single-tenant).
        tenantId: auth.tenantId,
        // Twin Project.phase is nullable (rows predate the lifecycle); the
        // override's fromPhase column is non-null, so default to "brief".
        fromPhase: existing.phase ?? "brief",
        toPhase: targetPhase,
        reason,
        userId: auth.id,
        userLabel: auth.name,
        acknowledgedRisks: acknowledgedRisks as Prisma.InputJsonValue,
        gateResult: guidance.phaseGate as Prisma.InputJsonValue,
      },
    });

    // project_updated is queued in the same transaction as the phase move.
    const project = await prisma.$transaction(async (tx) => {
      const updated = await tx.project.update({
        where: { id: projectId },
        data: { phase: targetPhase },
      });
      await emitProjectUpdated(tx, projectId);
      return updated;
    });

    await logActivity({
      type: "updated",
      projectId,
      description: `Phase moved with guidance acknowledgement: ${existing.phase} to ${targetPhase}`,
      metadata: {
        action: "phase_guidance_acknowledgement",
        overrideId: override.id,
        from: existing.phase,
        to: targetPhase,
        reason,
        userId: auth.id,
        guidanceItems: guidance.blockers,
        phaseGate: guidance.phaseGate,
      } as unknown as Prisma.InputJsonValue,
    });

    return NextResponse.json({ project, override, phaseGate: guidance });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/phase-gate/override", projectId }, error);
    return NextResponse.json({ error: "Failed to record phase override" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);

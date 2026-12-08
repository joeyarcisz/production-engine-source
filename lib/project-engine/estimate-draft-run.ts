/**
 * Scope packet plus scenario estimate for one brief.
 *
 * Lifted out of the estimate-draft route so the same run can be driven two
 * ways. The route still awaits it, for a caller that wants the result in the
 * response. The start route hands it to `runAfter` and returns immediately, so
 * the producer lands on the brief workspace instead of watching a progress list
 * for the length of two model calls.
 *
 * Throws on failure. Both callers are responsible for resetting Brief.status,
 * because only they know whether anyone is still waiting on the answer.
 */
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  buildScenarioEstimateSanityCheck,
  extractScenarioTargetRange,
} from "@/lib/scenario-estimate-sanity";
import { generateEstimateForScenario } from "@/lib/scope-estimate-generation";
import { generateAndPersistScopePacket } from "@/lib/scope-packet-generation";
import type { ScopeIntelligenceProductionResult } from "@/lib/scope-intelligence-production";
import type { SessionUser } from "@/lib/admin-auth";

export class ScopePacketScenarioMissingError extends Error {
  constructor() {
    super(
      "Scope packet did not create a bid scenario. Regenerate the scope packet from the brief workspace.",
    );
    this.name = "ScopePacketScenarioMissingError";
  }
}

async function getActiveScopeSnapshotState(briefId: string): Promise<{
  snapshotId: string | null;
  producerCorrectionIsNewer: boolean;
}> {
  const brief = await prisma.brief.findFirst({
    where: { id: briefId },
    select: {
      scopeCorrectionAt: true,
      scopeSnapshots: {
        where: { supersededById: null },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, createdAt: true },
      },
    },
  });
  const snapshot = brief?.scopeSnapshots[0] ?? null;

  return {
    snapshotId: snapshot?.id ?? null,
    // Producer corrections are explicit instructions that the current scope read
    // is wrong. Generic Brief.updatedAt also changes during AI persistence and
    // metadata edits, so do not use it here as an automatic regeneration signal.
    producerCorrectionIsNewer: Boolean(
      snapshot &&
        brief?.scopeCorrectionAt &&
        brief.scopeCorrectionAt.getTime() > snapshot.createdAt.getTime(),
    ),
  };
}

async function pickEstimateScenario(briefId: string) {
  const scenarios = await prisma.bidScenario.findMany({
    where: { briefId },
    orderBy: { label: "asc" },
    select: {
      id: true,
      label: true,
      title: true,
      description: true,
      estimate: {
        select: {
          id: true,
          estimateNumber: true,
          // PE seam: integer cents (C2), where the donor carries Float dollars.
          totalCents: true,
          lineItems: { select: { id: true } },
        },
      },
    },
  });

  return (
    scenarios.find((scenario) => scenario.label === "B") ??
    scenarios.find((scenario) => scenario.label === "A") ??
    scenarios[0] ??
    null
  );
}

export async function runEstimateDraft({
  briefId,
  user,
}: {
  briefId: string;
  user: SessionUser;
}): Promise<Record<string, unknown>> {
  const activeScope = await getActiveScopeSnapshotState(briefId);
  let snapshotId = activeScope.snapshotId;
  let scopeIntelligence: ScopeIntelligenceProductionResult | null = null;

  if (!snapshotId || activeScope.producerCorrectionIsNewer) {
    // The packet is half the run. Saving it as `ready` told the workspace the
    // run was over while the estimate still had two minutes to go.
    const generated = await generateAndPersistScopePacket(briefId, {
      status: "analyzing",
    });
    snapshotId = generated.snapshotId;
    scopeIntelligence = generated.scopeIntelligence;
  }

  const scenario = await pickEstimateScenario(briefId);
  if (!scenario) throw new ScopePacketScenarioMissingError();

  if (scenario.estimate) {
    const scenarioTargetRange = extractScenarioTargetRange(scenario.description);
    const estimateSanityCheck = buildScenarioEstimateSanityCheck({
      scenarioLabel: scenario.label,
      targetRange: scenarioTargetRange,
      total: scenario.estimate.totalCents / 100,
    });
    await prisma.brief.update({
      where: { id: briefId },
      data: { status: "ready" },
    });

    return {
      ok: true,
      snapshotId,
      scenarioId: scenario.id,
      scenarioLabel: scenario.label,
      scenarioTitle: scenario.title,
      scopeIntelligenceV2: scopeIntelligence?.diagnostics ?? null,
      scopeIntelligenceV2HandoffUsed: Boolean(scopeIntelligence?.handoff),
      reusedExistingEstimate: true,
      estimateId: scenario.estimate.id,
      estimateNumber: scenario.estimate.estimateNumber,
      total: scenario.estimate.totalCents / 100,
      lineItemCount: scenario.estimate.lineItems.length,
      scenarioTargetRange,
      estimateSanityCheck,
    };
  }

  const estimate = await generateEstimateForScenario({
    briefId,
    scenarioId: scenario.id,
    user,
    generatedScopeIntelligenceHandoff: scopeIntelligence?.handoff ?? null,
  });

  await prisma.brief.update({
    where: { id: briefId },
    data: { status: "ready" },
  });

  return {
    ok: true,
    snapshotId,
    scenarioId: scenario.id,
    scenarioLabel: scenario.label,
    scenarioTitle: scenario.title,
    scopeIntelligenceV2: scopeIntelligence?.diagnostics ?? null,
    scopeIntelligenceV2HandoffUsed: Boolean(scopeIntelligence?.handoff),
    ...estimate,
  };
}

/**
 * Put the brief back where a producer can act on it after a failed run. The
 * background path relies on this too: nobody is watching a response there, so
 * a brief left at `analyzing` would sit inert until it aged past
 * SCOPE_RUN_MAX_MS.
 */
export async function resetBriefAfterFailedEstimateDraft(
  briefId: string,
  route: string,
): Promise<void> {
  try {
    await prisma.brief.update({
      where: { id: briefId },
      data: { status: "draft" },
    });
  } catch (resetError) {
    logError({ route: `${route} (reset)` }, resetError);
  }
}

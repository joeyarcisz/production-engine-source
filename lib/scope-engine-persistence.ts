import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { requireTenant } from "./tenant-context";
import type { ScopePacketToolInput } from "./scope-engine-types";
import type { ScopeIntelligenceV2 } from "./scope-intelligence-v2";

function normalizePersistedShootDays(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.max(1, Math.ceil(value));
}

/**
 * A packet with no bid scenarios has nothing to price. Saving it used to
 * succeed, after which every estimate run threw ScopePacketScenarioMissingError
 * and the brief bounced back to draft with a snapshot but no scenarios. Refuse
 * at the write so the failure is one clear message with a regenerate.
 */
export class ScopePacketWithoutScenariosError extends Error {
  constructor() {
    super(
      "The scope packet came back without bid scenarios. Regenerate the scope packet.",
    );
    this.name = "ScopePacketWithoutScenariosError";
  }
}

export async function persistScopePacket({
  briefId,
  packet,
  model,
  scopeIntelligenceV2,
  status = "ready",
}: {
  briefId: string;
  packet: ScopePacketToolInput;
  model?: string;
  scopeIntelligenceV2?: ScopeIntelligenceV2 | null;
  /**
   * Where the brief lands once the packet is saved. The estimate-draft run
   * passes `analyzing` because its estimate is still generating, and a brief
   * that reads `ready` with no estimate stops the workspace from refreshing.
   */
  status?: "ready" | "analyzing";
}) {
  if (packet.bidScenarios.length === 0) {
    throw new ScopePacketWithoutScenariosError();
  }
  // tx type is inferred from prisma's extended `$transaction` signature.
  // Don't annotate it explicitly with `Prisma.TransactionClient`: that's
  // the unextended type and won't match.
  // PE seam: nested child creates need explicit tenantId (NOT NULL; the
  // scoped extension stamps only top-level data), and PE's snapshot spine
  // requires version/status/payload.
  const { tenantId } = requireTenant();
  return prisma.$transaction(async (tx) => {
    const priorSnapshots = await tx.scopeSnapshot.findMany({
      where: { briefId, supersededById: null },
      select: { id: true },
    });
    const latest = await tx.scopeSnapshot.findFirst({
      where: { briefId },
      orderBy: { version: "desc" },
      select: { version: true },
    });

    const snapshot = await tx.scopeSnapshot.create({
      data: {
        tenantId,
        briefId,
        version: (latest?.version ?? 0) + 1,
        status: "READY",
        payload: packet as unknown as Prisma.InputJsonValue,
        confidence: packet.confidence,
        summary: packet.summary,
        market: packet.market,
        projectType: packet.projectType,
        shootDays: normalizePersistedShootDays(packet.shootDays),
        model: model ?? null,
        scopeIntelligenceV2: scopeIntelligenceV2
          ? (scopeIntelligenceV2 as unknown as Prisma.InputJsonValue)
          : undefined,
        assumptions: {
          create: packet.assumptions.map((a, i) => ({ tenantId, text: a.text, sortOrder: i })),
        },
        exclusions: {
          create: packet.exclusions.map((e, i) => ({ tenantId, text: e.text, sortOrder: i })),
        },
        risks: {
          create: packet.risks.map((r) => ({
            tenantId,
            text: r.text,
            severity: r.severity,
            mitigation: r.mitigation ?? null,
          })),
        },
        deliverableMatrix: {
          create: { tenantId, rows: packet.deliverableMatrix.rows as unknown as Prisma.InputJsonValue },
        },
      },
    });

    if (priorSnapshots.length > 0) {
      await tx.scopeSnapshot.updateMany({
        where: { id: { in: priorSnapshots.map((s) => s.id) } },
        data: { supersededById: snapshot.id, status: "SUPERSEDED" },
      });
    }

    // BidScenario rows are the current scope's scenario list. Estimate rows can
    // remain as history, but a changed or dropped scenario must not keep pointing
    // at stale pricing from an older scope packet.
    const existingScenarios = await tx.bidScenario.findMany({
      where: { briefId },
      select: { id: true, label: true, title: true, description: true, estimateId: true },
    });
    const incomingLabels = new Set(packet.bidScenarios.map((s) => s.label));
    const scenariosToDelete = existingScenarios.filter(
      (s) => !incomingLabels.has(s.label),
    );
    if (scenariosToDelete.length > 0) {
      await tx.bidScenario.deleteMany({
        where: { id: { in: scenariosToDelete.map((s) => s.id) } },
      });
    }
    for (const s of packet.bidScenarios) {
      const existing = existingScenarios.find((e) => e.label === s.label);
      if (existing) {
        const description = s.description ?? null;
        const scenarioChanged =
          existing.title !== s.title || existing.description !== description;
        const data: Prisma.BidScenarioUpdateInput = {
          title: s.title,
          description,
          ...(scenarioChanged
            ? {
                ...(existing.estimateId ? { estimate: { disconnect: true } } : {}),
                totalCents: 0,
                tenantId,
              }
            : {}),
        };
        await tx.bidScenario.update({
          where: { id: existing.id },
          data,
        });
      } else {
        await tx.bidScenario.create({
          data: {
            briefId,
            label: s.label,
            title: s.title,
            description: s.description ?? null,
            totalCents: 0,
                tenantId,
          },
        });
      }
    }

    await tx.brief.update({
      where: { id: briefId },
      data: { status, title: packet.title },
    });

    return snapshot;
  });
}

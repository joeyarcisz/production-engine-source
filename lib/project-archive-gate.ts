import { prisma } from "@/lib/prisma";
import { getWrapProject } from "@/lib/wrap-access";

export type ArchiveGateCategory = "phase" | "billing" | "packet";

export interface ArchiveGateCheck {
  name: string;
  passed: boolean;
  details?: string;
  category: ArchiveGateCategory;
  blocking: boolean;
}

export interface ArchiveGates {
  canClose: boolean;
  checks: ArchiveGateCheck[];
}

const SNAPSHOT_FRESHNESS_MS = 24 * 60 * 60 * 1000;

/**
 * Structured close/archive guidance for a project. Mirrors the advisory context
 * in POST /api/wrap/projects/[id]/close so the UI can render a live checklist
 * without duplicating check logic in JSX.
 *
 * Source of truth for the billing sub-checks is the latest
 * BillingReadinessSnapshot. This function does NOT recompute them, because
 * running the snapshot is an explicit operator action that creates an audit
 * trail.
 *
 * Loads through `getWrapProject`, not `getActiveProject`. Close writes
 * `deletedAt`, and `getActiveProject` filters that out, so an already-closed
 * project would come back as "not found" and the "already closed" check below
 * could never fire: the gate would report the wrong reason for refusing.
 */
export async function getProjectArchiveGates(
  projectId: string,
): Promise<ArchiveGates> {
  const project = await getWrapProject(projectId);
  if (!project) {
    return {
      canClose: false,
      checks: [
        {
          name: "Project not found",
          passed: false,
          category: "phase",
          blocking: true,
        },
      ],
    };
  }

  const checks: ArchiveGateCheck[] = [];

  const alreadyClosed = project.phase === "closed";
  checks.push({
    name: "Project not already closed",
    passed: !alreadyClosed,
    details: alreadyClosed
      ? "Phase is already 'closed'. Nothing to do."
      : undefined,
    category: "phase",
    blocking: alreadyClosed,
  });

  const latestSnapshot = await prisma.billingReadinessSnapshot.findFirst({
    where: { projectId },
    orderBy: { runAt: "desc" },
    select: { id: true, ready: true, runAt: true, checksJson: true },
  });

  const now = new Date();

  if (!latestSnapshot) {
    checks.push({
      name: "Billing readiness check run",
      passed: false,
      details: "Run the billing readiness check from the Wrap landing page.",
      category: "billing",
      blocking: false,
    });
  } else {
    const age = now.getTime() - latestSnapshot.runAt.getTime();
    const isStale = age > SNAPSHOT_FRESHNESS_MS;

    checks.push({
      name: "Billing readiness snapshot is fresh (within 24 hours)",
      passed: !isStale,
      details: isStale
        ? `Last snapshot is ${Math.round(age / (60 * 60 * 1000))}h old. Re-run the check.`
        : undefined,
      category: "billing",
      blocking: false,
    });

    if (!isStale) {
      if (latestSnapshot.ready) {
        checks.push({
          name: "Billing readiness looks good",
          passed: true,
          category: "billing",
          blocking: false,
        });
      } else {
        const snapshotChecks = Array.isArray(latestSnapshot.checksJson)
          ? (latestSnapshot.checksJson as unknown as Array<{
              name: string;
              passed: boolean;
              details?: string;
              blocking?: boolean;
            }>)
          : [];
        const openItems = snapshotChecks.filter((c) => !c.passed);
        if (openItems.length === 0) {
          checks.push({
            name: "Billing readiness needs review",
            passed: false,
            category: "billing",
            blocking: false,
          });
        } else {
          for (const b of openItems) {
            checks.push({
              name: b.name,
              passed: false,
              details: b.details,
              category: "billing",
              blocking: false,
            });
          }
        }
      }
    }
  }

  const wrapPacketCount = await prisma.wrapPacket.count({
    where: { projectId },
  });
  checks.push({
    name: "Wrap packet compiled",
    passed: wrapPacketCount > 0,
    details:
      wrapPacketCount === 0
        ? "Compile a wrap packet from the Wrap landing page."
        : undefined,
    category: "packet",
    blocking: false,
  });

  const canClose = checks.every((c) => c.passed || !c.blocking);

  return { canClose, checks };
}

import type {
  CollectionStage,
  PayrollCloseoutState,
  VendorPaymentState,
} from "@prisma/client";
import {
  computeActualizationSummary,
  type ActualizationSummaryResult,
} from "./actualization-summary";
import { computeBillingReadiness } from "./billing-readiness";
import { prisma } from "./prisma";
import { getActiveProject } from "./project-utils";

/**
 * KB-canonical "preserve set" categories. Every wrap packet should have at
 * least one ArchiveRecord with each of these categories marked in its
 * `preserveSet` JSON array, or the gap shows up in missingDocumentation.
 *
 * Exported so the Phase 8 UI can re-use the canonical list when building
 * the archive-record form picker.
 */
export const WRAP_PRESERVE_SET_CATEGORIES = [
  "budget",
  "cos",
  "matrix",
  "rights",
  "schedule",
  "dprs",
  "delivery_log",
  "masters",
  "archive_note",
] as const;

export type WrapPreserveSetCategory =
  (typeof WRAP_PRESERVE_SET_CATEGORIES)[number];

export interface WrapPacketContent {
  project: { id: string; title: string; phase: string };
  // §1 final actual status
  finalActualStatus: ActualizationSummaryResult | null;
  // §2 approved extras (change orders)
  approvedExtras: Array<{
    id: string;
    title: string;
    number: string;
    status: string;
    approvedAt: Date | null;
  }>;
  // §3 vendor invoice status
  vendorInvoiceStatus: {
    total: number;
    byState: Record<VendorPaymentState | "unpaid", number>;
  };
  // §4 payroll close status
  payrollCloseStatus: {
    state: PayrollCloseoutState;
    closedAt: Date | null;
    totalPaidCents: number | null;
  } | null;
  // §5 missing documentation
  missingDocumentation: string[];
  // §6 collection notes
  collectionNotes: Array<{
    id: string;
    stage: CollectionStage;
    amountOutstandingCents: number;
    note: string;
    followUpAt: Date | null;
  }>;
  // §7 unresolved rights
  unresolvedRights: Array<{
    id: string;
    mediaScope: string;
    territory: string;
    endsAt: Date;
    hasActiveHold: boolean;
  }>;
  // §8 delivery log
  deliveryLog: Array<{
    receiptId: string;
    deliverableTitle: string;
    versionLabel: string;
    destination: string;
    deliveredAt: Date;
  }>;
  // §9 archive locations
  archiveLocations: Array<{
    id: string;
    kind: string;
    label: string;
    path: string;
    preserveSet: WrapPreserveSetCategory[];
    verifiedAt: Date | null;
  }>;
  // §10 billing recommendation
  billingRecommendation: {
    ready: boolean;
    blockingCount: number;
    warningCount: number;
  };
  compiledAt: Date;
}

/**
 * Compiles the KB 10-section wrap packet for a project. Throws if the
 * project is archived: wrap packets are an artifact of closeout, and
 * archived projects should not be re-compiled.
 */
export async function compileWrapPacket(
  projectId: string,
): Promise<WrapPacketContent> {
  const project = await getActiveProject(projectId, {
    select: {
      id: true,
      name: true,
      phase: true,
      status: true,
      deletedAt: true,
    },
  });
  if (!project) {
    throw new Error(`Project ${projectId} not found`);
  }
  if (project.deletedAt !== null) {
    throw new Error(
      `Project ${projectId} is archived; wrap packets cannot be compiled for archived projects.`,
    );
  }
  return buildWrapPacketContent(project);
}

/**
 * The ten sections themselves, read from the project's records with no
 * check on whether the project is still open. Everything user-facing goes
 * through {@link compileWrapPacket}, which refuses a closed job. The example
 * seeder calls this directly for its closed example job, to write the packet
 * as it stood when the job was closed, from the same code the Compile button
 * runs.
 */
export async function buildWrapPacketContent(project: {
  id: string;
  name: string;
  phase: string | null;
}): Promise<WrapPacketContent> {
  const projectId = project.id;
  const [
    actualSummary,
    changeOrders,
    invoices,
    payrollCloseout,
    archiveRecords,
    learningCapture,
    collectionNotes,
    rightsWindows,
    deliveryReceipts,
    billingReadiness,
  ] = await Promise.all([
    prisma.actualizationEntry
      .count({ where: { projectId } })
      .then(async (n) =>
        n > 0 ? await computeActualizationSummary(projectId) : null,
      ),
    prisma.changeOrder.findMany({
      where: { projectId, status: "approved" },
      select: {
        id: true,
        title: true,
        number: true,
        status: true,
        approvedAt: true,
      },
      orderBy: { approvedAt: "asc" },
    }),
    prisma.vendorInvoice.findMany({
      where: { purchaseOrder: { projectId } },
      select: {
        id: true,
        paymentStatuses: {
          select: { state: true },
          take: 1,
          orderBy: { updatedAt: "desc" },
        },
      },
    }),
    prisma.payrollCloseout.findFirst({
      where: { projectId },
      select: { state: true, closedAt: true, totalPaidCents: true },
    }),
    prisma.archiveRecord.findMany({
      where: { projectId },
      select: {
        id: true,
        kind: true,
        label: true,
        path: true,
        preserveSet: true,
        verifiedAt: true,
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.learningCapture.findFirst({
      where: { projectId },
      select: { whatFailed: true, whatChangesNextTime: true },
    }),
    prisma.collectionNote.findMany({
      where: { projectId },
      select: {
        id: true,
        stage: true,
        amountOutstandingCents: true,
        note: true,
        followUpAt: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.rightsWindow.findMany({
      where: { projectId, endsAt: { gt: new Date() } },
      select: {
        id: true,
        mediaScope: true,
        territory: true,
        endsAt: true,
        deliverable: {
          select: {
            releaseHolds: {
              where: { releasedAt: null },
              select: { id: true },
            },
          },
        },
      },
    }),
    prisma.deliveryReceipt.findMany({
      where: { trafficPackage: { versionVariant: { projectId } } },
      select: {
        id: true,
        destination: true,
        deliveredAt: true,
        trafficPackage: {
          select: {
            versionVariant: {
              select: {
                label: true,
                deliverable: { select: { title: true } },
              },
            },
          },
        },
      },
      orderBy: { deliveredAt: "asc" },
    }),
    computeBillingReadiness(projectId),
  ]);

  // §3: vendor invoice status buckets
  const byState: Record<VendorPaymentState | "unpaid", number> = {
    pending: 0,
    scheduled: 0,
    paid: 0,
    disputed: 0,
    voided: 0,
    unpaid: 0,
  };
  for (const inv of invoices) {
    const state = inv.paymentStatuses[0]?.state;
    if (state) {
      byState[state] += 1;
    } else {
      byState.unpaid += 1;
    }
  }

  // §5: missing documentation
  const seenCategories = new Set<string>();
  for (const r of archiveRecords) {
    const raw = r.preserveSet;
    if (Array.isArray(raw)) {
      for (const entry of raw) {
        if (typeof entry === "string") seenCategories.add(entry);
      }
    }
  }
  const missingDocumentation: string[] = [];
  for (const cat of WRAP_PRESERVE_SET_CATEGORIES) {
    if (!seenCategories.has(cat)) {
      missingDocumentation.push(`archive:${cat}`);
    }
  }
  if (!learningCapture || !learningCapture.whatFailed?.trim()) {
    missingDocumentation.push("learning:whatFailed");
  }
  if (!learningCapture || !learningCapture.whatChangesNextTime?.trim()) {
    missingDocumentation.push("learning:whatChangesNextTime");
  }

  const unresolvedRights = rightsWindows.map((rights) => ({
    id: rights.id,
    mediaScope: rights.mediaScope,
    territory: rights.territory,
    endsAt: rights.endsAt,
    hasActiveHold: rights.deliverable.releaseHolds.length > 0,
  }));

  const deliveryLog = deliveryReceipts.map((receipt) => ({
    receiptId: receipt.id,
    deliverableTitle:
      receipt.trafficPackage.versionVariant.deliverable.title,
    versionLabel: receipt.trafficPackage.versionVariant.label,
    destination: receipt.destination,
    deliveredAt: receipt.deliveredAt,
  }));

  // §9: archive locations
  const archiveLocations = archiveRecords.map((r) => ({
    id: r.id,
    kind: r.kind,
    label: r.label,
    path: r.path,
    preserveSet: Array.isArray(r.preserveSet)
      ? r.preserveSet.filter(
          (v): v is WrapPreserveSetCategory =>
            typeof v === "string" &&
            (WRAP_PRESERVE_SET_CATEGORIES as readonly string[]).includes(v),
        )
      : [],
    verifiedAt: r.verifiedAt,
  }));

  return {
    project: {
      id: project.id,
      title: project.name,
      phase: project.phase ?? "unknown",
    },
    finalActualStatus: actualSummary,
    approvedExtras: changeOrders.map((co) => ({
      id: co.id,
      title: co.title,
      number: co.number,
      status: co.status,
      approvedAt: co.approvedAt,
    })),
    vendorInvoiceStatus: {
      total: invoices.length,
      byState,
    },
    payrollCloseStatus: payrollCloseout
      ? {
          state: payrollCloseout.state,
          closedAt: payrollCloseout.closedAt,
          totalPaidCents: payrollCloseout.totalPaidCents,
        }
      : null,
    missingDocumentation,
    collectionNotes,
    unresolvedRights,
    deliveryLog,
    archiveLocations,
    billingRecommendation: {
      ready: billingReadiness.ready,
      blockingCount: billingReadiness.blockingCount,
      warningCount: billingReadiness.warningCount,
    },
    compiledAt: new Date(),
  };
}

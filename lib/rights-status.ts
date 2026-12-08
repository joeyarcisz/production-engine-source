import { prisma } from "./prisma";

/**
 * KB "Rights status grid" (line 1260):
 * element, status, cleared scope, missing item, owner
 * across talent, music, stock / stills, creator rights, AI permissions, legal review.
 *
 * v1 pragmatism: some source tables are not yet formalized. Where a category
 * has no record at all, return `not_applicable` rather than `missing`, we do
 * not know it is required.
 */
export type RightsElementKind =
  | "talent"
  | "music"
  | "stock_stills"
  | "creator"
  | "ai_permissions"
  | "legal_review";

export interface RightsElementStatus {
  kind: RightsElementKind;
  status: "cleared" | "pending" | "missing" | "not_applicable";
  clearedScope: string | null;
  missingItem: string | null;
  owner: string | null;
}

export interface RightsGrid {
  deliverableId: string;
  elements: RightsElementStatus[];
  allCleared: boolean;
  blockingCount: number;
}

/**
 * Compile the rights grid for a Deliverable by aggregating evidence across
 * related tables. Each element returns one row.
 */
export async function compileRightsGrid(
  deliverableId: string,
): Promise<RightsGrid> {
  const deliverable = await prisma.deliverable.findFirst({
    where: { id: deliverableId },
    select: {
      id: true,
      projectId: true,
      notes: true,
      project: { select: { status: true, deletedAt: true } },
    },
  });

  // Honour the archive-filter doctrine (CLAUDE.md patterns). If the deliverable
  // belongs to an archived project, return an empty grid rather than leaking
  // archived-project rights data through direct URL manipulation. The optional
  // chain keeps thin test fixtures from needing to mock the nested project.
  // Treat undefined (thin test fixture without nested project) as "not deleted"
  // so v1 unit tests don't have to mock the nested project shape. Real prod
  // queries always have project loaded via the select above.
  if (!deliverable || deliverable.project?.deletedAt != null) {
    return {
      deliverableId,
      elements: [],
      allCleared: false,
      blockingCount: 0,
    };
  }

  const elements: RightsElementStatus[] = [];

  // Talent: check Bookings with resourceType "cast_member" for the project
  // and whether a DealMemo exists for each.
  const castBookings = await prisma.booking.findMany({
    where: {
      projectId: deliverable.projectId,
      resourceType: "PERSON",
      status: { not: "CANCELLED" },
    },
    include: { dealMemos: true },
  });
  if (castBookings.length === 0) {
    elements.push({
      kind: "talent",
      status: "not_applicable",
      clearedScope: null,
      missingItem: null,
      owner: null,
    });
  } else {
    const cleared = castBookings.filter((b) => b.dealMemos.length > 0);
    const missing = castBookings.length - cleared.length;
    elements.push({
      kind: "talent",
      status: missing === 0 ? "cleared" : "pending",
      clearedScope:
        cleared.length > 0
          ? `${cleared.length} talent booking${cleared.length === 1 ? "" : "s"} have deal memos`
          : null,
      missingItem:
        missing > 0
          ? `${missing} talent booking${missing === 1 ? "" : "s"} missing deal memo`
          : null,
      owner: null,
    });
  }

  // Music: v1 heuristic on deliverable.notes; no standalone music rights table yet.
  // If notes mention "music", we flag pending (honest v1 signal); otherwise not_applicable.
  const notesLower = (deliverable.notes ?? "").toLowerCase();
  const musicMentioned = notesLower.includes("music");
  elements.push({
    kind: "music",
    status: musicMentioned ? "pending" : "not_applicable",
    clearedScope: null,
    missingItem: musicMentioned
      ? "Music cue sheet / license not yet tracked (v1)"
      : null,
    owner: null,
  });

  // Stock / stills: v1 stub, no tracking table yet, always not_applicable.
  elements.push({
    kind: "stock_stills",
    status: "not_applicable",
    clearedScope: null,
    missingItem: null,
    owner: null,
  });

  // Creator rights: look at InfluencerDeliverable via ProjectCast for the project.
  // v1: cleared when any InfluencerDeliverable has contentApprovedAt set.
  const creatorDeliverables = await prisma.influencerDeliverable.findMany({
    where: { projectCast: { projectId: deliverable.projectId } },
    select: { contentApprovedAt: true, captionApprovedAt: true },
  });
  if (creatorDeliverables.length === 0) {
    elements.push({
      kind: "creator",
      status: "not_applicable",
      clearedScope: null,
      missingItem: null,
      owner: null,
    });
  } else {
    const approvedCount = creatorDeliverables.filter(
      (d) => d.contentApprovedAt !== null,
    ).length;
    const pendingCount = creatorDeliverables.length - approvedCount;
    elements.push({
      kind: "creator",
      status:
        pendingCount === 0
          ? "cleared"
          : approvedCount > 0
            ? "pending"
            : "missing",
      clearedScope:
        approvedCount > 0
          ? `${approvedCount} creator deliverable${approvedCount === 1 ? "" : "s"} approved`
          : null,
      missingItem:
        pendingCount > 0
          ? `${pendingCount} creator deliverable${pendingCount === 1 ? "" : "s"} awaiting approval`
          : null,
      owner: null,
    });
  }

  // AI permissions: v1, no aiPermission field on Brief yet; always not_applicable.
  elements.push({
    kind: "ai_permissions",
    status: "not_applicable",
    clearedScope: null,
    missingItem: null,
    owner: null,
  });

  // Legal review: LegalCopyVariant.approvedAt across the deliverable's version variants.
  const legalCopies = await prisma.legalCopyVariant.findMany({
    where: { versionVariant: { deliverableId } },
    select: { approvedAt: true, label: true },
  });
  if (legalCopies.length === 0) {
    elements.push({
      kind: "legal_review",
      status: "not_applicable",
      clearedScope: null,
      missingItem: null,
      owner: null,
    });
  } else {
    const approved = legalCopies.filter((l) => l.approvedAt !== null).length;
    const pending = legalCopies.length - approved;
    elements.push({
      kind: "legal_review",
      status:
        pending === 0 ? "cleared" : approved > 0 ? "pending" : "missing",
      clearedScope:
        approved > 0
          ? `${approved} legal copy variant${approved === 1 ? "" : "s"} approved`
          : null,
      missingItem:
        pending > 0
          ? `${pending} legal copy variant${pending === 1 ? "" : "s"} awaiting legal approval`
          : null,
      owner: null,
    });
  }

  const blockingCount = elements.filter(
    (e) => e.status === "pending" || e.status === "missing",
  ).length;
  const allCleared = elements.every(
    (e) => e.status === "cleared" || e.status === "not_applicable",
  );

  return {
    deliverableId,
    elements,
    allCleared,
    blockingCount,
  };
}

import type { CollectionStage, Prisma } from "@prisma/client";
import { EXCLUDE_EXAMPLE_PROJECT_WHERE } from "./example-project";
import { OPEN_OR_CLOSED_PROJECT_WHERE } from "./project-phase";
import { prisma } from "./prisma";

export interface CollectionsAging {
  current: number;
  aging_30: number;
  aging_60: number;
  aging_90: number;
  aging_over: number;
  writtenOff: number;
  paid: number;
  /**
   * Integer CENTS. The name carries the unit because the comment on
   * compileAgingSnapshot did not: every one of the four call sites read this
   * as dollars and rendered receivables at a hundred times their value.
   */
  totalOutstandingCents: number;
}

const MS_PER_DAY = 86_400_000;

/**
 * Pure date-math helper that maps an invoice timeline onto the KB aging
 * bucket enum. `paidAt` and `writeOffAt` override the aging buckets,
 * with `paidAt` winning a tie when both are set.
 *
 * Boundaries are inclusive on the low end:
 *   days <= 0      -> current
 *   1  <= days <= 30 -> aging_30
 *   31 <= days <= 60 -> aging_60
 *   61 <= days <= 90 -> aging_90
 *   days >= 91     -> aging_over
 */
export function computeAgingStage(
  invoiceSentAt: Date | null,
  paidAt: Date | null,
  writeOffAt: Date | null,
  now: Date = new Date(),
): CollectionStage {
  if (paidAt) return "paid";
  if (writeOffAt) return "written_off";
  if (!invoiceSentAt) return "current";
  const days = Math.floor(
    (now.getTime() - invoiceSentAt.getTime()) / MS_PER_DAY,
  );
  if (days <= 0) return "current";
  if (days <= 30) return "aging_30";
  if (days <= 60) return "aging_60";
  if (days <= 90) return "aging_90";
  return "aging_over";
}

/**
 * Reads CollectionNote rows (optionally scoped to one project) and rolls
 * them up into the KB aging bucket summary. When no projectId is supplied
 * the query keeps open jobs and jobs finished through Close project, which
 * stamps deletedAt but may still be owed money, and leaves out projects moved
 * to Deleted and the example projects, whose fictional receivable would
 * otherwise sit in the workspace's Outstanding total. One project's own
 * snapshot still counts its notes, example or not.
 *
 * `totalOutstandingCents` sums `amountOutstandingCents` for notes that are neither
 * paid nor written_off, the active receivable.
 */
export async function compileAgingSnapshot(
  options: { projectId?: string } = {},
): Promise<CollectionsAging> {
  const where: Prisma.CollectionNoteWhereInput = options.projectId
    ? { projectId: options.projectId }
    : {
        project: {
          ...OPEN_OR_CLOSED_PROJECT_WHERE,
          ...EXCLUDE_EXAMPLE_PROJECT_WHERE,
        },
      };

  const notes = await prisma.collectionNote.findMany({
    where,
    select: { stage: true, amountOutstandingCents: true },
  });

  const snapshot: CollectionsAging = {
    current: 0,
    aging_30: 0,
    aging_60: 0,
    aging_90: 0,
    aging_over: 0,
    writtenOff: 0,
    paid: 0,
    totalOutstandingCents: 0,
  };

  for (const n of notes) {
    switch (n.stage) {
      case "current":
        snapshot.current += 1;
        snapshot.totalOutstandingCents += n.amountOutstandingCents;
        break;
      case "aging_30":
        snapshot.aging_30 += 1;
        snapshot.totalOutstandingCents += n.amountOutstandingCents;
        break;
      case "aging_60":
        snapshot.aging_60 += 1;
        snapshot.totalOutstandingCents += n.amountOutstandingCents;
        break;
      case "aging_90":
        snapshot.aging_90 += 1;
        snapshot.totalOutstandingCents += n.amountOutstandingCents;
        break;
      case "aging_over":
        snapshot.aging_over += 1;
        snapshot.totalOutstandingCents += n.amountOutstandingCents;
        break;
      case "written_off":
        snapshot.writtenOff += 1;
        break;
      case "paid":
        snapshot.paid += 1;
        break;
    }
  }

  return snapshot;
}

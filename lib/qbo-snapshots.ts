import type { QboSnapshotType } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export interface QboSnapshotRow<TComputed = Record<string, unknown>> {
  id: string;
  snapshotType: QboSnapshotType;
  computed: TComputed;
  fetchedAt: string;
  staleAfter: string;
  isStale: boolean;
}

export async function getLatestQboSnapshot<
  TComputed = Record<string, unknown>,
>(kind: QboSnapshotType): Promise<QboSnapshotRow<TComputed> | null> {
  const row = await prisma.qboSnapshot.findFirst({
    where: { snapshotType: kind },
    orderBy: { fetchedAt: "desc" },
    select: {
      id: true,
      snapshotType: true,
      computed: true,
      fetchedAt: true,
      staleAfter: true,
    },
  });
  if (!row) return null;
  return {
    id: row.id,
    snapshotType: row.snapshotType,
    computed: row.computed as TComputed,
    fetchedAt: row.fetchedAt.toISOString(),
    staleAfter: row.staleAfter.toISOString(),
    isStale: row.staleAfter.getTime() < Date.now(),
  };
}

export async function getLatestQboSnapshots(
  kinds: QboSnapshotType[],
): Promise<Partial<Record<QboSnapshotType, QboSnapshotRow>>> {
  const results = await Promise.all(kinds.map(getLatestQboSnapshot));
  const snapshots: Partial<Record<QboSnapshotType, QboSnapshotRow>> = {};
  for (const [index, result] of results.entries()) {
    if (result) snapshots[kinds[index]] = result;
  }
  return snapshots;
}

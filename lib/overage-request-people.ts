import { prisma } from "@/lib/prisma";

/**
 * Attach the people to an overage request.
 *
 * An overage request is a budget-overrun approval ladder, so who raised it,
 * who moved it a step and who signed it off is the accountability record. The
 * ids are stored as bare columns rather than relations, so a route cannot
 * `include` them and has to look them up.
 *
 * The detail route did that. The list route returned
 * `openedByUser: null, resolvedByUser: null` and a null on every transition,
 * hardcoded. The Budget tab is the only place the card is rendered and it
 * reads the list, so "Opened by", "Resolved by" and the name beside each
 * ladder step were unreachable everywhere in the product while the correct
 * implementation sat in a route with no UI on it.
 *
 * One lookup for a whole page of requests, so this does not add a query per
 * row.
 */

export type OverageActor = { id: string; name: string | null };

type WithActors = {
  openedByUserId: string | null;
  resolvedByUserId: string | null;
  transitions: Array<{ transitionedByUserId: string | null }>;
};

type WithActorsAttached<T extends WithActors> = T & {
  openedByUser: OverageActor | null;
  resolvedByUser: OverageActor | null;
  transitions: Array<T["transitions"][number] & { transitionedByUser: OverageActor | null }>;
};

/** Every account id a page of requests refers to, deduped. */
export function overageActorIds(rows: WithActors[]): string[] {
  const ids = new Set<string>();
  for (const row of rows) {
    if (row.openedByUserId) ids.add(row.openedByUserId);
    if (row.resolvedByUserId) ids.add(row.resolvedByUserId);
    for (const transition of row.transitions) {
      if (transition.transitionedByUserId) ids.add(transition.transitionedByUserId);
    }
  }
  return [...ids];
}

export function mapOverageActors<T extends WithActors>(
  rows: T[],
  byId: Map<string, OverageActor>,
): Array<WithActorsAttached<T>> {
  // A deleted account leaves the id behind, so a miss is null and the card
  // simply omits the line rather than printing a raw cuid at a producer.
  const lookup = (id: string | null) => (id ? byId.get(id) ?? null : null);
  return rows.map((row) => ({
    ...row,
    openedByUser: lookup(row.openedByUserId),
    resolvedByUser: lookup(row.resolvedByUserId),
    transitions: row.transitions.map((transition) => ({
      ...transition,
      transitionedByUser: lookup(transition.transitionedByUserId),
    })),
  }));
}

export async function attachOverageActors<T extends WithActors>(
  rows: T[],
): Promise<Array<WithActorsAttached<T>>> {
  const ids = overageActorIds(rows);
  const users = ids.length
    ? await prisma.authUser.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true },
      })
    : [];
  return mapOverageActors(rows, new Map(users.map((user) => [user.id, user])));
}

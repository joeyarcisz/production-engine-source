/**
 * Where an estimate line sits, and how it stays there.
 *
 * Order lives in `EstimateLineItem.sortOrder`. The builder's save rewrites it
 * from the array index on every write, so a dense 0..n-1 sequence is the
 * steady state and a reorder is just an array move followed by a normal save.
 *
 * Two things had to be true before "move this row up" meant anything:
 *
 * 1. The builder prints rows GROUPED BY CATEGORY, in a fixed section order.
 *    A row's neighbour on screen is its neighbour within its own section, not
 *    its neighbour in the flat array, so a swap has to skip the foreign-section
 *    rows that sit between them. Swapping flat neighbours would have moved a
 *    crew row into the talent section on screen while claiming to move it up.
 *
 * 2. Reads have to be deterministic. `POST /api/estimates/[id]/items` stamped
 *    every row it created with sortOrder 0, and `orderBy: { sortOrder: "asc" }`
 *    alone returns ties in whatever order Postgres chooses. The producer's
 *    order changed on reload for reasons they could not see. `nextSortOrder`
 *    appends past the highest position instead, and every read now breaks
 *    remaining ties on `createdAt`.
 *
 * This module deliberately has NO imports: it is shared by a client component
 * and a server route, and pulling Prisma or route helpers in here would drag
 * server code into the client bundle.
 */

/** Upper bound the bulk-sync Zod schema validates `sortOrder` against. */
export const MAX_SORT_ORDER = 9_999;

/** The only field the move helpers read: the section a row prints under. */
export interface SectionedLine {
  category: string;
}

/** Up is -1, down is +1, matching the on-screen direction. */
export type MoveDirection = -1 | 1;

/**
 * Index of the row that renders immediately above (-1) or below (+1) the row
 * at `index` within its own section, or -1 when there is none.
 */
function siblingIndexInSection<T extends SectionedLine>(
  items: readonly T[],
  index: number,
  direction: MoveDirection,
): number {
  if (!Number.isInteger(index) || index < 0 || index >= items.length) return -1;
  const { category } = items[index];
  for (let i = index + direction; i >= 0 && i < items.length; i += direction) {
    if (items[i].category === category) return i;
  }
  return -1;
}

/**
 * Whether the row at `index` has a neighbour to trade places with. False at
 * the top and bottom of a section, and for any index outside the array, so a
 * caller can disable the control rather than offer a move that does nothing.
 */
export function canMoveLineWithinSection<T extends SectionedLine>(
  items: readonly T[],
  index: number,
  direction: MoveDirection,
): boolean {
  return siblingIndexInSection(items, index, direction) !== -1;
}

/**
 * Swap the row at `index` with its neighbour in the same section.
 *
 * Returns a new array. A move that is not available (top or bottom of a
 * section, index out of range) returns the order unchanged rather than
 * throwing or corrupting the array: the row count and the set of rows are
 * invariant across every call.
 */
export function moveLineWithinSection<T extends SectionedLine>(
  items: readonly T[],
  index: number,
  direction: MoveDirection,
): T[] {
  const target = siblingIndexInSection(items, index, direction);
  if (target === -1) return [...items];

  const next = [...items];
  const moved = next[index];
  next[index] = next[target];
  next[target] = moved;
  return next;
}

/**
 * The sort position a newly appended row should take: one past the highest
 * position already in use, clamped to the range the bulk-sync schema accepts.
 *
 * This is what makes a concurrent append safe. Two producers each adding a row
 * to the same estimate previously both landed on 0, tied with each other and
 * with every row already appended that way, and the order they came back in
 * was arbitrary. Reading the current maximum first means the second write
 * lands after the first, so the rows keep the order they arrived in.
 *
 * The clamp matters because the estimate's own bulk save validates
 * `sortOrder <= 9_999`. An append that ran past that would start rejecting the
 * next save of the whole estimate, which is a far worse failure than two rows
 * sharing the last position.
 */
export function nextSortOrder(
  existing: readonly { sortOrder: number }[],
): number {
  let max = -1;
  for (const row of existing) {
    if (Number.isFinite(row.sortOrder) && row.sortOrder > max) {
      max = row.sortOrder;
    }
  }
  return Math.min(max + 1, MAX_SORT_ORDER);
}

/**
 * Days for a line added by hand. The estimate's shoot days win when set.
 * Otherwise use the day count most of the existing per-day lines already
 * carry, so a crew line added to a two-day job does not land at one day and
 * half the cost of its neighbours. Ties go to the larger count; no per-day
 * lines at all falls back to 1.
 */
export function defaultDaysForNewLine(
  shootDays: number | "",
  lines: readonly { rateType: string; days: number }[],
): number {
  if (typeof shootDays === "number" && shootDays > 0) return shootDays;
  const counts = new Map<number, number>();
  for (const line of lines) {
    if (line.rateType !== "DAY" || !(line.days > 0)) continue;
    counts.set(line.days, (counts.get(line.days) ?? 0) + 1);
  }
  let best = 1;
  let bestCount = 0;
  for (const [days, count] of counts) {
    if (count > bestCount || (count === bestCount && days > best)) {
      best = days;
      bestCount = count;
    }
  }
  return best;
}
